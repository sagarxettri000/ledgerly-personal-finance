import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { queryOne } from "@/server/db/client";
import { budgetAllocations, budgets, categories } from "@/server/db/schema";
import { MoneyError } from "@/lib/money";
import { addMonthsClamped, addYears, addDays, isIsoDate, periodBounds } from "@/lib/dates";
import { getBaseCurrency } from "./accounts";
import { categorySpend } from "./transactions";

export type BudgetPeriod = "weekly" | "monthly" | "yearly" | "custom";

export interface BudgetAllocationProgress {
  id: string;
  categoryId: string;
  categoryName: string;
  color: string;
  allocatedMinor: number;
  rolloverMinor: number;
  effectiveAllocatedMinor: number;
  spentMinor: number;
  remainingMinor: number;
  percentUsed: number;
}

export interface BudgetProgress {
  id: string;
  name: string;
  period: BudgetPeriod;
  startDate: string;
  endDate: string;
  currency: string;
  rollover: boolean;
  totalLimitMinor: number;
  allocatedMinor: number;
  spentMinor: number;
  remainingMinor: number;
  percentUsed: number;
  status: "on_track" | "warning" | "over";
  daysLeft: number;
  allocations: BudgetAllocationProgress[];
}

function previousPeriod(budget: {
  period: string;
  startDate: string;
  endDate: string;
}): { start: string; end: string } | null {
  if (budget.period === "custom") return null;
  if (budget.period === "monthly") {
    const prevStart = addMonthsClamped(budget.startDate, -1);
    return { start: prevStart, end: addDays(budget.startDate, -1) };
  }
  if (budget.period === "weekly") {
    return { start: addDays(budget.startDate, -7), end: addDays(budget.startDate, -1) };
  }
  if (budget.period === "yearly") {
    return { start: addYears(budget.startDate, -1), end: addDays(budget.startDate, -1) };
  }
  return null;
}

export interface CreateBudgetInput {
  userId: string;
  name: string;
  period: BudgetPeriod;
  anchorDate: string;
  endDate?: string | null;
  rollover?: boolean;
  allocations: Array<{ categoryId: string; allocatedMinor: number }>;
}

export async function createBudget(
  db: AppDatabase,
  input: CreateBudgetInput,
): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new MoneyError("Give your budget a name");
  if (!isIsoDate(input.anchorDate)) throw new MoneyError("Choose a valid start date");
  if (input.allocations.length === 0) throw new MoneyError("Add at least one category");
  if (
    input.allocations.some(
      (row) => !Number.isSafeInteger(row.allocatedMinor) || row.allocatedMinor <= 0,
    )
  ) {
    throw new MoneyError("Every category needs an amount above zero");
  }
  const total = input.allocations.reduce((sum, row) => sum + row.allocatedMinor, 0);
  if (!Number.isSafeInteger(total)) throw new MoneyError("Budget total is too large");

  const base = await getBaseCurrency(db, input.userId);
  let startDate: string;
  let endDate: string;
  if (input.period === "custom") {
    if (!input.endDate || !isIsoDate(input.endDate)) throw new MoneyError("Choose an end date");
    startDate = input.anchorDate;
    endDate = input.endDate;
    if (endDate < startDate) throw new MoneyError("End date must be after the start date");
  } else {
    const bounds = periodBounds(input.period, input.anchorDate);
    startDate = bounds.start;
    endDate = bounds.end;
  }

  const categoryIds = [...new Set(input.allocations.map((row) => row.categoryId))];
  for (const categoryId of categoryIds) {
    const [category] = await db
      .select({ id: categories.id, kind: categories.kind })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, input.userId)))
      .limit(1);
    if (!category) throw new MoneyError("One of the selected categories was not found");
    if (category.kind !== "expense") throw new MoneyError("Budgets track expense categories");
  }

  return db.transaction(async (tx) => {
    const dbx = tx as unknown as AppDatabase;
    const budgetId = randomUUID();
    const now = Date.now();
    await dbx.insert(budgets).values({
      id: budgetId,
      userId: input.userId,
      name,
      period: input.period,
      startDate,
      endDate,
      currency: base,
      rollover: Boolean(input.rollover),
      totalLimitMinor: total,
      createdAt: now,
      updatedAt: now,
    });

    for (const allocation of input.allocations) {
      await dbx.insert(budgetAllocations).values({
        id: randomUUID(),
        budgetId,
        categoryId: allocation.categoryId,
        allocatedMinor: allocation.allocatedMinor,
        rolloverMinor: 0,
      });
    }
    return budgetId;
  });
}

export async function listBudgets(
  db: AppDatabase,
  userId: string,
  today: string,
): Promise<BudgetProgress[]> {
  const rows = await db
    .select()
    .from(budgets)
    .where(and(eq(budgets.userId, userId), isNull(budgets.archivedAt)))
    .orderBy(asc(budgets.startDate));

  const results: BudgetProgress[] = [];
  for (const budget of rows) {
    const allocations = await db
      .select({
        id: budgetAllocations.id,
        categoryId: budgetAllocations.categoryId,
        categoryName: categories.name,
        color: categories.color,
        allocatedMinor: budgetAllocations.allocatedMinor,
      })
      .from(budgetAllocations)
      .innerJoin(categories, eq(categories.id, budgetAllocations.categoryId))
      .where(eq(budgetAllocations.budgetId, budget.id));

    const spend = await categorySpend(db, userId, budget.startDate, budget.endDate);
    const spendByCategory = new Map(spend.map((row) => [row.categoryId, row.totalMinor]));

    let previousSpendByCategory = new Map<string, number>();
    const prev = budget.rollover ? previousPeriod(budget) : null;
    if (prev) {
      const prevSpend = await categorySpend(db, userId, prev.start, prev.end);
      previousSpendByCategory = new Map(prevSpend.map((row) => [row.categoryId, row.totalMinor]));
    }

    const detailed = allocations.map((allocation) => {
      const spent = spendByCategory.get(allocation.categoryId) ?? 0;
      let rolloverMinor = 0;
      if (budget.rollover && prev) {
        const prevSpent = previousSpendByCategory.get(allocation.categoryId) ?? 0;
        rolloverMinor = Math.max(0, allocation.allocatedMinor - prevSpent);
      }
      const effective = allocation.allocatedMinor + rolloverMinor;
      return {
        id: allocation.id,
        categoryId: allocation.categoryId,
        categoryName: allocation.categoryName,
        color: allocation.color,
        allocatedMinor: allocation.allocatedMinor,
        rolloverMinor,
        effectiveAllocatedMinor: effective,
        spentMinor: spent,
        remainingMinor: effective - spent,
        percentUsed: effective > 0 ? (spent / effective) * 100 : 0,
      };
    });

    const allocatedMinor = detailed.reduce((sum, row) => sum + row.effectiveAllocatedMinor, 0);
    const spentMinor = detailed.reduce((sum, row) => sum + row.spentMinor, 0);
    const remainingMinor = allocatedMinor - spentMinor;
    const percentUsed = allocatedMinor > 0 ? (spentMinor / allocatedMinor) * 100 : 0;

    results.push({
      id: budget.id,
      name: budget.name,
      period: budget.period as BudgetPeriod,
      startDate: budget.startDate,
      endDate: budget.endDate,
      currency: budget.currency,
      rollover: budget.rollover,
      totalLimitMinor: budget.totalLimitMinor ?? allocatedMinor,
      allocatedMinor,
      spentMinor,
      remainingMinor,
      percentUsed,
      status: percentUsed >= 100 ? "over" : percentUsed >= 80 ? "warning" : "on_track",
      daysLeft: Math.max(
        0,
        Math.round(
          (Date.parse(`${budget.endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
            86_400_000,
        ),
      ),
      allocations: detailed,
    });
  }
  return results;
}

export async function archiveBudget(
  db: AppDatabase,
  input: { userId: string; budgetId: string },
): Promise<void> {
  const [owned] = await db
    .select({ id: budgets.id })
    .from(budgets)
    .where(and(eq(budgets.id, input.budgetId), eq(budgets.userId, input.userId)))
    .limit(1);
  if (!owned) throw new MoneyError("Budget not found");
  await db
    .update(budgets)
    .set({ archivedAt: Date.now(), updatedAt: Date.now() })
    .where(eq(budgets.id, input.budgetId));
}

export async function budgetTotals(
  db: AppDatabase,
  userId: string,
  today: string,
): Promise<{ allocatedMinor: number; spentMinor: number; percentUsed: number; count: number }> {
  const active = (await listBudgets(db, userId, today)).filter(
    (budget) => today >= budget.startDate && today <= budget.endDate,
  );
  const allocatedMinor = active.reduce((sum, budget) => sum + budget.allocatedMinor, 0);
  const spentMinor = active.reduce((sum, budget) => sum + budget.spentMinor, 0);
  return {
    allocatedMinor,
    spentMinor,
    percentUsed: allocatedMinor > 0 ? (spentMinor / allocatedMinor) * 100 : 0,
    count: active.length,
  };
}

export async function budgetCategoryOptions(db: AppDatabase, userId: string) {
  return db
    .select({ id: categories.id, name: categories.name, color: categories.color })
    .from(categories)
    .where(
      and(
        eq(categories.userId, userId),
        eq(categories.kind, "expense"),
        isNull(categories.archivedAt),
      ),
    )
    .orderBy(asc(categories.name));
}

export async function deletedBudgetCount(
  db: AppDatabase,
  userId: string,
): Promise<number> {
  const row = await queryOne<{ n: number }>(
    db,
    sql`select count(*)::int as n from budgets where user_id = ${userId} and archived_at is not null`,
  );
  return Number(row?.n ?? 0);
}
