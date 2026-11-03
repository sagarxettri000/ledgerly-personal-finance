import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { accounts, bills, categories } from "@/server/db/schema";
import { MoneyError } from "@/lib/money";
import { addDays, addMonthsClamped, addYears, isIsoDate } from "@/lib/dates";
import { createTransaction } from "./transactions";

export type BillRecurrence = "none" | "weekly" | "monthly" | "quarterly" | "yearly";

export interface BillRow {
  id: string;
  name: string;
  payee: string | null;
  amountMinor: number;
  currency: string;
  dueDate: string;
  recurrence: BillRecurrence;
  accountId: string | null;
  accountName: string | null;
  accountCurrency: string | null;
  categoryId: string | null;
  categoryName: string | null;
  status: "upcoming" | "paid";
  effectiveStatus: "upcoming" | "overdue" | "paid";
  paidAt: number | null;
  paidTransactionId: string | null;
  reminderDaysBefore: number;
  notes: string | null;
  daysUntilDue: number;
}

function nextDueDate(from: string, recurrence: BillRecurrence): string {
  switch (recurrence) {
    case "weekly":
      return addDays(from, 7);
    case "monthly":
      return addMonthsClamped(from, 1);
    case "quarterly":
      return addMonthsClamped(from, 3);
    case "yearly":
      return addYears(from, 1);
    default:
      return from;
  }
}

export function createBill(
  db: AppDatabase,
  input: {
    userId: string;
    name: string;
    payee?: string | null;
    amountMinor: number;
    currency: string;
    dueDate: string;
    recurrence: BillRecurrence;
    accountId?: string | null;
    categoryId?: string | null;
    reminderDaysBefore?: number;
    notes?: string | null;
  },
): string {
  const name = input.name.trim();
  if (!name) throw new MoneyError("Name the bill");
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new MoneyError("Enter an amount above zero");
  }
  if (!isIsoDate(input.dueDate)) throw new MoneyError("Choose a valid due date");
  if (!["none", "weekly", "monthly", "quarterly", "yearly"].includes(input.recurrence)) {
    throw new MoneyError("Choose a valid recurrence");
  }

  if (input.accountId) {
    const account = db
      .select({ id: accounts.id, currency: accounts.currency })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, input.userId)))
      .get();
    if (!account) throw new MoneyError("Account not found");
  }
  if (input.categoryId) {
    const category = db
      .select({ id: categories.id, kind: categories.kind })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.userId, input.userId)))
      .get();
    if (!category) throw new MoneyError("Category not found");
    if (category.kind !== "expense") {
      throw new MoneyError("Bills must use an expense category");
    }
  }

  const id = randomUUID();
  const now = Date.now();
  db.insert(bills)
    .values({
      id,
      userId: input.userId,
      name,
      payee: input.payee?.trim() || null,
      amountMinor: input.amountMinor,
      currency: input.currency,
      dueDate: input.dueDate,
      recurrence: input.recurrence,
      accountId: input.accountId ?? null,
      categoryId: input.categoryId ?? null,
      status: "upcoming",
      reminderDaysBefore: input.reminderDaysBefore ?? 3,
      notes: input.notes?.trim() || null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

export function listBills(db: AppDatabase, userId: string, today: string): BillRow[] {
  const rows = db
    .select({
      id: bills.id,
      name: bills.name,
      payee: bills.payee,
      amountMinor: bills.amountMinor,
      currency: bills.currency,
      dueDate: bills.dueDate,
      recurrence: bills.recurrence,
      accountId: bills.accountId,
      accountName: accounts.name,
      accountCurrency: accounts.currency,
      categoryId: bills.categoryId,
      categoryName: categories.name,
      status: bills.status,
      paidAt: bills.paidAt,
      paidTransactionId: bills.paidTransactionId,
      reminderDaysBefore: bills.reminderDaysBefore,
      notes: bills.notes,
    })
    .from(bills)
    .leftJoin(accounts, eq(accounts.id, bills.accountId))
    .leftJoin(categories, eq(categories.id, bills.categoryId))
    .where(eq(bills.userId, userId))
    .orderBy(asc(bills.dueDate))
    .all();

  return rows.map((row) => {
    const daysUntilDue = Math.round(
      (Date.parse(`${row.dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
    );
    const effectiveStatus =
      row.status === "paid" ? "paid" : daysUntilDue < 0 ? "overdue" : "upcoming";
    return {
      ...row,
      recurrence: row.recurrence as BillRecurrence,
      status: row.status as "upcoming" | "paid",
      effectiveStatus,
      daysUntilDue,
    };
  });
}

export function billSummary(rows: BillRow[], today: string) {
  const upcoming = rows.filter((row) => row.effectiveStatus === "upcoming");
  const overdue = rows.filter((row) => row.effectiveStatus === "overdue");
  const paid = rows.filter((row) => row.effectiveStatus === "paid");
  const dueThisMonth = rows.filter(
    (row) => row.status === "upcoming" && row.dueDate.slice(0, 7) === today.slice(0, 7),
  );
  return {
    upcoming,
    overdue,
    paid,
    dueCount: dueThisMonth.length,
    nextDue: [...upcoming, ...overdue].sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1))[0] ?? null,
  };
}

export interface PayBillInput {
  userId: string;
  billId: string;
  accountId: string;
  occurredOn: string;
  amountMinor?: number;
}

/**
 * Paying a bill records a real expense in the ledger, then either closes the
 * bill (one-off) or creates the next occurrence (recurring).
 */
export function payBill(
  db: AppDatabase,
  input: PayBillInput,
): { transactionId: string; nextBillId: string | null } {
  const bill = db
    .select()
    .from(bills)
    .where(and(eq(bills.id, input.billId), eq(bills.userId, input.userId)))
    .get();
  if (!bill) throw new MoneyError("Bill not found");
  if (bill.status === "paid") throw new MoneyError("This bill is already paid");

  const account = db
    .select({ id: accounts.id, currency: accounts.currency })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, input.userId)))
    .get();
  if (!account) throw new MoneyError("Account not found");
  if (account.currency !== bill.currency) {
    throw new MoneyError(
      `This bill is in ${bill.currency}. Choose a ${bill.currency} account, or record a manual transaction instead.`,
    );
  }

  const amount = input.amountMinor ?? bill.amountMinor;
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new MoneyError("Enter an amount above zero");

  let categoryId = bill.categoryId;
  if (!categoryId) {
    const fallback = db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.userId, input.userId),
          eq(categories.kind, "expense"),
          sql`lower(${categories.name}) = 'bills & subscriptions'`,
        ),
      )
      .get();
    if (!fallback) throw new MoneyError("Choose a category for this bill first");
    categoryId = fallback.id;
  }

  return db.transaction((tx) => {
    const dbx = tx as AppDatabase;
    const result = createTransaction(dbx, {
      userId: input.userId,
      type: "expense",
      occurredOn: input.occurredOn,
      description: `Bill: ${bill.name}`,
      merchant: bill.payee,
      accountId: input.accountId,
      categoryId,
      amountMinor: amount,
      idempotencyKey: `bill-payment:${bill.id}`,
    });

    let nextBillId: string | null = null;

    if (bill.recurrence === "none") {
      dbx.update(bills)
        .set({
          status: "paid",
          paidAt: Date.now(),
          paidTransactionId: result.transactionId,
          updatedAt: Date.now(),
        })
        .where(eq(bills.id, bill.id))
        .run();
    } else {
      // Close this occurrence and schedule the next one, keeping history.
      dbx.update(bills)
        .set({
          status: "paid",
          paidAt: Date.now(),
          paidTransactionId: result.transactionId,
          updatedAt: Date.now(),
        })
        .where(eq(bills.id, bill.id))
        .run();

      nextBillId = randomUUID();
      dbx.insert(bills)
        .values({
          id: nextBillId,
          userId: input.userId,
          name: bill.name,
          payee: bill.payee,
          amountMinor: bill.amountMinor,
          currency: bill.currency,
          dueDate: nextDueDate(bill.dueDate, bill.recurrence as BillRecurrence),
          recurrence: bill.recurrence,
          accountId: bill.accountId,
          categoryId: bill.categoryId,
          status: "upcoming",
          reminderDaysBefore: bill.reminderDaysBefore,
          notes: bill.notes,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        })
        .run();
    }

    return { transactionId: result.transactionId, nextBillId };
  });
}

export function updateBill(
  db: AppDatabase,
  input: {
    userId: string;
    billId: string;
    name: string;
    payee?: string | null;
    amountMinor: number;
    dueDate: string;
    recurrence: BillRecurrence;
    accountId?: string | null;
    categoryId?: string | null;
  },
): void {
  const owned = db
    .select({ id: bills.id, status: bills.status })
    .from(bills)
    .where(and(eq(bills.id, input.billId), eq(bills.userId, input.userId)))
    .get();
  if (!owned) throw new MoneyError("Bill not found");
  if (owned.status === "paid") throw new MoneyError("Paid bills cannot be edited");

  const name = input.name.trim();
  if (!name) throw new MoneyError("Name the bill");
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new MoneyError("Enter an amount above zero");
  }
  if (!isIsoDate(input.dueDate)) throw new MoneyError("Choose a valid due date");
  if (!["none", "weekly", "monthly", "quarterly", "yearly"].includes(input.recurrence)) {
    throw new MoneyError("Choose a valid recurrence");
  }
  if (input.accountId) {
    const account = db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, input.userId)))
      .get();
    if (!account) throw new MoneyError("Account not found");
  }
  if (input.categoryId) {
    const category = db
      .select({ id: categories.id, kind: categories.kind })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.userId, input.userId)))
      .get();
    if (!category) throw new MoneyError("Category not found");
    if (category.kind !== "expense") {
      throw new MoneyError("Bills must use an expense category");
    }
  }

  db.update(bills)
    .set({
      name,
      payee: input.payee?.trim() || null,
      amountMinor: input.amountMinor,
      dueDate: input.dueDate,
      recurrence: input.recurrence,
      accountId: input.accountId ?? null,
      categoryId: input.categoryId ?? null,
      updatedAt: Date.now(),
    })
    .where(eq(bills.id, input.billId))
    .run();
}

export function deleteBill(db: AppDatabase, input: { userId: string; billId: string }): void {
  const owned = db
    .select({ id: bills.id, paidTransactionId: bills.paidTransactionId })
    .from(bills)
    .where(and(eq(bills.id, input.billId), eq(bills.userId, input.userId)))
    .get();
  if (!owned) throw new MoneyError("Bill not found");
  if (owned.paidTransactionId) {
    throw new MoneyError("Paid bills are part of your history and can't be deleted");
  }
  db.delete(bills).where(eq(bills.id, input.billId)).run();
}
