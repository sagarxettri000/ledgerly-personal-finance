import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestContext, testQueryOne, type TestContext } from "./helpers";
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

beforeEach(async () => {
  ctx = await createTestContext();
});

afterEach(async () => {
  await ctx.close();
});

async function balanceOf(accountId: string): Promise<number> {
  const account = (await listAccounts(ctx.db, ctx.userId)).find((row) => row.id === accountId);
  if (!account) throw new Error("Account not found");
  return account.balanceMinor;
}

async function entryCount(userId = ctx.userId): Promise<number> {
  return (await testQueryOne<{ n: number }>(
    ctx.db,
    sql`select count(*) as n from journal_entries where user_id = ${userId}`,
  ))?.n ?? 0;
}

describe("opening balances", () => {
  it("records an opening balance through the ledger exactly once", async () => {
    const accountId = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 1_000_000,
    });

    expect(await balanceOf(accountId)).toBe(1_000_000);
    const trial = await getTrialBalance(ctx.db, ctx.userId);
    expect(trial.balanced).toBe(true);
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("supports balances beyond the 32-bit minor-unit limit", async () => {
    const openingBalanceMinor = 2_147_483_648;
    const accountId = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "High balance",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor,
    });

    expect(await balanceOf(accountId)).toBe(openingBalanceMinor);
    expect(await getTrialBalance(ctx.db, ctx.userId)).toEqual({
      balanced: true,
      byCurrency: { NPR: { debit: openingBalanceMinor, credit: openingBalanceMinor } },
    });
  });

  it("treats a credit card opening balance as money owed", async () => {
    const cardId = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Credit card",
      typeCode: "credit_card",
      currency: "NPR",
      openingBalanceMinor: 2_500_00,
    });

    // Liability accounts report a positive balance when money is owed.
    expect(await balanceOf(cardId)).toBe(250_000);
  });
});

describe("income and expenses", () => {
  it("increases cash on income and decreases it on expense", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 1_000_000,
    });

    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "income",
      occurredOn: "2026-07-05",
      description: "July salary",
      accountId: cash,
      categoryId: ctx.salaryCategoryId,
      amountMinor: 500_000,
    });

    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-06",
      description: "Groceries",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 1_250_50,
    });

    expect(await balanceOf(cash)).toBe(1_000_000 + 500_000 - 125_050);
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("splits an expense across categories without losing a paisa", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 500_000,
    });
    const other = await testQueryOne<{ id: string }>(ctx.db, sql`select id from categories where user_id = ${ctx.userId} and name = 'Shopping'`);
    if (!other) throw new Error("expected category");

    await createTransaction(ctx.db, {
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

    expect(await balanceOf(cash)).toBe(400_000);
    const splits = await testQueryOne<{ n: number; total: number }>(ctx.db, sql`select count(*) as n, sum(amount_minor) as total from transaction_splits`);
    expect(splits?.n).toBe(2);
    expect(splits?.total).toBe(100_000);
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("rejects a split whose parts do not equal the total", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });

    await expect(createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "expense",
        occurredOn: "2026-07-07",
        description: "Bad split",
        accountId: cash,
        amountMinor: 10_000,
        splits: [{ categoryId: ctx.foodCategoryId, amountMinor: 9_000 }],
      })).rejects.toThrow(/add up/i);
  });

  it("reduces spending when a refund is recorded", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });

    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-01",
      description: "Shoes",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 50_000,
    });
    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "refund",
      occurredOn: "2026-07-03",
      description: "Shoes returned",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 20_000,
    });

    expect(await balanceOf(cash)).toBe(70_000);
    const spend = await testQueryOne<{ total: number }>(ctx.db, sql`select sum(jl.debit_minor - jl.credit_minor) as total
          from journal_lines jl
          join journal_entries je on je.id = jl.entry_id
          join ledger_accounts la on la.id = jl.ledger_account_id
          where je.user_id = ${ctx.userId} and la.category_id = ${ctx.foodCategoryId}
            and je.status = 'posted'`);
    expect(spend?.total).toBe(30_000);
  });
});

describe("transfers", () => {
  it("moves money without creating income or expense", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 1_000_000,
    });
    const bank = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Bank",
      typeCode: "bank",
      currency: "NPR",
      openingBalanceMinor: 500_000,
    });

    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "transfer",
      occurredOn: "2026-07-10",
      description: "Cash deposit",
      fromAccountId: cash,
      toAccountId: bank,
      amountMinor: 300_000,
    });

    expect(await balanceOf(cash)).toBe(700_000);
    expect(await balanceOf(bank)).toBe(800_000);

    const incomeSpend = await testQueryOne<{ income: number; expense: number }>(ctx.db, sql`select
            coalesce(sum(case when type='income' then base_amount_minor else 0 end),0) as income,
            coalesce(sum(case when type='expense' then base_amount_minor else 0 end),0) as expense
          from transactions where user_id = ${ctx.userId}`);
    expect(incomeSpend?.income).toBe(0);
    expect(incomeSpend?.expense).toBe(0);
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("balances a cross-currency transfer with clearing accounts", async () => {
    const npr = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "NPR wallet",
      typeCode: "wallet",
      currency: "NPR",
      openingBalanceMinor: 10_000_00,
    });
    const usd = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "USD account",
      typeCode: "bank",
      currency: "USD",
    });

    await createTransaction(ctx.db, {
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

    expect(await balanceOf(npr)).toBe(10_000_00 - 5_000_00 - 100_00);
    expect(await balanceOf(usd)).toBe(35_84);

    const trial = await getTrialBalance(ctx.db, ctx.userId);
    expect(trial.balanced).toBe(true);
    expect(trial.byCurrency.NPR?.debit).toBe(trial.byCurrency.NPR?.credit);
    expect(trial.byCurrency.USD?.debit).toBe(trial.byCurrency.USD?.credit);
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("rejects a transfer to the same account", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });

    await expect(createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "transfer",
        occurredOn: "2026-07-11",
        description: "Loop",
        fromAccountId: cash,
        toAccountId: cash,
        amountMinor: 1000,
      })).rejects.toThrow(/different accounts/i);
  });
});

describe("idempotency", () => {
  it("does not duplicate a transaction submitted twice with the same key", async () => {
    const cash = await createAccount(ctx.db, {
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

    const first = await createTransaction(ctx.db, input);
    const second = await createTransaction(ctx.db, input);

    expect(second.transactionId).toBe(first.transactionId);
    expect(second.duplicate).toBe(true);
    expect(await balanceOf(cash)).toBe(75_000);
    expect(await entryCount()).toBe(2); // opening + one expense
    expect(
      (await testQueryOne<{ n: number }>(ctx.db, sql`select count(*) as n from transactions`))?.n,
    ).toBe(1);
  });
});

describe("corrections", () => {
  it("voids a transaction by reversing its entry", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });
    const { transactionId, journalEntryId } = await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-13",
      description: "Mistake",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 30_000,
    });

    await voidTransaction(ctx.db, { userId: ctx.userId, transactionId });

    expect(await balanceOf(cash)).toBe(100_000);
    const [entry] = await ctx.db
      .select()
      .from(journalEntries)
      .where(sql`id = ${journalEntryId}`).limit(1);
    expect(entry?.status).toBe("reversed");
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("edits by reversing and reposting, preserving history", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });
    const { transactionId } = await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-14",
      description: "Lunch",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 10_000,
    });

    await updateTransaction(ctx.db, {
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

    expect(await balanceOf(cash)).toBe(88_000);
    const totalEntries = await entryCount();
    expect(totalEntries).toBeGreaterThanOrEqual(4); // opening, original, reversal, replacement
    const lines = await ctx.db.select().from(journalLines);
    expect(lines.length).toBeGreaterThan(0);
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("counts a reversed entry zero times in the trial balance", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });
    const { journalEntryId } = await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "income",
      occurredOn: "2026-07-15",
      description: "Refund",
      accountId: cash,
      categoryId: ctx.salaryCategoryId,
      amountMinor: 1_000,
    });
    await reverseEntry(ctx.db, { userId: ctx.userId, entryId: journalEntryId });

    expect(await balanceOf(cash)).toBe(0);
    const trial = await getTrialBalance(ctx.db, ctx.userId);
    expect(trial.balanced).toBe(true);
  });
});

describe("safety", () => {
  it("rejects an unbalanced journal entry and writes nothing", async () => {
    const before = await entryCount();
    const accountsRows = await testQueryOne<{ id: string }>(ctx.db, sql`select id from ledger_accounts where user_id = ${ctx.userId} limit 1`);
    if (!accountsRows) throw new Error("missing ledger account");

    await expect(postEntry(ctx.db, {
        userId: ctx.userId,
        occurredOn: "2026-07-16",
        description: "Bad entry",
        kind: "adjustment",
        lines: [
          { ledgerAccountId: accountsRows.id, side: "debit", amountMinor: 100 },
          { ledgerAccountId: accountsRows.id, side: "credit", amountMinor: 90 },
        ],
      })).rejects.toThrow(/does not balance/i);

    expect(await entryCount()).toBe(before);
  });

  it("prevents one user from posting against another user's account", async () => {
    const theirs = await createAccount(ctx.db, {
      userId: ctx.otherUserId,
      name: "B cash",
      typeCode: "cash",
      currency: "NPR",
    });

    await expect(createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "expense",
        occurredOn: "2026-07-17",
        description: "Cross-user attempt",
        accountId: theirs,
        categoryId: ctx.foodCategoryId,
        amountMinor: 1_000,
      })).rejects.toThrow(/not found/i);
  });

  it("keeps each user's books independent", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 50_000,
    });
    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-18",
      description: "Dinner",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 5_000,
    });

    const otherAccounts = await listAccounts(ctx.db, ctx.otherUserId);
    expect(otherAccounts).toHaveLength(0);
    expect(await entryCount(ctx.otherUserId)).toBe(0);
    expect(await findLedgerProblems(ctx.db, ctx.otherUserId)).toEqual([]);
  });

  it("never stores a zero-amount transaction", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });

    await expect(createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "expense",
        occurredOn: "2026-07-19",
        description: "Nothing",
        accountId: cash,
        categoryId: ctx.foodCategoryId,
        amountMinor: 0,
      })).rejects.toThrow(/greater than zero/i);
  });
});

describe("ledger integrity", () => {
  it("reports no problems after a busy sequence of operations", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 2_000_000,
    });
    const bank = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Bank",
      typeCode: "bank",
      currency: "NPR",
    });

    for (let i = 0; i < 12; i += 1) {
      await createTransaction(ctx.db, {
        userId: ctx.userId,
        type: "expense",
        occurredOn: `2026-07-${String((i % 27) + 1).padStart(2, "0")}`,
        description: `Expense ${i}`,
        accountId: cash,
        categoryId: ctx.foodCategoryId,
        amountMinor: 1000 + i * 111,
      });
    }
    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "transfer",
      occurredOn: "2026-07-20",
      description: "Deposit",
      fromAccountId: cash,
      toAccountId: bank,
      amountMinor: 500_000,
    });
    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "income",
      occurredOn: "2026-07-21",
      description: "Salary",
      accountId: bank,
      categoryId: ctx.salaryCategoryId,
      amountMinor: 900_000,
    });

    const trial = await getTrialBalance(ctx.db, ctx.userId);
    expect(trial.balanced).toBe(true);
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
    expect(await balanceOf(bank)).toBe(1_400_000);

    const rows = await ctx.db.select().from(transactions);
    expect(rows).toHaveLength(14);
  });
});
