import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import {
  journalEntries,
  journalLines,
  ledgerAccounts,
} from "@/server/db/schema";
import { MoneyError, isCurrencyCode } from "@/lib/money";
import { isIsoDate } from "@/lib/dates";

export type EntryKind =
  | "income"
  | "expense"
  | "transfer"
  | "refund"
  | "adjustment"
  | "opening"
  | "reversal";

export type LedgerKind = "asset" | "liability" | "equity" | "income" | "expense";
export type NormalBalance = "debit" | "credit";

export interface DraftLine {
  ledgerAccountId: string;
  /** 'debit' or 'credit'. Exactly one side per line. */
  side: NormalBalance;
  amountMinor: number;
  memo?: string;
}

export interface PostEntryInput {
  userId: string;
  occurredOn: string;
  description: string;
  kind: EntryKind;
  lines: DraftLine[];
  idempotencyKey?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  reversesEntryId?: string | null;
  fxRateMicro?: number | null;
}

export interface PostedEntry {
  entryId: string;
  created: boolean;
}

export class LedgerError extends MoneyError {}

/**
 * Post a balanced journal entry.
 *
 * Invariants enforced before any write:
 *  - at least two lines
 *  - every amount is a positive safe integer in minor units
 *  - every line's currency matches its ledger account currency
 *  - every ledger account belongs to the user
 *  - debits equal credits for each currency independently
 *  - dates are real calendar dates
 *
 * The write is atomic: an invalid draft leaves no partial rows behind.
 */
export function postEntry(db: AppDatabase, input: PostEntryInput): PostedEntry {
  if (!isIsoDate(input.occurredOn)) throw new LedgerError("A valid date is required");
  if (input.lines.length < 2) throw new LedgerError("A journal entry needs at least two lines");
  if (!input.description.trim()) throw new LedgerError("A description is required");

  if (input.idempotencyKey) {
    const existing = db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.userId, input.userId),
          eq(journalEntries.idempotencyKey, input.idempotencyKey),
        ),
      )
      .get();
    if (existing) return { entryId: existing.id, created: false };
  }

  const accountsById = new Map<
    string,
    { id: string; currency: string; userId: string; normalBalance: string }
  >();
  for (const line of input.lines) {
    if (accountsById.has(line.ledgerAccountId)) continue;
    const account = db
      .select({
        id: ledgerAccounts.id,
        currency: ledgerAccounts.currency,
        userId: ledgerAccounts.userId,
        normalBalance: ledgerAccounts.normalBalance,
      })
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, line.ledgerAccountId))
      .get();
    if (!account || account.userId !== input.userId) {
      throw new LedgerError("Journal line references an unknown ledger account");
    }
    accountsById.set(account.id, account);
  }

  const totals = new Map<string, { debit: number; credit: number }>();
  for (const line of input.lines) {
    const account = accountsById.get(line.ledgerAccountId)!;
    if (!isCurrencyCode(account.currency)) {
      throw new LedgerError(`Ledger account has unsupported currency ${account.currency}`);
    }
    if (!Number.isSafeInteger(line.amountMinor) || line.amountMinor <= 0) {
      throw new LedgerError("Journal line amounts must be positive whole minor units");
    }
    const bucket = totals.get(account.currency) ?? { debit: 0, credit: 0 };
    if (line.side === "debit") bucket.debit += line.amountMinor;
    else bucket.credit += line.amountMinor;
    if (!Number.isSafeInteger(bucket.debit) || !Number.isSafeInteger(bucket.credit)) {
      throw new LedgerError("Journal entry amount overflow");
    }
    totals.set(account.currency, bucket);
  }

  for (const [currency, bucket] of totals) {
    if (bucket.debit !== bucket.credit) {
      throw new LedgerError(
        `Journal entry does not balance in ${currency}: debits ${bucket.debit} ≠ credits ${bucket.credit}`,
      );
    }
  }

  return db.transaction((tx) => {
    const next = tx
      .get<{ n: number }>(
        sql`select coalesce(max(${journalEntries.entryNumber}), 0) + 1 as n from ${journalEntries} where ${journalEntries.userId} = ${input.userId}`,
      ) as { n: number } | undefined;

    const entryId = randomUUID();
    const now = Date.now();

    tx.insert(journalEntries)
      .values({
        id: entryId,
        userId: input.userId,
        entryNumber: next?.n ?? 1,
        occurredOn: input.occurredOn,
        description: input.description.trim(),
        kind: input.kind,
        status: "posted",
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        reversesEntryId: input.reversesEntryId ?? null,
        fxRateMicro: input.fxRateMicro ?? null,
        createdAt: now,
      })
      .run();

    for (const line of input.lines) {
      const account = accountsById.get(line.ledgerAccountId)!;
      tx.insert(journalLines)
        .values({
          id: randomUUID(),
          entryId,
          ledgerAccountId: line.ledgerAccountId,
          currency: account.currency,
          debitMinor: line.side === "debit" ? line.amountMinor : 0,
          creditMinor: line.side === "credit" ? line.amountMinor : 0,
          memo: line.memo ?? null,
        })
        .run();
    }

    return { entryId, created: true };
  });
}

/** Reverse a posted entry by posting its mirror image and marking the original. */
export function reverseEntry(
  db: AppDatabase,
  input: { userId: string; entryId: string; description?: string; idempotencyKey?: string | null },
): PostedEntry {
  const original = db
    .select()
    .from(journalEntries)
    .where(and(eq(journalEntries.id, input.entryId), eq(journalEntries.userId, input.userId)))
    .get();
  if (!original) throw new LedgerError("Journal entry not found");
  if (original.status === "reversed") throw new LedgerError("Journal entry is already reversed");

  const lines = db
    .select()
    .from(journalLines)
    .where(eq(journalLines.entryId, original.id))
    .all();
  if (lines.length === 0) throw new LedgerError("Journal entry has no lines");

  return db.transaction((tx) => {
    const posted = postEntry(tx as AppDatabase, {
      userId: input.userId,
      occurredOn: original.occurredOn,
      description: input.description ?? `Reversal of entry #${original.entryNumber}: ${original.description}`,
      kind: "reversal",
      reversesEntryId: original.id,
      idempotencyKey: input.idempotencyKey ?? null,
      lines: lines.map((line) => ({
        ledgerAccountId: line.ledgerAccountId,
        side: line.debitMinor > 0 ? "credit" : "debit",
        amountMinor: line.debitMinor > 0 ? line.debitMinor : line.creditMinor,
        memo: line.memo ?? undefined,
      })),
    });
    tx.update(journalEntries)
      .set({ status: "reversed" })
      .where(eq(journalEntries.id, original.id))
      .run();
    return posted;
  });
}

export interface LedgerBalance {
  ledgerAccountId: string;
  accountId: string | null;
  categoryId: string | null;
  name: string;
  kind: LedgerKind;
  currency: string;
  normalBalance: NormalBalance;
  debitMinor: number;
  creditMinor: number;
  /** Signed in the account's normal direction: positive means "as expected". */
  balanceMinor: number;
}

/** Compute balances strictly from posted journal lines. */
export function getLedgerBalances(db: AppDatabase, userId: string): LedgerBalance[] {
  const accounts = db
    .select()
    .from(ledgerAccounts)
    .where(eq(ledgerAccounts.userId, userId))
    .all();

  // Every posted entry counts, including entries that have been reversed and
  // the explicit reversal entries that offset them. Excluding either side of a
  // reversal pair would double-count the correction.
  const totals = db.all<{ ledger_account_id: string; d: number; c: number }>(
    sql`select jl.ledger_account_id as ledger_account_id,
               sum(jl.debit_minor) as d,
               sum(jl.credit_minor) as c
        from journal_lines jl
        join journal_entries je on je.id = jl.entry_id
        where je.user_id = ${userId}
        group by jl.ledger_account_id`,
  );

  const totalsByAccount = new Map(totals.map((row) => [row.ledger_account_id, row]));

  return accounts.map((account) => {
    const total = totalsByAccount.get(account.id);
    const debitMinor = total?.d ?? 0;
    const creditMinor = total?.c ?? 0;
    const raw = debitMinor - creditMinor;
    return {
      ledgerAccountId: account.id,
      accountId: account.accountId,
      categoryId: account.categoryId,
      name: account.name,
      kind: account.kind as LedgerKind,
      currency: account.currency,
      normalBalance: account.normalBalance as NormalBalance,
      debitMinor,
      creditMinor,
      balanceMinor: account.normalBalance === "debit" ? raw : -raw,
    };
  });
}

/** Trial balance used by tests and the integrity check. */
export function getTrialBalance(
  db: AppDatabase,
  userId: string,
): { balanced: boolean; byCurrency: Record<string, { debit: number; credit: number }> } {
  const rows = db.all<{ currency: string; d: number; c: number }>(
    sql`select jl.currency as currency, sum(jl.debit_minor) as d, sum(jl.credit_minor) as c
        from journal_lines jl
        join journal_entries je on je.id = jl.entry_id
        where je.user_id = ${userId}
        group by jl.currency`,
  );

  const byCurrency: Record<string, { debit: number; credit: number }> = {};
  let balanced = true;
  for (const row of rows) {
    byCurrency[row.currency] = { debit: row.d, credit: row.c };
    if (row.d !== row.c) balanced = false;
  }
  return { balanced, byCurrency };
}

/** All imbalance problems for a user; empty array means the books are sound. */
export function findLedgerProblems(db: AppDatabase, userId: string): string[] {
  const problems: string[] = [];
  const trial = getTrialBalance(db, userId);
  for (const [currency, totals] of Object.entries(trial.byCurrency)) {
    if (totals.debit !== totals.credit) {
      problems.push(
        `Trial balance imbalance in ${currency}: debits ${totals.debit} vs credits ${totals.credit}`,
      );
    }
  }

  const negativeLines = db.get<{ n: number }>(
    sql`select count(*) as n from journal_lines jl
        join journal_entries je on je.id = jl.entry_id
        where je.user_id = ${userId} and (jl.debit_minor < 0 or jl.credit_minor < 0)`,
  );
  if ((negativeLines?.n ?? 0) > 0) problems.push("Journal lines contain negative amounts");

  const twoSided = db.get<{ n: number }>(
    sql`select count(*) as n from journal_lines jl
        join journal_entries je on je.id = jl.entry_id
        where je.user_id = ${userId}
          and ((jl.debit_minor > 0 and jl.credit_minor > 0) or (jl.debit_minor = 0 and jl.credit_minor = 0))`,
  );
  if ((twoSided?.n ?? 0) > 0) problems.push("Journal lines must have exactly one non-zero side");

  return problems;
}
