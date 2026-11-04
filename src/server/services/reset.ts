import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import {
  accounts,
  attachments,
  auditLogs,
  bills,
  budgetAllocations,
  budgets,
  categories,
  debts,
  exportJobs,
  goalContributions,
  importJobs,
  journalEntries,
  ledgerAccounts,
  loanPayments,
  notifications,
  savingsGoals,
  subscriptions,
  transactions,
  transfers,
} from "@/server/db/schema";
import { createDefaultCategories } from "./users";
import { ensureCoreAccounts } from "./accounts";
import { uploadDir } from "./attachments";

export async function resetUserFinanceData(
  db: AppDatabase,
  userId: string,
): Promise<{ receiptCleanupFailed: boolean }> {
  const storedNames = await db.transaction(async (tx) => {
    const dbx = tx as unknown as AppDatabase;
    await dbx.execute(sql`select id from users where id = ${userId} for update`);
    const files = await dbx
      .select({ storedName: attachments.storedName })
      .from(attachments)
      .where(eq(attachments.userId, userId));

    await dbx.delete(transfers).where(eq(transfers.userId, userId));
    await dbx.delete(goalContributions).where(eq(goalContributions.userId, userId));
    await dbx.delete(loanPayments).where(eq(loanPayments.userId, userId));
    await dbx.delete(bills).where(eq(bills.userId, userId));
    await dbx.delete(subscriptions).where(eq(subscriptions.userId, userId));
    await dbx.delete(debts).where(eq(debts.userId, userId));
    await dbx.delete(savingsGoals).where(eq(savingsGoals.userId, userId));
    await dbx.delete(budgetAllocations).where(
      sql`${budgetAllocations.budgetId} in (
        select ${budgets.id} from ${budgets} where ${budgets.userId} = ${userId}
      )`,
    );
    await dbx.delete(budgets).where(eq(budgets.userId, userId));
    await dbx.delete(attachments).where(eq(attachments.userId, userId));
    await dbx.delete(importJobs).where(eq(importJobs.userId, userId));
    await dbx.delete(exportJobs).where(eq(exportJobs.userId, userId));
    await dbx.delete(notifications).where(eq(notifications.userId, userId));
    await dbx.delete(transactions).where(eq(transactions.userId, userId));
    await dbx.delete(journalEntries).where(eq(journalEntries.userId, userId));
    await dbx.delete(ledgerAccounts).where(eq(ledgerAccounts.userId, userId));
    await dbx.delete(accounts).where(eq(accounts.userId, userId));
    await dbx.delete(categories).where(eq(categories.userId, userId));
    await dbx.delete(auditLogs).where(eq(auditLogs.userId, userId));

    await ensureCoreAccounts(dbx, userId);
    await createDefaultCategories(dbx, userId);
    await dbx.insert(auditLogs).values({
      id: randomUUID(),
      userId,
      action: "user.finances_reset",
      entityType: "user",
      entityId: userId,
      metadata: null,
      ipHash: null,
      createdAt: Date.now(),
    });

    return files.map((file) => file.storedName);
  });

  let receiptCleanupFailed = false;
  const root = path.resolve(uploadDir());
  for (const storedName of storedNames) {
    const filePath = path.resolve(root, storedName);
    if (!filePath.startsWith(`${root}${path.sep}`)) {
      receiptCleanupFailed = true;
      continue;
    }
    try {
      await fs.unlink(filePath);
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        continue;
      }
      receiptCleanupFailed = true;
    }
  }

  if (receiptCleanupFailed) {
    console.error("[reset] one or more receipt files could not be removed", {
      userId,
      fileCount: storedNames.length,
    });
  }
  return { receiptCleanupFailed };
}
