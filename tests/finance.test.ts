import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createTestContext, type TestContext } from "./helpers";
import {
  accounts,
  auditLogs,
  categories,
  profiles,
  transactions,
  userPreferences,
  users,
} from "@/server/db/schema";
import { createAccount, listAccounts } from "@/server/services/accounts";
import {
  createTransaction,
  getTransaction,
  voidTransaction,
} from "@/server/services/transactions";
import { createBudget, listBudgets } from "@/server/services/budgets";
import { createGoal, listGoals, recordGoalContribution } from "@/server/services/goals";
import { createBill, listBills, payBill, updateBill } from "@/server/services/bills";
import {
  createSubscription,
  equivalents,
  listSubscriptions,
} from "@/server/services/subscriptions";
import { amortize, createDebt, listDebts, recordDebtPayment } from "@/server/services/debts";
import { getAnalytics, getDashboard, getNetWorth } from "@/server/services/reports";
import { findLedgerProblems } from "@/server/services/ledger";
import { commitImport, csvCell, exportTransactionsCsv, previewImport, toCsv } from "@/server/services/csv";
import { upsertRate } from "@/server/services/fx";
import { todayIn } from "@/lib/dates";
import { resetUserFinanceData } from "@/server/services/reset";
import { deleteUserAccount } from "@/server/services/account-deletion";
import { listNotifications, syncNotifications } from "@/server/services/notifications";

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});

afterEach(async () => {
  await ctx.close();
});

async function categoryId(name: string, userId = ctx.userId): Promise<string> {
  const [row] = await ctx.db
    .select()
    .from(categories)
    .where(and(eq(categories.userId, userId), eq(categories.name, name))).limit(1);
  if (!row) throw new Error(`Missing category ${name}`);
  return row.id;
}

async function balanceOf(accountId: string, userId = ctx.userId): Promise<number> {
  const account = (await listAccounts(ctx.db, userId)).find((row) => row.id === accountId);
  if (!account) throw new Error("Account not found");
  return account.balanceMinor;
}

describe("multi-currency opening balances", () => {
  it("posts a foreign-currency opening balance without inventing a rate", async () => {
    const usd = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "USD wallet",
      typeCode: "wallet",
      currency: "USD",
      openingBalanceMinor: 100_000,
    });

    expect(await balanceOf(usd)).toBe(100_000);
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("translates foreign balances only when reporting net worth", async () => {
    const usd = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "USD savings",
      typeCode: "savings",
      currency: "USD",
      openingBalanceMinor: 100_000,
    });
    await upsertRate(ctx.db, {
      userId: ctx.userId,
      base: "USD",
      quote: "NPR",
      rateMicro: 139_500_000,
      asOf: "2026-01-01",
    });

    const netWorth = await getNetWorth(ctx.db, ctx.userId, "2026-07-01");
    expect(await balanceOf(usd)).toBe(100_000);
    expect(netWorth.assetsMinor).toBe(13_950_000);
    expect(netWorth.missingRates).toEqual([]);
  });
});

describe("account deletion", () => {
  it("deletes a sole account with money only after both confirmations", async () => {
    const accountId = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Only account",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 25_000,
    });
    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-10",
      description: "Account-linked expense",
      accountId,
      categoryId: ctx.foodCategoryId,
      amountMinor: 500,
    });

    await expect(
      deleteUserAccount(ctx.db, {
        userId: ctx.userId,
        accountId,
        confirmation: "DELETE",
        accountName: "Not the account",
      }),
    ).rejects.toThrow("The account name does not match");
    expect(await listAccounts(ctx.db, ctx.userId)).toHaveLength(1);

    await deleteUserAccount(ctx.db, {
      userId: ctx.userId,
      accountId,
      confirmation: "DELETE",
      accountName: "Only account",
    });

    expect(await listAccounts(ctx.db, ctx.userId)).toHaveLength(0);
    expect(
      await ctx.db.select().from(transactions).where(eq(transactions.userId, ctx.userId)),
    ).toHaveLength(0);
    const [audit] = await ctx.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.userId, ctx.userId), eq(auditLogs.action, "account.deleted")));
    expect(audit?.entityId).toBe(accountId);
  });
});

describe("financial data reset", () => {
  it("clears only the selected user's finances and keeps their identity and preferences", async () => {
    const accountId = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Personal cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 50_000,
    });
    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-10",
      description: "Lunch",
      accountId,
      categoryId: ctx.foodCategoryId,
      amountMinor: 1_000,
    });
    await createBudget(ctx.db, {
      userId: ctx.userId,
      name: "Personal budget",
      period: "monthly",
      anchorDate: "2026-07-10",
      allocations: [{ categoryId: ctx.foodCategoryId, allocatedMinor: 5_000 }],
    });
    await createAccount(ctx.db, {
      userId: ctx.otherUserId,
      name: "Other user's cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 10_000,
    });

    const [beforeUser] = await ctx.db.select().from(users).where(eq(users.id, ctx.userId));
    const [beforeProfile] = await ctx.db.select().from(profiles).where(eq(profiles.userId, ctx.userId));
    const [beforePreferences] = await ctx.db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, ctx.userId));

    const result = await resetUserFinanceData(ctx.db, ctx.userId);

    expect(result.receiptCleanupFailed).toBe(false);
    expect(await listAccounts(ctx.db, ctx.userId)).toHaveLength(0);
    expect(await listAccounts(ctx.db, ctx.otherUserId)).toHaveLength(1);
    expect(await listBudgets(ctx.db, ctx.userId, "2026-07-20")).toHaveLength(0);
    expect(
      await ctx.db.select().from(transactions).where(eq(transactions.userId, ctx.userId)),
    ).toHaveLength(0);
    expect(
      await ctx.db.select().from(accounts).where(eq(accounts.userId, ctx.userId)),
    ).toHaveLength(0);
    expect(
      await ctx.db.select().from(categories).where(eq(categories.userId, ctx.userId)),
    ).toHaveLength(15);
    const [afterUser] = await ctx.db.select().from(users).where(eq(users.id, ctx.userId));
    const [afterProfile] = await ctx.db.select().from(profiles).where(eq(profiles.userId, ctx.userId));
    const [afterPreferences] = await ctx.db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, ctx.userId));
    expect(afterUser).toEqual(beforeUser);
    expect(afterProfile).toEqual(beforeProfile);
    expect(afterPreferences).toEqual(beforePreferences);
    const resetEvents = await ctx.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.userId, ctx.userId), eq(auditLogs.action, "user.finances_reset")));
    expect(resetEvents).toHaveLength(1);
  });
});

describe("notifications", () => {
  it("creates bill reminders once and keeps them available to the signed-in account", async () => {
    await createBill(ctx.db, {
      userId: ctx.userId,
      name: "Internet",
      amountMinor: 4_500,
      currency: "NPR",
      dueDate: "2026-07-12",
      recurrence: "none",
      categoryId: ctx.foodCategoryId,
    });

    await syncNotifications(ctx.db, ctx.userId, "2026-07-10", "NPR");
    await syncNotifications(ctx.db, ctx.userId, "2026-07-10", "NPR");

    const { rows, unread } = await listNotifications(ctx.db, ctx.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.title).toBe("Internet is due soon");
    expect(rows[0]?.href).toBe("/bills");
    expect(unread).toBe(1);
  });
});

describe("budgets", () => {
  it("derives spend from the ledger and lets refunds reduce it", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 1_000_000,
    });
    const budgetId = await createBudget(ctx.db, {
      userId: ctx.userId,
      name: "July household",
      period: "monthly",
      anchorDate: "2026-07-15",
      allocations: [{ categoryId: ctx.foodCategoryId, allocatedMinor: 100_000 }],
    });

    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-10",
      description: "Groceries",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 25_000,
    });
    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "refund",
      occurredOn: "2026-07-11",
      description: "Returned item",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 5_000,
    });

    const budget = (await listBudgets(ctx.db, ctx.userId, "2026-07-20")).find(
      (row) => row.id === budgetId,
    );
    expect(budget).toBeDefined();
    expect(budget?.startDate).toBe("2026-07-01");
    expect(budget?.endDate).toBe("2026-07-31");
    expect(budget?.spentMinor).toBe(20_000);
    expect(budget?.remainingMinor).toBe(80_000);
    expect(budget?.allocations[0]?.percentUsed).toBe(20);
    expect(budget?.status).toBe("on_track");
  });

  it("refuses to budget an income category", async () => {
    await expect(createBudget(ctx.db, {
        userId: ctx.userId,
        name: "Bad budget",
        period: "monthly",
        anchorDate: "2026-07-15",
        allocations: [{ categoryId: ctx.salaryCategoryId, allocatedMinor: 10_000 }],
      })).rejects.toThrow(/expense/i);
  });
});

describe("savings goals", () => {
  it("tracks contributions and withdrawals as a plan, not a bank balance", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });
    const goalId = await createGoal(ctx.db, {
      userId: ctx.userId,
      name: "Emergency fund",
      targetMinor: 250_000,
      targetDate: "2026-12-31",
    });

    await recordGoalContribution(ctx.db, {
      userId: ctx.userId,
      goalId,
      amountMinor: 60_000,
      direction: "contribute",
      occurredOn: "2026-07-01",
    });
    await recordGoalContribution(ctx.db, {
      userId: ctx.userId,
      goalId,
      amountMinor: 10_000,
      direction: "withdraw",
      occurredOn: "2026-07-02",
    });

    let goal = (await listGoals(ctx.db, ctx.userId, "2026-07-15")).find((row) => row.id === goalId);
    expect(goal?.savedMinor).toBe(50_000);
    expect(goal?.remainingMinor).toBe(200_000);
    expect(goal?.status).toBe("active");
    expect(await balanceOf(cash)).toBe(100_000);

    await expect(recordGoalContribution(ctx.db, {
        userId: ctx.userId,
        goalId,
        amountMinor: 60_000,
        direction: "withdraw",
        occurredOn: "2026-07-03",
      })).rejects.toThrow(/more than/i);

    await recordGoalContribution(ctx.db, {
      userId: ctx.userId,
      goalId,
      amountMinor: 200_000,
      direction: "contribute",
      occurredOn: "2026-07-04",
    });
    goal = (await listGoals(ctx.db, ctx.userId, "2026-07-15")).find((row) => row.id === goalId);
    expect(goal?.status).toBe("achieved");
    expect(goal?.percentComplete).toBe(100);
  });
});

describe("bills", () => {
  it("posts a real expense and schedules the next recurring occurrence", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 500_000,
    });
    const billId = await createBill(ctx.db, {
      userId: ctx.userId,
      name: "Internet",
      amountMinor: 100_000,
      currency: "NPR",
      dueDate: "2026-07-10",
      recurrence: "monthly",
      accountId: cash,
      categoryId: await categoryId("Bills & Subscriptions"),
    });

    const result = await payBill(ctx.db, {
      userId: ctx.userId,
      billId,
      accountId: cash,
      occurredOn: "2026-07-10",
    });
    expect(result.nextBillId).toBeTruthy();
    expect(await balanceOf(cash)).toBe(400_000);

    const bills = await listBills(ctx.db, ctx.userId, "2026-07-15");
    expect(bills.find((bill) => bill.id === billId)?.effectiveStatus).toBe("paid");
    const next = bills.find((bill) => bill.id === result.nextBillId);
    expect(next?.dueDate).toBe("2026-08-10");
    expect(next?.status).toBe("upcoming");

    await expect(payBill(ctx.db, {
        userId: ctx.userId,
        billId,
        accountId: cash,
        occurredOn: "2026-07-11",
      })).rejects.toThrow(/already paid/i);
  });

  it("rejects cross-user references and income categories", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });
    const billId = await createBill(ctx.db, {
      userId: ctx.userId,
      name: "Rent",
      amountMinor: 50_000,
      currency: "NPR",
      dueDate: "2026-07-10",
      recurrence: "none",
      accountId: cash,
      categoryId: await categoryId("Housing & Utilities"),
    });
    const otherAccount = await createAccount(ctx.db, {
      userId: ctx.otherUserId,
      name: "Other cash",
      typeCode: "cash",
      currency: "NPR",
    });
    const otherCategory = await categoryId("Food & Dining", ctx.otherUserId);

    await expect(updateBill(ctx.db, {
        userId: ctx.userId,
        billId,
        name: "Hijacked",
        amountMinor: 50_000,
        dueDate: "2026-07-10",
        recurrence: "none",
        accountId: otherAccount,
      })).rejects.toThrow(/account not found/i);

    await expect(updateBill(ctx.db, {
        userId: ctx.userId,
        billId,
        name: "Hijacked",
        amountMinor: 50_000,
        dueDate: "2026-07-10",
        recurrence: "none",
        categoryId: otherCategory,
      })).rejects.toThrow(/category not found/i);

    await expect(createBill(ctx.db, {
        userId: ctx.userId,
        name: "Salary bill",
        amountMinor: 50_000,
        currency: "NPR",
        dueDate: "2026-07-10",
        recurrence: "none",
        categoryId: ctx.salaryCategoryId,
      })).rejects.toThrow(/expense category/i);
  });
});

describe("subscriptions", () => {
  it("calculates monthly and yearly equivalents exactly", async () => {
    expect(equivalents(100_000, "monthly")).toEqual({ monthly: 100_000, yearly: 1_200_000 });
    expect(equivalents(100_000, "weekly")).toEqual({ monthly: 433_333, yearly: 5_200_000 });
    expect(equivalents(100_000, "quarterly")).toEqual({ monthly: 33_333, yearly: 400_000 });
    expect(equivalents(100_000, "yearly")).toEqual({ monthly: 8_333, yearly: 100_000 });
  });

  it("stores subscriptions and rejects other users' categories", async () => {
    await createSubscription(ctx.db, {
      userId: ctx.userId,
      name: "Streaming",
      amountMinor: 149_900,
      currency: "NPR",
      interval: "monthly",
      nextPaymentDate: "2026-07-20",
      categoryId: await categoryId("Bills & Subscriptions"),
    });
    const rows = await listSubscriptions(ctx.db, ctx.userId, "2026-07-15");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.monthlyEquivalentMinor).toBe(149_900);
    expect(rows[0]?.yearlyEquivalentMinor).toBe(1_798_800);

    await expect(createSubscription(ctx.db, {
        userId: ctx.userId,
        name: "Injected",
        amountMinor: 100,
        currency: "NPR",
        interval: "monthly",
        nextPaymentDate: "2026-07-20",
        categoryId: await categoryId("Food & Dining", ctx.otherUserId),
      })).rejects.toThrow(/category not found/i);
  });
});

describe("debts", () => {
  it("splits actual payments into interest and principal", async () => {
    const debtId = await createDebt(ctx.db, {
      userId: ctx.userId,
      name: "Student loan",
      kind: "loan",
      principalMinor: 100_000,
      outstandingMinor: 100_000,
      interestRateBps: 1_200,
      startDate: "2026-01-01",
      termMonths: 12,
      minimumPaymentMinor: 10_000,
    });

    const split = await recordDebtPayment(ctx.db, {
      userId: ctx.userId,
      debtId,
      amountMinor: 10_000,
      paidOn: "2026-07-01",
    });
    expect(split).toEqual({ interestMinor: 1_000, principalMinor: 9_000 });

    const [debt] = await listDebts(ctx.db, ctx.userId);
    expect(debt?.outstandingMinor).toBe(91_000);
    expect(debt?.actualPayments).toHaveLength(1);

    await expect(recordDebtPayment(ctx.db, {
        userId: ctx.userId,
        debtId,
        amountMinor: 500,
        paidOn: "2026-07-02",
      })).rejects.toThrow(/only cover interest/i);
  });

  it("reports a payment-too-low projection instead of pretending to amortise", async () => {
    const result = amortize({
      outstandingMinor: 100_000,
      annualRateBps: 1_200,
      paymentMinor: 500,
      startDate: "2026-01-01",
    });
    expect(result.neverPaysOff).toBe(true);
    expect(result.schedule).toHaveLength(0);
  });
});

describe("reports and isolation", () => {
  it("keeps transfers out of income/expense and reconciles net worth", async () => {
    const today = todayIn("Asia/Kathmandu");
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });
    const bank = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Bank",
      typeCode: "bank",
      currency: "NPR",
    });

    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "income",
      occurredOn: today,
      description: "Salary",
      accountId: cash,
      categoryId: ctx.salaryCategoryId,
      amountMinor: 50_000,
    });
    const expense = await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: today,
      description: "Food",
      merchant: "Cafe",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 20_000,
    });
    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: today,
      description: "Market groceries",
      merchant: "Market",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 30_000,
    });
    await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "transfer",
      occurredOn: today,
      description: "Move to bank",
      fromAccountId: cash,
      toAccountId: bank,
      amountMinor: 10_000,
    });

    let dashboard = await getDashboard(ctx.db, ctx.userId, "Asia/Kathmandu");
    expect(dashboard.incomeMinor).toBe(50_000);
    expect(dashboard.expenseMinor).toBe(50_000);
    expect(dashboard.netMinor).toBe(0);
    expect(dashboard.transferMinor).toBe(10_000);
    expect(dashboard.netWorth.netMinor).toBe(100_000);

    const analytics = await getAnalytics(ctx.db, ctx.userId, "Asia/Kathmandu");
    expect(analytics.topMerchants.map((row) => row.merchant)).toEqual(["Market", "Cafe"]);
    expect(analytics.topMerchants.map((row) => row.totalMinor)).toEqual([30_000, 20_000]);

    await voidTransaction(ctx.db, { userId: ctx.userId, transactionId: expense.transactionId });
    dashboard = await getDashboard(ctx.db, ctx.userId, "Asia/Kathmandu");
    expect(dashboard.expenseMinor).toBe(30_000);
    expect(dashboard.netWorth.netMinor).toBe(120_000);
    expect(await findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("never exposes another user's transaction or accounts", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Private cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 10_000,
    });
    const txn = await createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-01",
      description: "Private expense",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 1_000,
    });

    expect(await getTransaction(ctx.db, ctx.otherUserId, txn.transactionId)).toBeNull();
    expect((await listAccounts(ctx.db, ctx.otherUserId)).map((row) => row.id)).not.toContain(cash);
    await expect(voidTransaction(ctx.db, {
        userId: ctx.otherUserId,
        transactionId: txn.transactionId,
      })).rejects.toThrow(/not found/i);

    const [row] = await ctx.db
      .select()
      .from(transactions)
      .where(eq(transactions.id, txn.transactionId)).limit(1);
    expect(row?.userId).toBe(ctx.userId);
  });
});

describe("CSV import and export", () => {
  it("previews, imports and detects duplicates atomically", async () => {
    const cash = await createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });
    const csv = [
      "date,description,amount,type,category",
      "2026-07-01,Groceries,1500.50,expense,Food & Dining",
      "2026-07-02,Salary,85000,income,Salary",
    ].join("\n");

    const preview = await previewImport(ctx.db, {
      userId: ctx.userId,
      accountId: cash,
      csvText: csv,
    });
    expect(preview.validCount).toBe(2);
    expect(preview.invalidCount).toBe(0);
    expect(preview.duplicateCount).toBe(0);

    const commit = await commitImport(ctx.db, {
      userId: ctx.userId,
      accountId: cash,
      filename: "test.csv",
      csvText: csv,
    });
    expect(commit.imported).toBe(2);
    expect(commit.skipped).toBe(0);
    expect(await balanceOf(cash)).toBe(100_000 - 150_050 + 8_500_000);

    const second = await previewImport(ctx.db, {
      userId: ctx.userId,
      accountId: cash,
      csvText: csv,
    });
    expect(second.duplicateCount).toBe(2);
    expect(second.validCount).toBe(0);

    const exported = await exportTransactionsCsv(ctx.db, ctx.userId);
    expect(exported.count).toBe(2);
    expect(exported.csv).toContain("Groceries");
    expect(exported.csv.split("\r\n")).toHaveLength(3);
  });

  it("neutralises spreadsheet formula injection", async () => {
    expect(csvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("safe")).toBe("safe");
    expect(csvCell('comma, quote"')).toBe('"comma, quote"""');
    expect(toCsv([["a", "b,c"]])).toBe("a,\"b,c\"");
  });
});
