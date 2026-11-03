import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestContext, type TestContext } from "./helpers";
import { createAccount, listAccounts } from "@/server/services/accounts";
import {
  createTransaction,
  updateTransaction,
  voidTransaction,
} from "@/server/services/transactions";
import { findLedgerProblems, getTrialBalance, postEntry, reverseEntry } from "@/server/services/ledger";
import { journalEntries, journalLines, transactions } from "@/server/db/schema";
import { sql } from "drizzle-orm";

let ctx: TestContext;

beforeEach(() => {
  ctx = createTestContext();
});

afterEach(() => {
  ctx.close();
});

function balanceOf(accountId: string): number {
  const account = listAccounts(ctx.db, ctx.userId).find((row) => row.id === accountId);
  if (!account) throw new Error("Account not found");
  return account.balanceMinor;
}

function entryCount(userId = ctx.userId): number {
  return ctx.db.get<{ n: number }>(
    sql`select count(*) as n from journal_entries where user_id = ${userId}`,
  )?.n ?? 0;
}

describe("opening balances", () => {
  it("records an opening balance through the ledger exactly once", () => {
    const accountId = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 1_000_000,
    });

    expect(balanceOf(accountId)).toBe(1_000_000);
    const trial = getTrialBalance(ctx.db, ctx.userId);
    expect(trial.balanced).toBe(true);
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("treats a credit card opening balance as money owed", () => {
    const cardId = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Credit card",
      typeCode: "credit_card",
      currency: "NPR",
      openingBalanceMinor: 2_500_00,
    });

    // Liability accounts report a positive balance when money is owed.
    expect(balanceOf(cardId)).toBe(250_000);
  });
});

describe("income and expenses", () => {
  it("increases cash on income and decreases it on expense", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 1_000_000,
    });

    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "income",
      occurredOn: "2026-07-05",
      description: "July salary",
      accountId: cash,
      categoryId: ctx.salaryCategoryId,
      amountMinor: 500_000,
    });

    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-06",
      description: "Groceries",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 1_250_50,
    });

    expect(balanceOf(cash)).toBe(1_000_000 + 500_000 - 125_050);
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("splits an expense across categories without losing a paisa", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 500_000,
    });
    const other = ctx.db.get<{ id: string }>(
      sql`select id from categories where user_id = ${ctx.userId} and name = 'Shopping'`,
    );
    if (!other) throw new Error("expected category");

    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-07",
      description: "Supermarket",
      accountId: cash,
      amountMinor: 100_000,
      splits: [
        { categoryId: ctx.foodCategoryId, amountMinor: 60_000 },
        { categoryId: other.id, amountMinor: 40_000 },
      ],
    });

    expect(balanceOf(cash)).toBe(400_000);
    const splits = ctx.db.get<{ n: number; total: number }>(
      sql`select count(*) as n, sum(amount_minor) as total from transaction_splits`,
    );
    expect(splits?.n).toBe(2);
    expect(splits?.total).toBe(100_000);
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("rejects a split whose parts do not equal the total", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });

    expect(() =>
      createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "expense",
        occurredOn: "2026-07-07",
        description: "Bad split",
        accountId: cash,
        amountMinor: 10_000,
        splits: [{ categoryId: ctx.foodCategoryId, amountMinor: 9_000 }],
      }),
    ).toThrow(/add up/i);
  });

  it("reduces spending when a refund is recorded", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });

    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-01",
      description: "Shoes",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 50_000,
    });
    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "refund",
      occurredOn: "2026-07-03",
      description: "Shoes returned",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 20_000,
    });

    expect(balanceOf(cash)).toBe(70_000);
    const spend = ctx.db.get<{ total: number }>(
      sql`select sum(jl.debit_minor - jl.credit_minor) as total
          from journal_lines jl
          join journal_entries je on je.id = jl.entry_id
          join ledger_accounts la on la.id = jl.ledger_account_id
          where je.user_id = ${ctx.userId} and la.category_id = ${ctx.foodCategoryId}
            and je.status = 'posted'`,
    );
    expect(spend?.total).toBe(30_000);
  });
});

describe("transfers", () => {
  it("moves money without creating income or expense", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 1_000_000,
    });
    const bank = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Bank",
      typeCode: "bank",
      currency: "NPR",
      openingBalanceMinor: 500_000,
    });

    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "transfer",
      occurredOn: "2026-07-10",
      description: "Cash deposit",
      fromAccountId: cash,
      toAccountId: bank,
      amountMinor: 300_000,
    });

    expect(balanceOf(cash)).toBe(700_000);
    expect(balanceOf(bank)).toBe(800_000);

    const incomeSpend = ctx.db.get<{ income: number; expense: number }>(
      sql`select
            coalesce(sum(case when type='income' then base_amount_minor else 0 end),0) as income,
            coalesce(sum(case when type='expense' then base_amount_minor else 0 end),0) as expense
          from transactions where user_id = ${ctx.userId}`,
    );
    expect(incomeSpend?.income).toBe(0);
    expect(incomeSpend?.expense).toBe(0);
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("balances a cross-currency transfer with clearing accounts", () => {
    const npr = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "NPR wallet",
      typeCode: "wallet",
      currency: "NPR",
      openingBalanceMinor: 10_000_00,
    });
    const usd = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "USD account",
      typeCode: "bank",
      currency: "USD",
    });

    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "transfer",
      occurredOn: "2026-07-11",
      description: "Fund USD account",
      fromAccountId: npr,
      toAccountId: usd,
      amountMinor: 5_000_00,
      toAmountMinor: 35_84,
      feeMinor: 100_00,
    });

    expect(balanceOf(npr)).toBe(10_000_00 - 5_000_00 - 100_00);
    expect(balanceOf(usd)).toBe(35_84);

    const trial = getTrialBalance(ctx.db, ctx.userId);
    expect(trial.balanced).toBe(true);
    expect(trial.byCurrency.NPR?.debit).toBe(trial.byCurrency.NPR?.credit);
    expect(trial.byCurrency.USD?.debit).toBe(trial.byCurrency.USD?.credit);
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("rejects a transfer to the same account", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });

    expect(() =>
      createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "transfer",
        occurredOn: "2026-07-11",
        description: "Loop",
        fromAccountId: cash,
        toAccountId: cash,
        amountMinor: 1000,
      }),
    ).toThrow(/different accounts/i);
  });
});

describe("idempotency", () => {
  it("does not duplicate a transaction submitted twice with the same key", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });

    const input = {
      userId: ctx.userId,
      type: "expense" as const,
      occurredOn: "2026-07-12",
      description: "Double click",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 25_000,
      idempotencyKey: "test-key-1",
    };

    const first = createTransaction(ctx.db, input);
    const second = createTransaction(ctx.db, input);

    expect(second.transactionId).toBe(first.transactionId);
    expect(second.duplicate).toBe(true);
    expect(balanceOf(cash)).toBe(75_000);
    expect(entryCount()).toBe(2); // opening + one expense
    expect(
      ctx.db.get<{ n: number }>(sql`select count(*) as n from transactions`)?.n,
    ).toBe(1);
  });
});

describe("corrections", () => {
  it("voids a transaction by reversing its entry", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });
    const { transactionId, journalEntryId } = createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-13",
      description: "Mistake",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 30_000,
    });

    voidTransaction(ctx.db, { userId: ctx.userId, transactionId });

    expect(balanceOf(cash)).toBe(100_000);
    const entry = ctx.db
      .select()
      .from(journalEntries)
      .where(sql`id = ${journalEntryId}`)
      .get();
    expect(entry?.status).toBe("reversed");
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("edits by reversing and reposting, preserving history", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });
    const { transactionId } = createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-14",
      description: "Lunch",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 10_000,
    });

    updateTransaction(ctx.db, {
      userId: ctx.userId,
      transactionId,
      values: {
        userId: ctx.userId,
        type: "expense",
        occurredOn: "2026-07-14",
        description: "Lunch (corrected)",
        accountId: cash,
        categoryId: ctx.foodCategoryId,
        amountMinor: 12_000,
      },
    });

    expect(balanceOf(cash)).toBe(88_000);
    const totalEntries = entryCount();
    expect(totalEntries).toBeGreaterThanOrEqual(4); // opening, original, reversal, replacement
    const lines = ctx.db.select().from(journalLines).all();
    expect(lines.length).toBeGreaterThan(0);
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("counts a reversed entry zero times in the trial balance", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });
    const { journalEntryId } = createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "income",
      occurredOn: "2026-07-15",
      description: "Refund",
      accountId: cash,
      categoryId: ctx.salaryCategoryId,
      amountMinor: 1_000,
    });
    reverseEntry(ctx.db, { userId: ctx.userId, entryId: journalEntryId });

    expect(balanceOf(cash)).toBe(0);
    const trial = getTrialBalance(ctx.db, ctx.userId);
    expect(trial.balanced).toBe(true);
  });
});

describe("safety", () => {
  it("rejects an unbalanced journal entry and writes nothing", () => {
    const before = entryCount();
    const accountsRows = ctx.db.get<{ id: string }>(
      sql`select id from ledger_accounts where user_id = ${ctx.userId} limit 1`,
    );
    if (!accountsRows) throw new Error("missing ledger account");

    expect(() =>
      postEntry(ctx.db, {
        userId: ctx.userId,
        occurredOn: "2026-07-16",
        description: "Bad entry",
        kind: "adjustment",
        lines: [
          { ledgerAccountId: accountsRows.id, side: "debit", amountMinor: 100 },
          { ledgerAccountId: accountsRows.id, side: "credit", amountMinor: 90 },
        ],
      }),
    ).toThrow(/does not balance/i);

    expect(entryCount()).toBe(before);
  });

  it("prevents one user from posting against another user's account", () => {
    const theirs = createAccount(ctx.db, {
      userId: ctx.otherUserId,
      name: "B cash",
      typeCode: "cash",
      currency: "NPR",
    });

    expect(() =>
      createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "expense",
        occurredOn: "2026-07-17",
        description: "Cross-user attempt",
        accountId: theirs,
        categoryId: ctx.foodCategoryId,
        amountMinor: 1_000,
      }),
    ).toThrow(/not found/i);
  });

  it("keeps each user's books independent", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 50_000,
    });
    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-18",
      description: "Dinner",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 5_000,
    });

    const otherAccounts = listAccounts(ctx.db, ctx.otherUserId);
    expect(otherAccounts).toHaveLength(0);
    expect(entryCount(ctx.otherUserId)).toBe(0);
    expect(findLedgerProblems(ctx.db, ctx.otherUserId)).toEqual([]);
  });

  it("never stores a zero-amount transaction", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });

    expect(() =>
      createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "expense",
        occurredOn: "2026-07-19",
        description: "Nothing",
        accountId: cash,
        categoryId: ctx.foodCategoryId,
        amountMinor: 0,
      }),
    ).toThrow(/greater than zero/i);
  });
});

describe("ledger integrity", () => {
  it("reports no problems after a busy sequence of operations", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 2_000_000,
    });
    const bank = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Bank",
      typeCode: "bank",
      currency: "NPR",
    });

    for (let i = 0; i < 12; i += 1) {
      createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "expense",
        occurredOn: `2026-07-${String((i % 27) + 1).padStart(2, "0")}`,
        description: `Expense ${i}`,
        accountId: cash,
        categoryId: ctx.foodCategoryId,
        amountMinor: 1000 + i * 111,
      });
    }
    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "transfer",
      occurredOn: "2026-07-20",
      description: "Deposit",
      fromAccountId: cash,
      toAccountId: bank,
      amountMinor: 500_000,
    });
    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "income",
      occurredOn: "2026-07-21",
      description: "Salary",
      accountId: bank,
      categoryId: ctx.salaryCategoryId,
      amountMinor: 900_000,
    });

    const trial = getTrialBalance(ctx.db, ctx.userId);
    expect(trial.balanced).toBe(true);
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
    expect(balanceOf(bank)).toBe(1_400_000);

    const rows = ctx.db.select().from(transactions).all();
    expect(rows).toHaveLength(14);
  });
});
