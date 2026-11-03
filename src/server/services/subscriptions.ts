import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { accounts, categories, subscriptions } from "@/server/db/schema";
import { MoneyError, isCurrencyCode } from "@/lib/money";
import { addDays, addMonthsClamped, addYears, isIsoDate } from "@/lib/dates";

export type BillingInterval = "weekly" | "monthly" | "quarterly" | "yearly";

export interface SubscriptionRow {
  id: string;
  name: string;
  provider: string | null;
  amountMinor: number;
  currency: string;
  interval: BillingInterval;
  nextPaymentDate: string;
  categoryId: string | null;
  categoryName: string | null;
  status: "active" | "paused" | "cancelled";
  startedOn: string | null;
  cancelledOn: string | null;
  notes: string | null;
  monthlyEquivalentMinor: number;
  yearlyEquivalentMinor: number;
  daysUntilPayment: number;
}

/**
 * Equivalent costs use integer minor units. Rates convert the annual cost, so
 * a weekly plan is annualised (×52) then divided by 12 and rounded half-up.
 * The convention is documented in docs/FINANCIAL_RULES.md.
 */
export function equivalents(amountMinor: number, interval: BillingInterval): {
  monthly: number;
  yearly: number;
} {
  // Integer division with half-up rounding; no floating point on money.
  const amount = BigInt(amountMinor);
  const divideHalfUp = (numerator: bigint, denominator: bigint): number =>
    Number((numerator + denominator / 2n) / denominator);
  switch (interval) {
    case "weekly":
      return { monthly: divideHalfUp(amount * 52n, 12n), yearly: Number(amount * 52n) };
    case "quarterly":
      return { monthly: divideHalfUp(amount, 3n), yearly: Number(amount * 4n) };
    case "yearly":
      return { monthly: divideHalfUp(amount, 12n), yearly: amountMinor };
    case "monthly":
    default:
      return { monthly: amountMinor, yearly: Number(amount * 12n) };
  }
}

export function advanceInterval(date: string, interval: BillingInterval): string {
  switch (interval) {
    case "weekly":
      return addDays(date, 7);
    case "quarterly":
      return addMonthsClamped(date, 3);
    case "yearly":
      return addYears(date, 1);
    default:
      return addMonthsClamped(date, 1);
  }
}

export async function createSubscription(
  db: AppDatabase,
  input: {
    userId: string;
    name: string;
    provider?: string | null;
    amountMinor: number;
    currency: string;
    interval: BillingInterval;
    nextPaymentDate: string;
    categoryId?: string | null;
    accountId?: string | null;
    startedOn?: string | null;
    notes?: string | null;
  },
): Promise<string> {
  if (!input.name.trim()) throw new MoneyError("Name the subscription");
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new MoneyError("Enter an amount above zero");
  }
  if (!isIsoDate(input.nextPaymentDate)) throw new MoneyError("Choose a valid next payment date");
  if (!["weekly", "monthly", "quarterly", "yearly"].includes(input.interval)) {
    throw new MoneyError("Choose a valid billing interval");
  }
  if (!isCurrencyCode(input.currency)) throw new MoneyError("Unsupported currency");
  if (input.categoryId) {
    const [category] = await db
      .select({ id: categories.id, kind: categories.kind })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.userId, input.userId)))
      .limit(1);
    if (!category) throw new MoneyError("Category not found");
    if (category.kind !== "expense") {
      throw new MoneyError("Subscriptions must use an expense category");
    }
  }
  if (input.accountId) {
    const [account] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, input.userId)))
      .limit(1);
    if (!account) throw new MoneyError("Account not found");
  }

  const id = randomUUID();
  const now = Date.now();
  await db.insert(subscriptions).values({
    id,
    userId: input.userId,
    name: input.name.trim(),
    provider: input.provider?.trim() || null,
    amountMinor: input.amountMinor,
    currency: input.currency,
    interval: input.interval,
    nextPaymentDate: input.nextPaymentDate,
    categoryId: input.categoryId ?? null,
    accountId: input.accountId ?? null,
    status: "active",
    startedOn: input.startedOn ?? null,
    notes: input.notes?.trim() || null,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function listSubscriptions(
  db: AppDatabase,
  userId: string,
  today: string,
): Promise<SubscriptionRow[]> {
  const rows = await db
    .select({
      id: subscriptions.id,
      name: subscriptions.name,
      provider: subscriptions.provider,
      amountMinor: subscriptions.amountMinor,
      currency: subscriptions.currency,
      interval: subscriptions.interval,
      nextPaymentDate: subscriptions.nextPaymentDate,
      categoryId: subscriptions.categoryId,
      categoryName: categories.name,
      status: subscriptions.status,
      startedOn: subscriptions.startedOn,
      cancelledOn: subscriptions.cancelledOn,
      notes: subscriptions.notes,
    })
    .from(subscriptions)
    .leftJoin(categories, eq(categories.id, subscriptions.categoryId))
    .where(eq(subscriptions.userId, userId))
    .orderBy(asc(subscriptions.name));

  return rows.map((row) => {
    const eqCost = equivalents(row.amountMinor, row.interval as BillingInterval);
    return {
      ...row,
      interval: row.interval as BillingInterval,
      status: row.status as SubscriptionRow["status"],
      monthlyEquivalentMinor: eqCost.monthly,
      yearlyEquivalentMinor: eqCost.yearly,
      daysUntilPayment: Math.round(
        (Date.parse(`${row.nextPaymentDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
          86_400_000,
      ),
    };
  });
}

export async function setSubscriptionStatus(
  db: AppDatabase,
  input: {
    userId: string;
    subscriptionId: string;
    status: "active" | "paused" | "cancelled";
    cancelledOn?: string | null;
  },
): Promise<void> {
  const [owned] = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(
      and(eq(subscriptions.id, input.subscriptionId), eq(subscriptions.userId, input.userId)),
    )
    .limit(1);
  if (!owned) throw new MoneyError("Subscription not found");
  await db
    .update(subscriptions)
    .set({
      status: input.status,
      cancelledOn:
        input.status === "cancelled"
          ? input.cancelledOn ?? new Date().toISOString().slice(0, 10)
          : null,
      updatedAt: Date.now(),
    })
    .where(eq(subscriptions.id, input.subscriptionId));
}

export function subscriptionSummary(rows: SubscriptionRow[]): {
  activeCount: number;
  monthlyTotalMinor: number;
  yearlyTotalMinor: number;
  currency: string;
} {
  const active = rows.filter((row) => row.status === "active");
  const currency = active[0]?.currency ?? "NPR";
  const sameCurrency = active.filter((row) => row.currency === currency);
  return {
    activeCount: active.length,
    monthlyTotalMinor: sameCurrency.reduce((sum, row) => sum + row.monthlyEquivalentMinor, 0),
    yearlyTotalMinor: sameCurrency.reduce((sum, row) => sum + row.yearlyEquivalentMinor, 0),
    currency,
  };
}
