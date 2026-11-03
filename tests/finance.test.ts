import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createTestContext, type TestContext } from "./helpers";
import { categories, transactions } from "@/server/db/schema";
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
import { getDashboard, getNetWorth } from "@/server/services/reports";
import { findLedgerProblems } from "@/server/services/ledger";
import { commitImport, csvCell, exportTransactionsCsv, previewImport, toCsv } from "@/server/services/csv";
import { upsertRate } from "@/server/services/fx";
import { todayIn } from "@/lib/dates";

let ctx: TestContext;

beforeEach(() => {
  ctx = createTestContext();
});

afterEach(() => {
  ctx.close();
});

function categoryId(name: string, userId = ctx.userId): string {
  const row = ctx.db
    .select()
    .from(categories)
    .where(and(eq(categories.userId, userId), eq(categories.name, name)))
    .get();
  if (!row) throw new Error(`Missing category ${name}`);
  return row.id;
}

function balanceOf(accountId: string, userId = ctx.userId): number {
  const account = listAccounts(ctx.db, userId).find((row) => row.id === accountId);
  if (!account) throw new Error("Account not found");
  return account.balanceMinor;
}

describe("multi-currency opening balances", () => {
  it("posts a foreign-currency opening balance without inventing a rate", () => {
    const usd = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "USD wallet",
      typeCode: "wallet",
      currency: "USD",
      openingBalanceMinor: 100_000,
    });

    expect(balanceOf(usd)).toBe(100_000);
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("translates foreign balances only when reporting net worth", () => {
    const usd = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "USD savings",
      typeCode: "savings",
      currency: "USD",
      openingBalanceMinor: 100_000,
    });
    upsertRate(ctx.db, {
      userId: ctx.userId,
      base: "USD",
      quote: "NPR",
      rateMicro: 139_500_000,
      asOf: "2026-01-01",
    });

    const netWorth = getNetWorth(ctx.db, ctx.userId, "2026-07-01");
    expect(balanceOf(usd)).toBe(100_000);
    expect(netWorth.assetsMinor).toBe(13_950_000);
    expect(netWorth.missingRates).toEqual([]);
  });
});

describe("budgets", () => {
  it("derives spend from the ledger and lets refunds reduce it", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 1_000_000,
    });
    const budgetId = createBudget(ctx.db, {
      userId: ctx.userId,
      name: "July household",
      period: "monthly",
      anchorDate: "2026-07-15",
      allocations: [{ categoryId: ctx.foodCategoryId, allocatedMinor: 100_000 }],
    });

    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-10",
      description: "Groceries",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 25_000,
    });
    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "refund",
      occurredOn: "2026-07-11",
      description: "Returned item",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 5_000,
    });

    const budget = listBudgets(ctx.db, ctx.userId, "2026-07-20").find(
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

  it("refuses to budget an income category", () => {
    expect(() =>
      createBudget(ctx.db, {
        userId: ctx.userId,
        name: "Bad budget",
        period: "monthly",
        anchorDate: "2026-07-15",
        allocations: [{ categoryId: ctx.salaryCategoryId, allocatedMinor: 10_000 }],
      }),
    ).toThrow(/expense/i);
  });
});

describe("savings goals", () => {
  it("tracks contributions and withdrawals as a plan, not a bank balance", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });
    const goalId = createGoal(ctx.db, {
      userId: ctx.userId,
      name: "Emergency fund",
      targetMinor: 250_000,
      targetDate: "2026-12-31",
    });

    recordGoalContribution(ctx.db, {
      userId: ctx.userId,
      goalId,
      amountMinor: 60_000,
      direction: "contribute",
      occurredOn: "2026-07-01",
    });
    recordGoalContribution(ctx.db, {
      userId: ctx.userId,
      goalId,
      amountMinor: 10_000,
      direction: "withdraw",
      occurredOn: "2026-07-02",
    });

    let goal = listGoals(ctx.db, ctx.userId, "2026-07-15").find((row) => row.id === goalId);
    expect(goal?.savedMinor).toBe(50_000);
    expect(goal?.remainingMinor).toBe(200_000);
    expect(goal?.status).toBe("active");
    expect(balanceOf(cash)).toBe(100_000);

    expect(() =>
      recordGoalContribution(ctx.db, {
        userId: ctx.userId,
        goalId,
        amountMinor: 60_000,
        direction: "withdraw",
        occurredOn: "2026-07-03",
      }),
    ).toThrow(/more than/i);

    recordGoalContribution(ctx.db, {
      userId: ctx.userId,
      goalId,
      amountMinor: 200_000,
      direction: "contribute",
      occurredOn: "2026-07-04",
    });
    goal = listGoals(ctx.db, ctx.userId, "2026-07-15").find((row) => row.id === goalId);
    expect(goal?.status).toBe("achieved");
    expect(goal?.percentComplete).toBe(100);
  });
});

describe("bills", () => {
  it("posts a real expense and schedules the next recurring occurrence", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 500_000,
    });
    const billId = createBill(ctx.db, {
      userId: ctx.userId,
      name: "Internet",
      amountMinor: 100_000,
      currency: "NPR",
      dueDate: "2026-07-10",
      recurrence: "monthly",
      accountId: cash,
      categoryId: categoryId("Bills & Subscriptions"),
    });

    const result = payBill(ctx.db, {
      userId: ctx.userId,
      billId,
      accountId: cash,
      occurredOn: "2026-07-10",
    });
    expect(result.nextBillId).toBeTruthy();
    expect(balanceOf(cash)).toBe(400_000);

    const bills = listBills(ctx.db, ctx.userId, "2026-07-15");
    expect(bills.find((bill) => bill.id === billId)?.effectiveStatus).toBe("paid");
    const next = bills.find((bill) => bill.id === result.nextBillId);
    expect(next?.dueDate).toBe("2026-08-10");
    expect(next?.status).toBe("upcoming");

    expect(() =>
      payBill(ctx.db, {
        userId: ctx.userId,
        billId,
        accountId: cash,
        occurredOn: "2026-07-11",
      }),
    ).toThrow(/already paid/i);
  });

  it("rejects cross-user references and income categories", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
    });
    const billId = createBill(ctx.db, {
      userId: ctx.userId,
      name: "Rent",
      amountMinor: 50_000,
      currency: "NPR",
      dueDate: "2026-07-10",
      recurrence: "none",
      accountId: cash,
      categoryId: categoryId("Housing & Utilities"),
    });
    const otherAccount = createAccount(ctx.db, {
      userId: ctx.otherUserId,
      name: "Other cash",
      typeCode: "cash",
      currency: "NPR",
    });
    const otherCategory = categoryId("Food & Dining", ctx.otherUserId);

    expect(() =>
      updateBill(ctx.db, {
        userId: ctx.userId,
        billId,
        name: "Hijacked",
        amountMinor: 50_000,
        dueDate: "2026-07-10",
        recurrence: "none",
        accountId: otherAccount,
      }),
    ).toThrow(/account not found/i);

    expect(() =>
      updateBill(ctx.db, {
        userId: ctx.userId,
        billId,
        name: "Hijacked",
        amountMinor: 50_000,
        dueDate: "2026-07-10",
        recurrence: "none",
        categoryId: otherCategory,
      }),
    ).toThrow(/category not found/i);

    expect(() =>
      createBill(ctx.db, {
        userId: ctx.userId,
        name: "Salary bill",
        amountMinor: 50_000,
        currency: "NPR",
        dueDate: "2026-07-10",
        recurrence: "none",
        categoryId: ctx.salaryCategoryId,
      }),
    ).toThrow(/expense category/i);
  });
});

describe("subscriptions", () => {
  it("calculates monthly and yearly equivalents exactly", () => {
    expect(equivalents(100_000, "monthly")).toEqual({ monthly: 100_000, yearly: 1_200_000 });
    expect(equivalents(100_000, "weekly")).toEqual({ monthly: 433_333, yearly: 5_200_000 });
    expect(equivalents(100_000, "quarterly")).toEqual({ monthly: 33_333, yearly: 400_000 });
    expect(equivalents(100_000, "yearly")).toEqual({ monthly: 8_333, yearly: 100_000 });
  });

  it("stores subscriptions and rejects other users' categories", () => {
    createSubscription(ctx.db, {
      userId: ctx.userId,
      name: "Streaming",
      amountMinor: 149_900,
      currency: "NPR",
      interval: "monthly",
      nextPaymentDate: "2026-07-20",
      categoryId: categoryId("Bills & Subscriptions"),
    });
    const rows = listSubscriptions(ctx.db, ctx.userId, "2026-07-15");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.monthlyEquivalentMinor).toBe(149_900);
    expect(rows[0]?.yearlyEquivalentMinor).toBe(1_798_800);

    expect(() =>
      createSubscription(ctx.db, {
        userId: ctx.userId,
        name: "Injected",
        amountMinor: 100,
        currency: "NPR",
        interval: "monthly",
        nextPaymentDate: "2026-07-20",
        categoryId: categoryId("Food & Dining", ctx.otherUserId),
      }),
    ).toThrow(/category not found/i);
  });
});

describe("debts", () => {
  it("splits actual payments into interest and principal", () => {
    const debtId = createDebt(ctx.db, {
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

    const split = recordDebtPayment(ctx.db, {
      userId: ctx.userId,
      debtId,
      amountMinor: 10_000,
      paidOn: "2026-07-01",
    });
    expect(split).toEqual({ interestMinor: 1_000, principalMinor: 9_000 });

    const debt = listDebts(ctx.db, ctx.userId)[0];
    expect(debt?.outstandingMinor).toBe(91_000);
    expect(debt?.actualPayments).toHaveLength(1);

    expect(() =>
      recordDebtPayment(ctx.db, {
        userId: ctx.userId,
        debtId,
        amountMinor: 500,
        paidOn: "2026-07-02",
      }),
    ).toThrow(/only cover interest/i);
  });

  it("reports a payment-too-low projection instead of pretending to amortise", () => {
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
  it("keeps transfers out of income/expense and reconciles net worth", () => {
    const today = todayIn("Asia/Kathmandu");
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 100_000,
    });
    const bank = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Bank",
      typeCode: "bank",
      currency: "NPR",
    });

    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "income",
      occurredOn: today,
      description: "Salary",
      accountId: cash,
      categoryId: ctx.salaryCategoryId,
      amountMinor: 50_000,
    });
    const expense = createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: today,
      description: "Food",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 20_000,
    });
    createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "transfer",
      occurredOn: today,
      description: "Move to bank",
      fromAccountId: cash,
      toAccountId: bank,
      amountMinor: 10_000,
    });

    let dashboard = getDashboard(ctx.db, ctx.userId, "Asia/Kathmandu");
    expect(dashboard.incomeMinor).toBe(50_000);
    expect(dashboard.expenseMinor).toBe(20_000);
    expect(dashboard.netMinor).toBe(30_000);
    expect(dashboard.transferMinor).toBe(10_000);
    expect(dashboard.netWorth.netMinor).toBe(130_000);

    voidTransaction(ctx.db, { userId: ctx.userId, transactionId: expense.transactionId });
    dashboard = getDashboard(ctx.db, ctx.userId, "Asia/Kathmandu");
    expect(dashboard.expenseMinor).toBe(0);
    expect(dashboard.netWorth.netMinor).toBe(150_000);
    expect(findLedgerProblems(ctx.db, ctx.userId)).toEqual([]);
  });

  it("never exposes another user's transaction or accounts", () => {
    const cash = createAccount(ctx.db, {
      userId: ctx.userId,
      name: "Private cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 10_000,
    });
    const txn = createTransaction(ctx.db, {
      userId: ctx.userId,
      type: "expense",
      occurredOn: "2026-07-01",
      description: "Private expense",
      accountId: cash,
      categoryId: ctx.foodCategoryId,
      amountMinor: 1_000,
    });

    expect(getTransaction(ctx.db, ctx.otherUserId, txn.transactionId)).toBeNull();
    expect(listAccounts(ctx.db, ctx.otherUserId).map((row) => row.id)).not.toContain(cash);
    expect(() =>
      voidTransaction(ctx.db, {
        userId: ctx.otherUserId,
        transactionId: txn.transactionId,
      }),
    ).toThrow(/not found/i);

    const row = ctx.db
      .select()
      .from(transactions)
      .where(eq(transactions.id, txn.transactionId))
      .get();
    expect(row?.userId).toBe(ctx.userId);
  });
});

describe("CSV import and export", () => {
  it("previews, imports and detects duplicates atomically", () => {
    const cash = createAccount(ctx.db, {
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

    const preview = previewImport(ctx.db, {
      userId: ctx.userId,
      accountId: cash,
      csvText: csv,
    });
    expect(preview.validCount).toBe(2);
    expect(preview.invalidCount).toBe(0);
    expect(preview.duplicateCount).toBe(0);

    const commit = commitImport(ctx.db, {
      userId: ctx.userId,
      accountId: cash,
      filename: "test.csv",
      csvText: csv,
    });
    expect(commit.imported).toBe(2);
    expect(commit.skipped).toBe(0);
    expect(balanceOf(cash)).toBe(100_000 - 150_050 + 8_500_000);

    const second = previewImport(ctx.db, {
      userId: ctx.userId,
      accountId: cash,
      csvText: csv,
    });
    expect(second.duplicateCount).toBe(2);
    expect(second.validCount).toBe(0);

    const exported = exportTransactionsCsv(ctx.db, ctx.userId);
    expect(exported.count).toBe(2);
    expect(exported.csv).toContain("Groceries");
    expect(exported.csv.split("\r\n")).toHaveLength(3);
  });

  it("neutralises spreadsheet formula injection", () => {
    expect(csvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("safe")).toBe("safe");
    expect(csvCell('comma, quote"')).toBe('"comma, quote"""');
    expect(toCsv([["a", "b,c"]])).toBe("a,\"b,c\"");
  });
});
