import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { queryOne } from "@/server/db/client";
import { notifications, userPreferences } from "@/server/db/schema";
import { daysBetween } from "@/lib/dates";
import { listBills } from "./bills";
import { listBudgets } from "./budgets";
import { listGoals } from "./goals";
import { formatMoney } from "@/lib/money";

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  readAt: number | null;
  createdAt: number;
}

async function insertIfNew(
  db: AppDatabase,
  input: {
    userId: string;
    type: string;
    title: string;
    body: string;
    href: string;
    dedupeKey: string;
  },
): Promise<void> {
  await db
    .insert(notifications)
    .values({
      id: randomUUID(),
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href,
      dedupeKey: input.dedupeKey,
      createdAt: Date.now(),
    })
    .onConflictDoNothing();
}

/**
 * Derives notifications from current financial state. This is a pull-based
 * scheduler: it runs when the app is opened, which keeps the build free of a
 * background worker. A production deployment can call the same function from a
 * cron job without changing the logic.
 */
export async function syncNotifications(
  db: AppDatabase,
  userId: string,
  today: string,
  baseCurrency: string,
): Promise<void> {
  const [prefs] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);

  const bills = await listBills(db, userId, today);
  if (prefs?.notifyBills !== false) {
    for (const bill of bills) {
      if (bill.status === "paid") continue;
      const days = daysBetween(today, bill.dueDate);
      if (days < 0) {
        await insertIfNew(db, {
          userId,
          type: "bill_overdue",
          title: `${bill.name} is overdue`,
          body: `${formatMoney(bill.amountMinor, bill.currency)} was due on ${bill.dueDate}.`,
          href: "/bills",
          dedupeKey: `bill-overdue:${bill.id}:${bill.dueDate}`,
        });
      } else if (days <= bill.reminderDaysBefore) {
        await insertIfNew(db, {
          userId,
          type: "bill_due",
          title: `${bill.name} is due soon`,
          body: `${formatMoney(bill.amountMinor, bill.currency)} due in ${days} day${days === 1 ? "" : "s"}.`,
          href: "/bills",
          dedupeKey: `bill-due:${bill.id}:${bill.dueDate}`,
        });
      }
    }
  }

  if (prefs?.notifyBudgets !== false) {
    for (const budget of await listBudgets(db, userId, today)) {
      if (today < budget.startDate || today > budget.endDate) continue;
      if (budget.percentUsed >= 100) {
        await insertIfNew(db, {
          userId,
          type: "budget_over",
          title: `${budget.name} is over budget`,
          body: `You've used ${Math.round(budget.percentUsed)}% of this budget.`,
          href: "/budgets",
          dedupeKey: `budget-over:${budget.id}:${budget.startDate}`,
        });
      } else if (budget.percentUsed >= 80) {
        await insertIfNew(db, {
          userId,
          type: "budget_warning",
          title: `${budget.name} is nearly used up`,
          body: `${Math.round(budget.percentUsed)}% spent with ${budget.daysLeft} days left.`,
          href: "/budgets",
          dedupeKey: `budget-warning:${budget.id}:${budget.startDate}`,
        });
      }
    }
  }

  if (prefs?.notifyGoals !== false) {
    for (const goal of await listGoals(db, userId, today)) {
      if (goal.status === "achieved") {
        await insertIfNew(db, {
          userId,
          type: "goal_achieved",
          title: `${goal.name} reached`,
          body: `You've saved ${formatMoney(goal.savedMinor, baseCurrency)} toward this goal.`,
          href: "/goals",
          dedupeKey: `goal-achieved:${goal.id}`,
        });
      }
    }
  }
}

export async function listNotifications(
  db: AppDatabase,
  userId: string,
  limit = 20,
): Promise<{ rows: NotificationRow[]; unread: number }> {
  const rows = await db
    .select({
      id: notifications.id,
      type: notifications.type,
      title: notifications.title,
      body: notifications.body,
      href: notifications.href,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);

  const unread = await queryOne<{ n: number }>(
    db,
    sql`select count(*)::int as n from notifications
        where user_id = ${userId} and read_at is null`,
  );

  return { rows, unread: Number(unread?.n ?? 0) };
}

export async function markAllNotificationsRead(
  db: AppDatabase,
  userId: string,
): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: Date.now() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}

export async function markNotificationRead(
  db: AppDatabase,
  userId: string,
  notificationId: string,
): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: Date.now() })
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)));
}

export async function updateNotificationPreferences(
  db: AppDatabase,
  userId: string,
  input: {
    notifyBills: boolean;
    notifyBudgets: boolean;
    notifyGoals: boolean;
    notifySecurity: boolean;
  },
): Promise<void> {
  await db
    .insert(userPreferences)
    .values({ userId, ...input, updatedAt: Date.now() })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: { ...input, updatedAt: Date.now() },
    });
}
