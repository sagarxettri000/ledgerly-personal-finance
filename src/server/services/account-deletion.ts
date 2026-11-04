import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, or } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import {
  accounts,
  attachments,
  auditLogs,
  journalEntries,
  journalLines,
  ledgerAccounts,
  transactions,
  transfers,
} from "@/server/db/schema";
import { MoneyError } from "@/lib/money";
import { uploadDir } from "./attachments";

export async function deleteUserAccount(
  db: AppDatabase,
  input: { userId: string; accountId: string; confirmation: string; accountName: string },
): Promise<{ receiptCleanupFailed: boolean }> {
  if (input.confirmation !== "DELETE") {
    throw new MoneyError('Type "DELETE" to confirm the first warning.');
  }

  const storedNames = await db.transaction(async (tx) => {
    const dbx = tx as unknown as AppDatabase;
    const [account] = await dbx
      .select({ id: accounts.id, name: accounts.name })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, input.userId)))
      .limit(1);
    if (!account) throw new MoneyError("Account not found.");
    if (input.accountName !== account.name) {
      throw new MoneyError("The account name does not match.");
    }

    const accountLedgerIds = await dbx
      .select({ id: ledgerAccounts.id })
      .from(ledgerAccounts)
      .where(and(eq(ledgerAccounts.userId, input.userId), eq(ledgerAccounts.accountId, account.id)));
    const ledgerIds = accountLedgerIds.map(({ id }) => id);
    const entryRows = ledgerIds.length
      ? await dbx
          .select({ id: journalLines.entryId })
          .from(journalLines)
          .where(inArray(journalLines.ledgerAccountId, ledgerIds))
      : [];
    const entryIds = [...new Set(entryRows.map(({ id }) => id))];
    const conditions = [
      eq(transactions.accountId, account.id),
      eq(transactions.counterAccountId, account.id),
    ];
    if (entryIds.length) conditions.push(inArray(transactions.journalEntryId, entryIds));
    const transactionRows = await dbx
      .select({ id: transactions.id })
      .from(transactions)
      .where(and(eq(transactions.userId, input.userId), or(...conditions)));
    const transactionIds = transactionRows.map(({ id }) => id);

    const files = transactionIds.length
      ? await dbx
          .select({ storedName: attachments.storedName })
          .from(attachments)
          .where(and(eq(attachments.userId, input.userId), inArray(attachments.transactionId, transactionIds)))
      : [];

    if (entryIds.length) {
      await dbx.delete(transfers).where(
        and(eq(transfers.userId, input.userId), inArray(transfers.journalEntryId, entryIds)),
      );
    }
    await dbx.delete(transfers).where(
      and(
        eq(transfers.userId, input.userId),
        or(eq(transfers.fromAccountId, account.id), eq(transfers.toAccountId, account.id)),
      ),
    );
    if (transactionIds.length) {
      await dbx.delete(transactions).where(
        and(eq(transactions.userId, input.userId), inArray(transactions.id, transactionIds)),
      );
    }
    if (entryIds.length) {
      await dbx.delete(journalEntries).where(
        and(eq(journalEntries.userId, input.userId), inArray(journalEntries.id, entryIds)),
      );
    }
    if (ledgerIds.length) {
      await dbx.delete(ledgerAccounts).where(
        and(eq(ledgerAccounts.userId, input.userId), inArray(ledgerAccounts.id, ledgerIds)),
      );
    }

    await dbx.insert(auditLogs).values({
      id: randomUUID(),
      userId: input.userId,
      action: "account.deleted",
      entityType: "account",
      entityId: account.id,
      metadata: JSON.stringify({ name: account.name }),
      ipHash: null,
      createdAt: Date.now(),
    });
    await dbx.delete(accounts).where(
      and(eq(accounts.id, account.id), eq(accounts.userId, input.userId)),
    );

    return files.map(({ storedName }) => storedName);
  });

  const root = path.resolve(uploadDir());
  let receiptCleanupFailed = false;
  for (const storedName of storedNames) {
    const filePath = path.resolve(root, storedName);
    if (!filePath.startsWith(`${root}${path.sep}`)) {
      receiptCleanupFailed = true;
      continue;
    }
    try {
      await fs.unlink(filePath);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      receiptCleanupFailed = true;
    }
  }
  if (receiptCleanupFailed) {
    console.error("[accounts] receipt cleanup failed after account deletion", {
      userId: input.userId,
      fileCount: storedNames.length,
    });
  }
  return { receiptCleanupFailed };
}
