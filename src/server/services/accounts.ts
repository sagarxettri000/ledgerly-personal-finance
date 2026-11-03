import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { queryRows } from "@/server/db/client";
import {
  accountTypes,
  accounts,
  categories,
  ledgerAccounts,
  profiles,
} from "@/server/db/schema";
import { MoneyError, currencyMeta, isCurrencyCode } from "@/lib/money";
import { DEFAULT_TIMEZONE, todayIn } from "@/lib/dates";
import { LedgerError, getLedgerBalances, postEntry } from "./ledger";

export interface SystemAccountSpec {
  code: string;
  name: string;
  kind: "asset" | "liability" | "equity" | "income" | "expense";
  normalBalance: "debit" | "credit";
  currency: string;
}

export async function ensureSystemLedgerAccount(
  db: AppDatabase,
  userId: string,
  spec: SystemAccountSpec,
): Promise<string> {
  const [existing] = await db
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(and(eq(ledgerAccounts.userId, userId), eq(ledgerAccounts.code, spec.code)))
    .limit(1);
  if (existing) return existing.id;

  const id = randomUUID();
  await db.insert(ledgerAccounts).values({
    id,
    userId,
    code: spec.code,
    name: spec.name,
    kind: spec.kind,
    normalBalance: spec.normalBalance,
    currency: spec.currency,
    isSystem: true,
    createdAt: Date.now(),
  });
  return id;
}

export async function getBaseCurrency(
  db: AppDatabase,
  userId: string,
): Promise<string> {
  const [profile] = await db
    .select({ primaryCurrency: profiles.primaryCurrency })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);
  if (!profile) throw new MoneyError("User profile is missing");
  return profile.primaryCurrency;
}

export async function ensureCoreAccounts(
  db: AppDatabase,
  userId: string,
): Promise<void> {
  const base = await getBaseCurrency(db, userId);
  await ensureSystemLedgerAccount(db, userId, {
    code: "SYS-OPENING",
    name: "Opening Balances",
    kind: "equity",
    normalBalance: "credit",
    currency: base,
  });
  await ensureSystemLedgerAccount(db, userId, {
    code: "SYS-FEES",
    name: "Fees & Charges",
    kind: "expense",
    normalBalance: "debit",
    currency: base,
  });
  await ensureSystemLedgerAccount(db, userId, {
    code: "SYS-ADJUST",
    name: "Balance Adjustments",
    kind: "equity",
    normalBalance: "credit",
    currency: base,
  });
}

/** Clearing account per currency used to keep cross-currency entries balanced. */
export async function ensureClearingAccount(
  db: AppDatabase,
  userId: string,
  currency: string,
): Promise<string> {
  if (!isCurrencyCode(currency)) throw new MoneyError(`Unsupported currency ${currency}`);
  return ensureSystemLedgerAccount(db, userId, {
    code: `SYS-CLEARING-${currency}`,
    name: `${currency} conversion clearing`,
    kind: "asset",
    normalBalance: "debit",
    currency,
  });
}

export async function getCategoryLedgerAccount(
  db: AppDatabase,
  userId: string,
  categoryId: string,
): Promise<{ ledgerAccountId: string; kind: "income" | "expense"; name: string }> {
  const [row] = await db
    .select({
      ledgerAccountId: categories.ledgerAccountId,
      kind: categories.kind,
      name: categories.name,
      archivedAt: categories.archivedAt,
    })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
    .limit(1);
  if (!row) throw new MoneyError("Category not found");
  if (row.archivedAt) throw new MoneyError("That category is archived");
  if (!row.ledgerAccountId) throw new MoneyError("Category has no ledger account");
  return {
    ledgerAccountId: row.ledgerAccountId,
    kind: row.kind as "income" | "expense",
    name: row.name,
  };
}

export interface CreateAccountInput {
  userId: string;
  name: string;
  typeCode: string;
  currency: string;
  openingBalanceMinor?: number;
  institution?: string | null;
  notes?: string | null;
  color?: string | null;
}

export interface AccountSummary {
  id: string;
  name: string;
  typeCode: string;
  typeLabel: string;
  classification: "asset" | "liability";
  currency: string;
  institution: string | null;
  notes: string | null;
  color: string | null;
  archivedAt: number | null;
  balanceMinor: number;
  openingBalanceMinor: number;
  transactionCount: number;
}

export async function createAccount(
  db: AppDatabase,
  input: CreateAccountInput,
): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new MoneyError("Account name is required");
  if (name.length > 80) throw new MoneyError("Account name is too long");
  if (!isCurrencyCode(input.currency)) throw new MoneyError("Unsupported currency");
  currencyMeta(input.currency);

  const [type] = await db
    .select()
    .from(accountTypes)
    .where(eq(accountTypes.code, input.typeCode))
    .limit(1);
  if (!type) throw new MoneyError("Choose a valid account type");

  const [existing] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, input.userId), sql`lower(${accounts.name}) = ${name.toLowerCase()}`))
    .limit(1);
  if (existing) throw new MoneyError("You already have an account with that name");

  const opening = input.openingBalanceMinor ?? 0;
  if (!Number.isSafeInteger(opening)) throw new MoneyError("Opening balance is invalid");

  const [profile] = await db
    .select({ timezone: profiles.timezone })
    .from(profiles)
    .where(eq(profiles.userId, input.userId))
    .limit(1);
  const openingDate = todayIn(profile?.timezone ?? DEFAULT_TIMEZONE);

  return db.transaction(async (tx) => {
    const dbx = tx as unknown as AppDatabase;
    const accountId = randomUUID();
    const now = Date.now();
    await dbx.insert(accounts).values({
      id: accountId,
      userId: input.userId,
      name,
      typeCode: input.typeCode,
      currency: input.currency,
      institution: input.institution?.trim() || null,
      notes: input.notes?.trim() || null,
      color: input.color || null,
      openingBalanceMinor: opening,
      createdAt: now,
      updatedAt: now,
    });

    const ledgerAccountId = randomUUID();
    await dbx.insert(ledgerAccounts).values({
      id: ledgerAccountId,
      userId: input.userId,
      code: `ACC-${accountId}`,
      name,
      kind: type.classification as "asset" | "liability",
      normalBalance: type.classification === "asset" ? "debit" : "credit",
      currency: input.currency,
      accountId,
      isSystem: false,
      createdAt: now,
    });

    await ensureCoreAccounts(dbx, input.userId);

    if (opening !== 0) {
      // Opening equity is kept in the account's own currency so the entry
      // balances per currency without inventing an exchange rate. Foreign
      // balances are translated only when net worth is reported.
      const base = await getBaseCurrency(dbx, input.userId);
      const openingEquity = await ensureSystemLedgerAccount(dbx, input.userId, {
        code: input.currency === base ? "SYS-OPENING" : `SYS-OPENING-${input.currency}`,
        name:
          input.currency === base
            ? "Opening Balances"
            : `Opening Balances (${input.currency})`,
        kind: "equity",
        normalBalance: "credit",
        currency: input.currency,
      });
      const isAsset = type.classification === "asset";

      // Opening balances always flow through the opening-equity account so they
      // are counted exactly once and remain visible in the ledger.
      await postEntry(dbx, {
        userId: input.userId,
        occurredOn: openingDate,
        description: `Opening balance — ${name}`,
        kind: "opening",
        sourceType: "account",
        sourceId: accountId,
        idempotencyKey: `opening:${accountId}`,
        lines: [
          {
            ledgerAccountId,
            side: isAsset ? "debit" : "credit",
            amountMinor: Math.abs(opening),
          },
          {
            ledgerAccountId: openingEquity,
            side: isAsset ? "credit" : "debit",
            amountMinor: Math.abs(opening),
          },
        ],
      });
    }

    return accountId;
  });
}

export async function listAccounts(
  db: AppDatabase,
  userId: string,
): Promise<AccountSummary[]> {
  const rows = await db
    .select({
      id: accounts.id,
      name: accounts.name,
      typeCode: accounts.typeCode,
      typeLabel: accountTypes.label,
      classification: accountTypes.classification,
      currency: accounts.currency,
      institution: accounts.institution,
      notes: accounts.notes,
      color: accounts.color,
      archivedAt: accounts.archivedAt,
      openingBalanceMinor: accounts.openingBalanceMinor,
    })
    .from(accounts)
    .innerJoin(accountTypes, eq(accountTypes.code, accounts.typeCode))
    .where(eq(accounts.userId, userId))
    .orderBy(asc(accounts.archivedAt), asc(accounts.name));

  const balances = await getLedgerBalances(db, userId);
  const balanceByAccount = new Map(
    balances
      .filter((balance) => balance.accountId)
      .map((balance) => [balance.accountId as string, balance.balanceMinor]),
  );

  const counts = await queryRows<{ account_id: string; n: number }>(
    db,
    sql`select account_id, count(*)::int as n from transactions
        where user_id = ${userId} and status = 'posted'
        group by account_id`,
  );
  const countByAccount = new Map(counts.map((row) => [row.account_id, Number(row.n)]));

  return rows.map((row) => ({
    ...row,
    classification: row.classification as "asset" | "liability",
    balanceMinor: balanceByAccount.get(row.id) ?? 0,
    transactionCount: countByAccount.get(row.id) ?? 0,
  }));
}

export async function getAccount(
  db: AppDatabase,
  userId: string,
  accountId: string,
): Promise<AccountSummary | null> {
  return (await listAccounts(db, userId)).find((account) => account.id === accountId) ?? null;
}

export async function assertAccountOwned(
  db: AppDatabase,
  userId: string,
  accountId: string,
): Promise<{
  id: string;
  currency: string;
  classification: "asset" | "liability";
  name: string;
  archivedAt: number | null;
}> {
  const [row] = await db
    .select({
      id: accounts.id,
      currency: accounts.currency,
      classification: accountTypes.classification,
      name: accounts.name,
      archivedAt: accounts.archivedAt,
    })
    .from(accounts)
    .innerJoin(accountTypes, eq(accountTypes.code, accounts.typeCode))
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
    .limit(1);
  if (!row) throw new MoneyError("Account not found");
  if (row.archivedAt) throw new MoneyError("That account is archived");
  return {
    id: row.id,
    currency: row.currency,
    classification: row.classification as "asset" | "liability",
    name: row.name,
    archivedAt: row.archivedAt,
  };
}

export async function getAccountLedgerId(
  db: AppDatabase,
  userId: string,
  accountId: string,
): Promise<string> {
  const [row] = await db
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(and(eq(ledgerAccounts.accountId, accountId), eq(ledgerAccounts.userId, userId)))
    .limit(1);
  if (!row) throw new LedgerError("Account ledger not found");
  return row.id;
}

export async function updateAccount(
  db: AppDatabase,
  input: {
    userId: string;
    accountId: string;
    name: string;
    institution?: string | null;
    notes?: string | null;
    color?: string | null;
  },
): Promise<void> {
  const name = input.name.trim();
  if (!name) throw new MoneyError("Account name is required");
  const [account] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, input.userId)))
    .limit(1);
  if (!account) throw new MoneyError("Account not found");

  const [duplicate] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(
      and(
        eq(accounts.userId, input.userId),
        sql`lower(${accounts.name}) = ${name.toLowerCase()}`,
        sql`${accounts.id} <> ${input.accountId}`,
      ),
    )
    .limit(1);
  if (duplicate) throw new MoneyError("You already have an account with that name");

  await db.transaction(async (tx) => {
    await tx
      .update(accounts)
      .set({
        name,
        institution: input.institution?.trim() || null,
        notes: input.notes?.trim() || null,
        color: input.color || null,
        updatedAt: Date.now(),
      })
      .where(eq(accounts.id, input.accountId));
    await tx
      .update(ledgerAccounts)
      .set({ name })
      .where(eq(ledgerAccounts.accountId, input.accountId));
  });
}

export async function setAccountArchived(
  db: AppDatabase,
  input: { userId: string; accountId: string; archived: boolean },
): Promise<void> {
  const [account] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, input.userId)))
    .limit(1);
  if (!account) throw new MoneyError("Account not found");

  if (input.archived) {
    const balance = (await getLedgerBalances(db, input.userId)).find(
      (row) => row.accountId === input.accountId,
    );
    if (balance && balance.balanceMinor !== 0) {
      throw new MoneyError(
        "This account still has a balance. Move or adjust the money before archiving it.",
      );
    }
  }

  await db
    .update(accounts)
    .set({ archivedAt: input.archived ? Date.now() : null, updatedAt: Date.now() })
    .where(eq(accounts.id, input.accountId));
}

export async function listActiveAccounts(
  db: AppDatabase,
  userId: string,
): Promise<AccountSummary[]> {
  return (await listAccounts(db, userId)).filter((account) => account.archivedAt === null);
}

export async function listAccountTypes(db: AppDatabase) {
  return db.select().from(accountTypes).orderBy(asc(accountTypes.sortOrder));
}

export async function countAccounts(
  db: AppDatabase,
  userId: string,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), isNull(accounts.archivedAt)));
  return Number(row?.n ?? 0);
}
