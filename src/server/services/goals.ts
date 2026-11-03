import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { queryOne } from "@/server/db/client";
import { accounts, goalContributions, savingsGoals } from "@/server/db/schema";
import { MoneyError } from "@/lib/money";
import { isIsoDate, daysBetween } from "@/lib/dates";
import { getBaseCurrency } from "./accounts";

export interface GoalProgress {
  id: string;
  name: string;
  note: string | null;
  targetMinor: number;
  currency: string;
  targetDate: string | null;
  linkedAccountId: string | null;
  linkedAccountName: string | null;
  linkedAccountBalanceMinor: number | null;
  status: "active" | "achieved" | "archived";
  color: string;
  savedMinor: number;
  remainingMinor: number;
  percentComplete: number;
  daysLeft: number | null;
  requiredPerMonthMinor: number | null;
  contributions: Array<{
    id: string;
    amountMinor: number;
    direction: "contribute" | "withdraw";
    occurredOn: string;
    note: string | null;
  }>;
}

export async function createGoal(
  db: AppDatabase,
  input: {
    userId: string;
    name: string;
    targetMinor: number;
    targetDate?: string | null;
    linkedAccountId?: string | null;
    note?: string | null;
    color?: string;
  },
): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new MoneyError("Name your savings goal");
  if (!Number.isSafeInteger(input.targetMinor) || input.targetMinor <= 0) {
    throw new MoneyError("Set a target above zero");
  }
  if (input.targetDate && !isIsoDate(input.targetDate)) {
    throw new MoneyError("Choose a valid target date");
  }
  if (input.linkedAccountId) {
    const [account] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, input.linkedAccountId), eq(accounts.userId, input.userId)))
      .limit(1);
    if (!account) throw new MoneyError("Linked account not found");
  }

  const id = randomUUID();
  const now = Date.now();
  await db.insert(savingsGoals).values({
    id,
    userId: input.userId,
    name,
    note: input.note?.trim() || null,
    targetMinor: input.targetMinor,
    currency: await getBaseCurrency(db, input.userId),
    targetDate: input.targetDate ?? null,
    linkedAccountId: input.linkedAccountId ?? null,
    status: "active",
    color: input.color || "#399ED8",
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function listGoals(
  db: AppDatabase,
  userId: string,
  today: string,
): Promise<GoalProgress[]> {
  const rows = await db
    .select({
      id: savingsGoals.id,
      name: savingsGoals.name,
      note: savingsGoals.note,
      targetMinor: savingsGoals.targetMinor,
      currency: savingsGoals.currency,
      targetDate: savingsGoals.targetDate,
      linkedAccountId: savingsGoals.linkedAccountId,
      status: savingsGoals.status,
      color: savingsGoals.color,
      accountName: accounts.name,
    })
    .from(savingsGoals)
    .leftJoin(accounts, eq(accounts.id, savingsGoals.linkedAccountId))
    .where(eq(savingsGoals.userId, userId))
    .orderBy(asc(savingsGoals.createdAt));

  const contributions = await db
    .select()
    .from(goalContributions)
    .where(eq(goalContributions.userId, userId));

  return rows.map((goal) => {
    const goalRows = contributions
      .filter((row) => row.goalId === goal.id)
      .sort((a, b) => (a.occurredOn < b.occurredOn ? 1 : -1));
    const savedMinor = goalRows.reduce(
      (sum, row) => sum + (row.direction === "contribute" ? row.amountMinor : -row.amountMinor),
      0,
    );
    const remainingMinor = Math.max(0, goal.targetMinor - savedMinor);
    const daysLeft = goal.targetDate ? daysBetween(today, goal.targetDate) : null;
    const monthsLeft = daysLeft !== null ? Math.max(1, Math.ceil(daysLeft / 30)) : null;

    return {
      id: goal.id,
      name: goal.name,
      note: goal.note,
      targetMinor: goal.targetMinor,
      currency: goal.currency,
      targetDate: goal.targetDate,
      linkedAccountId: goal.linkedAccountId,
      linkedAccountName: goal.accountName,
      linkedAccountBalanceMinor: null,
      status: goal.status as GoalProgress["status"],
      color: goal.color,
      savedMinor,
      remainingMinor,
      percentComplete: Math.min(100, (savedMinor / goal.targetMinor) * 100),
      daysLeft,
      requiredPerMonthMinor: monthsLeft ? Math.ceil(remainingMinor / monthsLeft) : null,
      contributions: goalRows.slice(0, 25).map((row) => ({
        id: row.id,
        amountMinor: row.amountMinor,
        direction: row.direction as "contribute" | "withdraw",
        occurredOn: row.occurredOn,
        note: row.note,
      })),
    };
  });
}

export async function recordGoalContribution(
  db: AppDatabase,
  input: {
    userId: string;
    goalId: string;
    amountMinor: number;
    direction: "contribute" | "withdraw";
    occurredOn: string;
    note?: string | null;
    accountId?: string | null;
  },
): Promise<void> {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new MoneyError("Enter an amount above zero");
  }
  if (!isIsoDate(input.occurredOn)) throw new MoneyError("Choose a valid date");

  const [goal] = await db
    .select()
    .from(savingsGoals)
    .where(and(eq(savingsGoals.id, input.goalId), eq(savingsGoals.userId, input.userId)))
    .limit(1);
  if (!goal) throw new MoneyError("Savings goal not found");
  if (goal.status === "archived") throw new MoneyError("This goal is archived");

  if (input.direction === "withdraw") {
    const saved = await queryOne<{ total: number }>(
      db,
      sql`select coalesce(sum(case when direction='contribute' then amount_minor else -amount_minor end),0)::int as total
          from goal_contributions where goal_id = ${input.goalId}`,
    );
    if (input.amountMinor > Number(saved?.total ?? 0)) {
      throw new MoneyError("You can't withdraw more than this goal has saved");
    }
  }

  await db.transaction(async (tx) => {
    const dbx = tx as unknown as AppDatabase;
    await dbx.insert(goalContributions).values({
      id: randomUUID(),
      goalId: input.goalId,
      userId: input.userId,
      amountMinor: input.amountMinor,
      direction: input.direction,
      occurredOn: input.occurredOn,
      accountId: input.accountId ?? null,
      note: input.note?.trim() || null,
      createdAt: Date.now(),
    });

    const saved = await queryOne<{ total: number }>(
      dbx,
      sql`select coalesce(sum(case when direction='contribute' then amount_minor else -amount_minor end),0)::int as total
          from goal_contributions where goal_id = ${input.goalId}`,
    );
    const achieved = Number(saved?.total ?? 0) >= goal.targetMinor;
    await dbx
      .update(savingsGoals)
      .set({
        status: achieved ? "achieved" : "active",
        achievedAt: achieved ? goal.achievedAt ?? Date.now() : null,
        updatedAt: Date.now(),
      })
      .where(eq(savingsGoals.id, input.goalId));
  });
}

export async function archiveGoal(
  db: AppDatabase,
  input: { userId: string; goalId: string },
): Promise<void> {
  const [owned] = await db
    .select({ id: savingsGoals.id })
    .from(savingsGoals)
    .where(and(eq(savingsGoals.id, input.goalId), eq(savingsGoals.userId, input.userId)))
    .limit(1);
  if (!owned) throw new MoneyError("Savings goal not found");
  await db
    .update(savingsGoals)
    .set({ status: "archived", updatedAt: Date.now() })
    .where(eq(savingsGoals.id, input.goalId));
}

export async function goalSummary(
  db: AppDatabase,
  userId: string,
  today: string,
): Promise<{ savedMinor: number; targetMinor: number; percent: number; activeCount: number }> {
  const goals = (await listGoals(db, userId, today)).filter(
    (goal) => goal.status !== "archived",
  );
  const saved = goals.reduce((sum, goal) => sum + goal.savedMinor, 0);
  const target = goals.reduce((sum, goal) => sum + goal.targetMinor, 0);
  return {
    savedMinor: saved,
    targetMinor: target,
    percent: target > 0 ? (saved / target) * 100 : 0,
    activeCount: goals.filter((goal) => goal.status === "active").length,
  };
}
