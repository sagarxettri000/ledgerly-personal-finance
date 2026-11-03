import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import {
  accounts,
  attachments,
  categories,
  transactionSplits,
  transactions,
} from "@/server/db/schema";
import { MoneyError, convertMinor, isCurrencyCode } from "@/lib/money";
import { isIsoDate } from "@/lib/dates";
import {
  LedgerError,
  postEntry,
  reverseEntry,
  type DraftLine,
} from "./ledger";
import {
  assertAccountOwned,
  ensureClearingAccount,
  ensureCoreAccounts,
  ensureSystemLedgerAccount,
  getAccountLedgerId,
  getBaseCurrency,
  getCategoryLedgerAccount,
} from "./accounts";
import { requireRate } from "./fx";
import { writeAudit } from "./audit";

export type TransactionType = "income" | "expense" | "transfer" | "refund" | "adjustment";

interface CommonInput {
  userId: string;
  occurredOn: string;
  description: string;
  merchant?: string | null;
  notes?: string | null;
  tags?: string[];
  idempotencyKey?: string | null;
}

export type CreateTransactionInput =
  | (CommonInput & { type: "income"; accountId: string; categoryId: string; amountMinor: number })
  | (CommonInput & {
      type: "expense";
      accountId: string;
      categoryId?: string;
      splits?: Array<{ categoryId: string; amountMinor: number; note?: string }>;
      amountMinor: number;
    })
  | (CommonInput & { type: "refund"; accountId: string; categoryId: string; amountMinor: number })
  | (CommonInput & {
      type: "transfer";
      fromAccountId: string;
      toAccountId: string;
      amountMinor: number;
      toAmountMinor?: number;
      toCurrency?: string;
      fxRateMicro?: number;
      feeMinor?: number;
    })
  | (CommonInput & {
      type: "adjustment";
      accountId: string;
      amountMinor: number;
      direction: "increase" | "decrease";
    });

interface BuiltTransaction {
  entryId: string;
  type: TransactionType;
  amountMinor: number;
  currency: string;
  baseAmountMinor: number;
  baseCurrency: string;
  fxRateMicro: number;
  accountId: string | null;
  counterAccountId: string | null;
  categoryId: string | null;
  transferGroupId: string | null;
  splits: Array<{ categoryId: string; amountMinor: number; note?: string }> | null;
}

function assertAmount(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new MoneyError("Enter an amount greater than zero");
  }
}

/**
 * Build journal lines for a movement between a cash account and a base-currency
 * category (or equity) account, adding per-currency clearing lines when the
 * account currency differs from the base currency.
 */
function accountAndCategoryLines(args: {
  db: AppDatabase;
  userId: string;
  baseCurrency: string;
  accountCurrency: string;
  amountMinor: number;
  baseAmountMinor: number;
  accountLedgerId: string;
  categoryLedgerId: string;
  direction: "debit-account" | "credit-account";
}): DraftLine[] {
  const lines: DraftLine[] = [];
  if (args.direction === "credit-account") {
    // Expense: debit the category account, credit the cash account.
    lines.push(
      { ledgerAccountId: args.categoryLedgerId, side: "debit", amountMinor: args.baseAmountMinor },
      { ledgerAccountId: args.accountLedgerId, side: "credit", amountMinor: args.amountMinor },
    );
  } else {
    // Income / refund: debit the cash account, credit the category account.
    lines.push(
      { ledgerAccountId: args.accountLedgerId, side: "debit", amountMinor: args.amountMinor },
      { ledgerAccountId: args.categoryLedgerId, side: "credit", amountMinor: args.baseAmountMinor },
    );
  }

  if (args.accountCurrency !== args.baseCurrency) {
    const clearingAccount = ensureClearingAccount(args.db, args.userId, args.accountCurrency);
    const clearingBase = ensureClearingAccount(args.db, args.userId, args.baseCurrency);
    if (args.direction === "credit-account") {
      lines.push(
        { ledgerAccountId: clearingAccount, side: "debit", amountMinor: args.amountMinor },
        { ledgerAccountId: clearingBase, side: "credit", amountMinor: args.baseAmountMinor },
      );
    } else {
      lines.push(
        { ledgerAccountId: clearingAccount, side: "credit", amountMinor: args.amountMinor },
        { ledgerAccountId: clearingBase, side: "debit", amountMinor: args.baseAmountMinor },
      );
    }
  }

  return lines;
}

function buildTransaction(
  db: AppDatabase,
  input: CreateTransactionInput,
): { entry: Omit<Parameters<typeof postEntry>[1], "userId"> & { userId: string }; built: Omit<BuiltTransaction, "entryId"> } {
  const baseCurrency = getBaseCurrency(db, input.userId);
  if (!isIsoDate(input.occurredOn)) throw new MoneyError("Choose a valid date");
  const description = input.description.trim();
  if (!description) throw new MoneyError("Add a short description");
  if (description.length > 200) throw new MoneyError("Description is too long");

  switch (input.type) {
    case "income":
    case "refund": {
      assertAmount(input.amountMinor);
      const account = assertAccountOwned(db, input.userId, input.accountId);
      if (account.classification === "liability") {
        throw new MoneyError("Income can only be recorded into an asset account");
      }
      const category = getCategoryLedgerAccount(db, input.userId, input.categoryId);
      const expectedKind = input.type === "income" ? "income" : "expense";
      if (category.kind !== expectedKind) {
        throw new MoneyError(
          input.type === "income"
            ? "Choose an income category for income"
            : "Refunds must reference an expense category",
        );
      }
      const rate = requireRate(db, account.currency, baseCurrency, input.occurredOn, input.userId);
      const baseAmountMinor = convertMinor(
        input.amountMinor,
        rate.rateMicro,
        account.currency,
        baseCurrency,
      );
      const accountLedgerId = getAccountLedgerId(db, input.userId, account.id);
      const lines = accountAndCategoryLines({
        db,
        userId: input.userId,
        baseCurrency,
        accountCurrency: account.currency,
        amountMinor: input.amountMinor,
        baseAmountMinor,
        accountLedgerId,
        categoryLedgerId: category.ledgerAccountId,
        direction: "debit-account",
      });
      return {
        built: {
          type: input.type,
          amountMinor: input.amountMinor,
          currency: account.currency,
          baseAmountMinor,
          baseCurrency,
          fxRateMicro: rate.rateMicro,
          accountId: account.id,
          counterAccountId: null,
          categoryId: input.categoryId,
          transferGroupId: null,
          splits: null,
        },
        entry: {
          userId: input.userId,
          occurredOn: input.occurredOn,
          description,
          kind: input.type === "income" ? "income" : "refund",
          lines,
          idempotencyKey: input.idempotencyKey ?? null,
          sourceType: "transaction",
          fxRateMicro: rate.rateMicro,
        },
      };
    }

    case "expense": {
      assertAmount(input.amountMinor);
      const account = assertAccountOwned(db, input.userId, input.accountId);
      if (account.classification === "liability") {
        throw new MoneyError("Record spending from an asset account, or use a transfer for cards");
      }
      const rate = requireRate(db, account.currency, baseCurrency, input.occurredOn, input.userId);
      const baseAmountMinor = convertMinor(
        input.amountMinor,
        rate.rateMicro,
        account.currency,
        baseCurrency,
      );
      const accountLedgerId = getAccountLedgerId(db, input.userId, account.id);

      const splitInputs =
        input.splits && input.splits.length > 0
          ? input.splits
          : [{ categoryId: input.categoryId ?? "", amountMinor: input.amountMinor }];

      if (splitInputs.some((split) => !split.categoryId)) {
        throw new MoneyError("Choose a category");
      }
      const splitTotal = splitInputs.reduce((sum, split) => sum + split.amountMinor, 0);
      if (splitTotal !== input.amountMinor) {
        throw new MoneyError("Split amounts must add up to the transaction total");
      }

      const lines: DraftLine[] = [];
      let allocatedBase = 0;
      for (let index = 0; index < splitInputs.length; index += 1) {
        const split = splitInputs[index]!;
        assertAmount(split.amountMinor);
        const category = getCategoryLedgerAccount(db, input.userId, split.categoryId);
        if (category.kind !== "expense") throw new MoneyError("Choose an expense category");
        const isLast = index === splitInputs.length - 1;
        const splitBase = isLast
          ? baseAmountMinor - allocatedBase
          : convertMinor(split.amountMinor, rate.rateMicro, account.currency, baseCurrency);
        allocatedBase += splitBase;
        lines.push({
          ledgerAccountId: category.ledgerAccountId,
          side: "debit",
          amountMinor: splitBase,
        });
      }
      lines.push({
        ledgerAccountId: accountLedgerId,
        side: "credit",
        amountMinor: input.amountMinor,
      });
      if (account.currency !== baseCurrency) {
        const clearingAccount = ensureClearingAccount(db, input.userId, account.currency);
        const clearingBase = ensureClearingAccount(db, input.userId, baseCurrency);
        lines.push(
          { ledgerAccountId: clearingAccount, side: "debit", amountMinor: input.amountMinor },
          { ledgerAccountId: clearingBase, side: "credit", amountMinor: baseAmountMinor },
        );
      }

      return {
        built: {
          type: "expense",
          amountMinor: input.amountMinor,
          currency: account.currency,
          baseAmountMinor,
          baseCurrency,
          fxRateMicro: rate.rateMicro,
          accountId: account.id,
          counterAccountId: null,
          categoryId: splitInputs.length === 1 ? splitInputs[0]!.categoryId : null,
          transferGroupId: null,
          splits:
            splitInputs.length > 1
              ? splitInputs.map((split) => ({
                  categoryId: split.categoryId,
                  amountMinor: split.amountMinor,
                  note: split.note,
                }))
              : null,
        },
        entry: {
          userId: input.userId,
          occurredOn: input.occurredOn,
          description,
          kind: "expense",
          lines,
          idempotencyKey: input.idempotencyKey ?? null,
          sourceType: "transaction",
          fxRateMicro: rate.rateMicro,
        },
      };
    }

    case "transfer": {
      assertAmount(input.amountMinor);
      const from = assertAccountOwned(db, input.userId, input.fromAccountId);
      const to = assertAccountOwned(db, input.userId, input.toAccountId);
      if (from.id === to.id) throw new MoneyError("Choose two different accounts");
      const feeMinor = input.feeMinor ?? 0;
      if (feeMinor < 0 || !Number.isSafeInteger(feeMinor)) {
        throw new MoneyError("Fee must be zero or more");
      }

      let toAmountMinor: number;
      let fxRateMicro: number;
      if (from.currency === to.currency) {
        toAmountMinor = input.amountMinor;
        fxRateMicro = 1_000_000;
      } else if (input.toAmountMinor) {
        assertAmount(input.toAmountMinor);
        toAmountMinor = input.toAmountMinor;
        fxRateMicro = Math.max(
          1,
          Math.round((input.toAmountMinor * 1_000_000) / input.amountMinor),
        );
      } else {
        const rate = requireRate(db, from.currency, to.currency, input.occurredOn, input.userId);
        toAmountMinor = convertMinor(input.amountMinor, rate.rateMicro, from.currency, to.currency);
        fxRateMicro = rate.rateMicro;
      }

      const fromLedgerId = getAccountLedgerId(db, input.userId, from.id);
      const toLedgerId = getAccountLedgerId(db, input.userId, to.id);
      const lines: DraftLine[] = [
        { ledgerAccountId: fromLedgerId, side: "credit", amountMinor: input.amountMinor },
        { ledgerAccountId: toLedgerId, side: "debit", amountMinor: toAmountMinor },
      ];

      if (from.currency !== to.currency) {
        const clearingFrom = ensureClearingAccount(db, input.userId, from.currency);
        const clearingTo = ensureClearingAccount(db, input.userId, to.currency);
        lines.push(
          { ledgerAccountId: clearingFrom, side: "debit", amountMinor: input.amountMinor },
          { ledgerAccountId: clearingTo, side: "credit", amountMinor: toAmountMinor },
        );
      }

      if (feeMinor > 0) {
        ensureCoreAccounts(db, input.userId);
        const feeAccount = ensureSystemLedgerAccount(db, input.userId, {
          code: "SYS-FEES",
          name: "Fees & Charges",
          kind: "expense",
          normalBalance: "debit",
          currency: baseCurrency,
        });
        const feeRate = requireRate(db, from.currency, baseCurrency, input.occurredOn, input.userId);
        const feeBase = convertMinor(feeMinor, feeRate.rateMicro, from.currency, baseCurrency);
        lines.push(
          { ledgerAccountId: feeAccount, side: "debit", amountMinor: feeBase },
          { ledgerAccountId: fromLedgerId, side: "credit", amountMinor: feeMinor },
        );
        if (from.currency !== baseCurrency) {
          const clearingFrom = ensureClearingAccount(db, input.userId, from.currency);
          const clearingBase = ensureClearingAccount(db, input.userId, baseCurrency);
          lines.push(
            { ledgerAccountId: clearingFrom, side: "debit", amountMinor: feeMinor },
            { ledgerAccountId: clearingBase, side: "credit", amountMinor: feeBase },
          );
        }
      }

      const baseRate = requireRate(db, from.currency, baseCurrency, input.occurredOn, input.userId);
      const baseAmountMinor = convertMinor(
        input.amountMinor,
        baseRate.rateMicro,
        from.currency,
        baseCurrency,
      );

      return {
        built: {
          type: "transfer",
          amountMinor: input.amountMinor,
          currency: from.currency,
          baseAmountMinor,
          baseCurrency,
          fxRateMicro: from.currency === baseCurrency ? 1_000_000 : baseRate.rateMicro,
          accountId: from.id,
          counterAccountId: to.id,
          categoryId: null,
          transferGroupId: randomUUID(),
          splits: null,
        },
        entry: {
          userId: input.userId,
          occurredOn: input.occurredOn,
          description,
          kind: "transfer",
          lines,
          idempotencyKey: input.idempotencyKey ?? null,
          sourceType: "transaction",
          fxRateMicro: baseRate.rateMicro,
        },
      };
    }

    case "adjustment": {
      assertAmount(input.amountMinor);
      const account = assertAccountOwned(db, input.userId, input.accountId);
      const rate = requireRate(db, account.currency, baseCurrency, input.occurredOn, input.userId);
      const baseAmountMinor = convertMinor(
        input.amountMinor,
        rate.rateMicro,
        account.currency,
        baseCurrency,
      );
      ensureCoreAccounts(db, input.userId);
      const adjustAccount = ensureSystemLedgerAccount(db, input.userId, {
        code: "SYS-ADJUST",
        name: "Balance Adjustments",
        kind: "equity",
        normalBalance: "credit",
        currency: baseCurrency,
      });
      const accountLedgerId = getAccountLedgerId(db, input.userId, account.id);
      const lines: DraftLine[] = [];
      if (input.direction === "increase") {
        lines.push(
          { ledgerAccountId: accountLedgerId, side: "debit", amountMinor: input.amountMinor },
          { ledgerAccountId: adjustAccount, side: "credit", amountMinor: baseAmountMinor },
        );
      } else {
        lines.push(
          { ledgerAccountId: accountLedgerId, side: "credit", amountMinor: input.amountMinor },
          { ledgerAccountId: adjustAccount, side: "debit", amountMinor: baseAmountMinor },
        );
      }
      if (account.currency !== baseCurrency) {
        const clearingAccount = ensureClearingAccount(db, input.userId, account.currency);
        const clearingBase = ensureClearingAccount(db, input.userId, baseCurrency);
        lines.push(
          input.direction === "increase"
            ? { ledgerAccountId: clearingAccount, side: "credit", amountMinor: input.amountMinor }
            : { ledgerAccountId: clearingAccount, side: "debit", amountMinor: input.amountMinor },
          input.direction === "increase"
            ? { ledgerAccountId: clearingBase, side: "debit", amountMinor: baseAmountMinor }
            : { ledgerAccountId: clearingBase, side: "credit", amountMinor: baseAmountMinor },
        );
      }

      return {
        built: {
          type: "adjustment",
          amountMinor: input.amountMinor,
          currency: account.currency,
          baseAmountMinor,
          baseCurrency,
          fxRateMicro: rate.rateMicro,
          accountId: account.id,
          counterAccountId: null,
          categoryId: null,
          transferGroupId: null,
          splits: null,
        },
        entry: {
          userId: input.userId,
          occurredOn: input.occurredOn,
          description,
          kind: "adjustment",
          lines,
          idempotencyKey: input.idempotencyKey ?? null,
          sourceType: "transaction",
          fxRateMicro: rate.rateMicro,
        },
      };
    }

    default: {
      throw new MoneyError("Unsupported transaction type");
    }
  }
}

export interface CreateTransactionResult {
  transactionId: string;
  journalEntryId: string;
  duplicate: boolean;
}

export function createTransaction(
  db: AppDatabase,
  input: CreateTransactionInput,
): CreateTransactionResult {
  const { entry, built } = buildTransaction(db, input);

  return db.transaction((tx) => {
    const dbx = tx as AppDatabase;

    if (input.idempotencyKey) {
      const existing = dbx
        .select({ transactionId: transactions.id, journalEntryId: transactions.journalEntryId })
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, input.userId),
            eq(transactions.idempotencyKey, input.idempotencyKey),
          ),
        )
        .get();
      if (existing) {
        return {
          transactionId: existing.transactionId,
          journalEntryId: existing.journalEntryId ?? "",
          duplicate: true,
        };
      }
    }

    const posted = postEntry(dbx, entry);
    if (!posted.created) {
      const existing = dbx
        .select({ id: transactions.id })
        .from(transactions)
        .where(eq(transactions.journalEntryId, posted.entryId))
        .get();
      if (existing) {
        return { transactionId: existing.id, journalEntryId: posted.entryId, duplicate: true };
      }
    }

    const transactionId = randomUUID();
    const now = Date.now();
    dbx
      .insert(transactions)
      .values({
        id: transactionId,
        userId: input.userId,
        type: built.type,
        occurredOn: input.occurredOn,
        description: entry.description,
        merchant: input.merchant?.trim() || null,
        notes: input.notes?.trim() || null,
        amountMinor: built.amountMinor,
        currency: built.currency,
        baseAmountMinor: built.baseAmountMinor,
        baseCurrency: built.baseCurrency,
        fxRateMicro: built.fxRateMicro,
        accountId: built.accountId,
        counterAccountId: built.counterAccountId,
        categoryId: built.categoryId,
        transferGroupId: built.transferGroupId,
        journalEntryId: posted.entryId,
        status: "posted",
        idempotencyKey: input.idempotencyKey ?? null,
        tags: input.tags && input.tags.length > 0 ? JSON.stringify(input.tags.slice(0, 10)) : null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    if (built.splits) {
      for (const split of built.splits) {
        dbx.insert(transactionSplits)
          .values({
            id: randomUUID(),
            transactionId,
            categoryId: split.categoryId,
            amountMinor: split.amountMinor,
            note: split.note ?? null,
          })
          .run();
      }
    }

    writeAudit(dbx, {
      userId: input.userId,
      action: "transaction.created",
      entityType: "transaction",
      entityId: transactionId,
      metadata: { type: built.type, amountMinor: built.amountMinor, currency: built.currency },
    });

    return { transactionId, journalEntryId: posted.entryId, duplicate: false };
  });
}

export function voidTransaction(
  db: AppDatabase,
  input: { userId: string; transactionId: string },
): void {
  const txn = db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.id, input.transactionId),
        eq(transactions.userId, input.userId),
      ),
    )
    .get();
  if (!txn) throw new MoneyError("Transaction not found");
  if (txn.status === "voided") throw new MoneyError("This transaction is already voided");
  if (!txn.journalEntryId) throw new MoneyError("Transaction is missing its journal entry");

  db.transaction((tx) => {
    const dbx = tx as AppDatabase;
    reverseEntry(dbx, {
      userId: input.userId,
      entryId: txn.journalEntryId!,
      description: `Voided: ${txn.description}`,
      idempotencyKey: `void:${txn.id}`,
    });
    dbx
      .update(transactions)
      .set({ status: "voided", updatedAt: Date.now() })
      .where(eq(transactions.id, txn.id))
      .run();
    writeAudit(dbx, {
      userId: input.userId,
      action: "transaction.voided",
      entityType: "transaction",
      entityId: txn.id,
    });
  });
}

/**
 * Editing preserves ledger history: the original entry is reversed and a new
 * entry is posted with the corrected values.
 */
export function updateTransaction(
  db: AppDatabase,
  input: { userId: string; transactionId: string; values: CreateTransactionInput },
): void {
  const existing = db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.id, input.transactionId),
        eq(transactions.userId, input.userId),
      ),
    )
    .get();
  if (!existing) throw new MoneyError("Transaction not found");
  if (existing.status === "voided") throw new MoneyError("Voided transactions cannot be edited");
  if (!existing.journalEntryId) throw new MoneyError("Transaction is missing its journal entry");

  const replacement: CreateTransactionInput = {
    ...input.values,
    userId: input.userId,
    idempotencyKey: null,
  } as CreateTransactionInput;

  const { entry, built } = buildTransaction(db, replacement);

  db.transaction((tx) => {
    const dbx = tx as AppDatabase;
    reverseEntry(dbx, {
      userId: input.userId,
      entryId: existing.journalEntryId!,
      description: `Corrected: ${existing.description}`,
      idempotencyKey: `edit:${existing.id}:${Date.now()}`,
    });

    dbx.delete(transactionSplits).where(eq(transactionSplits.transactionId, existing.id)).run();

    const posted = postEntry(dbx, entry);
    const now = Date.now();
    dbx
      .update(transactions)
      .set({
        type: built.type,
        occurredOn: replacement.occurredOn,
        description: entry.description,
        merchant: replacement.merchant?.trim() || null,
        notes: replacement.notes?.trim() || null,
        amountMinor: built.amountMinor,
        currency: built.currency,
        baseAmountMinor: built.baseAmountMinor,
        baseCurrency: built.baseCurrency,
        fxRateMicro: built.fxRateMicro,
        accountId: built.accountId,
        counterAccountId: built.counterAccountId,
        categoryId: built.categoryId,
        transferGroupId: built.transferGroupId ?? existing.transferGroupId,
        journalEntryId: posted.entryId,
        updatedAt: now,
      })
      .where(eq(transactions.id, existing.id))
      .run();

    if (built.splits) {
      for (const split of built.splits) {
        dbx.insert(transactionSplits)
          .values({
            id: randomUUID(),
            transactionId: existing.id,
            categoryId: split.categoryId,
            amountMinor: split.amountMinor,
            note: split.note ?? null,
          })
          .run();
      }
    }

    writeAudit(dbx, {
      userId: input.userId,
      action: "transaction.updated",
      entityType: "transaction",
      entityId: existing.id,
      metadata: { previousEntryId: existing.journalEntryId, newEntryId: posted.entryId },
    });
  });
}

export interface TransactionRow {
  id: string;
  type: TransactionType;
  occurredOn: string;
  description: string;
  merchant: string | null;
  notes: string | null;
  amountMinor: number;
  currency: string;
  baseAmountMinor: number;
  baseCurrency: string;
  status: "posted" | "voided";
  accountId: string | null;
  accountName: string | null;
  counterAccountId: string | null;
  counterAccountName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  categoryIcon: string | null;
  attachmentCount: number;
  journalEntryId: string | null;
  tags: string | null;
  createdAt: number;
}

export interface TransactionFilters {
  search?: string;
  type?: TransactionType;
  accountId?: string;
  categoryId?: string;
  from?: string;
  to?: string;
  status?: "posted" | "voided" | "all";
  page?: number;
  pageSize?: number;
}

export function listTransactions(
  db: AppDatabase,
  userId: string,
  filters: TransactionFilters = {},
): { rows: TransactionRow[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, filters.pageSize ?? 25));

  const conditions: SQL[] = [sql`t.user_id = ${userId}`];
  const status = filters.status ?? "posted";
  if (status !== "all") conditions.push(sql`t.status = ${status}`);
  if (filters.type) conditions.push(sql`t.type = ${filters.type}`);
  if (filters.accountId) conditions.push(sql`t.account_id = ${filters.accountId}`);
  if (filters.categoryId) conditions.push(sql`t.category_id = ${filters.categoryId}`);
  if (filters.from) conditions.push(sql`t.occurred_on >= ${filters.from}`);
  if (filters.to) conditions.push(sql`t.occurred_on <= ${filters.to}`);
  if (filters.search && filters.search.trim()) {
    const term = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push(
      sql`(lower(t.description) like ${term} or lower(coalesce(t.merchant,'')) like ${term} or lower(coalesce(t.notes,'')) like ${term})`,
    );
  }

  const whereClause = sql.join(conditions, sql` and `);

  const totalRow = db.get<{ n: number }>(
    sql`select count(*) as n from transactions t where ${whereClause}`,
  );

  const rows = db.all<Record<string, unknown>>(
    sql`select t.id, t.type, t.occurred_on as occurredOn, t.description, t.merchant, t.notes,
               t.amount_minor as amountMinor, t.currency, t.base_amount_minor as baseAmountMinor,
               t.base_currency as baseCurrency, t.status, t.account_id as accountId,
               t.counter_account_id as counterAccountId, t.category_id as categoryId,
               t.journal_entry_id as journalEntryId, t.tags, t.created_at as createdAt,
               a.name as accountName, ca.name as counterAccountName,
               c.name as categoryName, c.color as categoryColor, c.icon as categoryIcon,
               (select count(*) from attachments att where att.transaction_id = t.id) as attachmentCount
        from transactions t
        left join accounts a on a.id = t.account_id
        left join accounts ca on ca.id = t.counter_account_id
        left join categories c on c.id = t.category_id
        where ${whereClause}
        order by t.occurred_on desc, t.created_at desc
        limit ${pageSize} offset ${(page - 1) * pageSize}`,
  );

  return {
    rows: rows as unknown as TransactionRow[],
    total: totalRow?.n ?? 0,
    page,
    pageSize,
  };
}

export function getTransaction(
  db: AppDatabase,
  userId: string,
  transactionId: string,
): (TransactionRow & {
  journal: Array<{
    id: string;
    entryNumber: number;
    description: string;
    occurredOn: string;
    kind: string;
    status: string;
    debitMinor: number;
    creditMinor: number;
    currency: string;
    ledgerName: string;
  }>;
  attachments: Array<{
    id: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: number;
  }>;
}) | null {
  const txn = db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, transactionId), eq(transactions.userId, userId)))
    .get();
  if (!txn) return null;

  const accountRow = txn.accountId
    ? db.select({ name: accounts.name }).from(accounts).where(eq(accounts.id, txn.accountId)).get()
    : null;
  const counterRow = txn.counterAccountId
    ? db.select({ name: accounts.name }).from(accounts).where(eq(accounts.id, txn.counterAccountId)).get()
    : null;
  const categoryRow = txn.categoryId
    ? db
        .select({ name: categories.name, color: categories.color, icon: categories.icon })
        .from(categories)
        .where(eq(categories.id, txn.categoryId))
        .get()
    : null;

  const journal = txn.journalEntryId
    ? db.all<{
        id: string;
        entryNumber: number;
        description: string;
        occurredOn: string;
        kind: string;
        status: string;
        debitMinor: number;
        creditMinor: number;
        currency: string;
        ledgerName: string;
      }>(
        sql`select je.id, je.entry_number as entryNumber, je.description,
                   je.occurred_on as occurredOn, je.kind, je.status,
                   jl.debit_minor as debitMinor, jl.credit_minor as creditMinor, jl.currency,
                   la.name as ledgerName
            from journal_entries je
            join journal_lines jl on jl.entry_id = je.id
            join ledger_accounts la on la.id = jl.ledger_account_id
            where je.id = ${txn.journalEntryId}
            order by jl.debit_minor desc`,
      )
    : [];

  const files = db
    .select({
      id: attachments.id,
      originalName: attachments.originalName,
      mimeType: attachments.mimeType,
      sizeBytes: attachments.sizeBytes,
      createdAt: attachments.createdAt,
    })
    .from(attachments)
    .where(and(eq(attachments.transactionId, txn.id), eq(attachments.userId, userId)))
    .all();

  return {
    id: txn.id,
    type: txn.type as TransactionType,
    occurredOn: txn.occurredOn,
    description: txn.description,
    merchant: txn.merchant,
    notes: txn.notes,
    amountMinor: txn.amountMinor,
    currency: txn.currency,
    baseAmountMinor: txn.baseAmountMinor,
    baseCurrency: txn.baseCurrency,
    status: txn.status as "posted" | "voided",
    accountId: txn.accountId,
    accountName: accountRow?.name ?? null,
    counterAccountId: txn.counterAccountId,
    counterAccountName: counterRow?.name ?? null,
    categoryId: txn.categoryId,
    categoryName: categoryRow?.name ?? null,
    categoryColor: categoryRow?.color ?? null,
    categoryIcon: categoryRow?.icon ?? null,
    attachmentCount: files.length,
    journalEntryId: txn.journalEntryId,
    tags: txn.tags,
    createdAt: txn.createdAt,
    journal,
    attachments: files,
  };
}

export function recentTransactions(
  db: AppDatabase,
  userId: string,
  limit = 6,
): TransactionRow[] {
  return listTransactions(db, userId, { pageSize: Math.max(limit, 5) }).rows.slice(0, limit);
}

export function getTransactionCounts(
  db: AppDatabase,
  userId: string,
  from: string,
  to: string,
): { incomeMinor: number; expenseMinor: number; transferMinor: number; count: number } {
  const row = db.get<{
    income: number;
    expense: number;
    transfer: number;
    n: number;
  }>(
    sql`select
          coalesce(sum(case when type = 'income' then base_amount_minor
                            when type = 'refund' then -base_amount_minor else 0 end), 0) as income,
          coalesce(sum(case when type = 'expense' then base_amount_minor else 0 end), 0) as expense,
          coalesce(sum(case when type = 'transfer' then base_amount_minor else 0 end), 0) as transfer,
          count(*) as n
        from transactions
        where user_id = ${userId} and status = 'posted'
          and occurred_on >= ${from} and occurred_on <= ${to}`,
  );
  return {
    incomeMinor: row?.income ?? 0,
    expenseMinor: row?.expense ?? 0,
    transferMinor: row?.transfer ?? 0,
    count: row?.n ?? 0,
  };
}

/** Ledger-level category spend, used for budgets and reports (base currency). */
export function categorySpend(
  db: AppDatabase,
  userId: string,
  from: string,
  to: string,
): Array<{ categoryId: string; name: string; color: string; kind: "income" | "expense"; totalMinor: number }> {
  const rows = db.all<{
    categoryId: string;
    name: string;
    color: string;
    kind: "income" | "expense";
    totalMinor: number;
  }>(
    sql`select c.id as categoryId, c.name, c.color, c.kind,
               sum(jl.debit_minor - jl.credit_minor) as totalMinor
        from journal_lines jl
        join journal_entries je on je.id = jl.entry_id
        join ledger_accounts la on la.id = jl.ledger_account_id
        join categories c on c.id = la.category_id
        where je.user_id = ${userId}
          and je.occurred_on >= ${from} and je.occurred_on <= ${to}
          and c.kind = 'expense'
        group by c.id, c.name, c.color, c.kind
        having sum(jl.debit_minor - jl.credit_minor) <> 0`,
  );
  return rows;
}

export function tagsForTransaction(tags: string | null): string[] {
  if (!tags) return [];
  try {
    const parsed = JSON.parse(tags);
    return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === "string") : [];
  } catch {
    return [];
  }
}

export function assertCurrencySupported(currency: string): void {
  if (!isCurrencyCode(currency)) throw new MoneyError("Unsupported currency");
}

export { LedgerError };
