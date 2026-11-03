import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { auditLogs } from "@/server/db/schema";

/** Security- and money-relevant events are recorded here. Never amounts' secrets. */
export async function writeAudit(
  db: AppDatabase,
  input: {
    userId: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown> | null;
    ipHash?: string | null;
  },
): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      id: randomUUID(),
      userId: input.userId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      ipHash: input.ipHash ?? null,
      createdAt: Date.now(),
    });
  } catch {
    // Audit failures must not corrupt the financial operation that triggered
    // them, but they are surfaced in logs for operators.
    console.error("[audit] failed to record", input.action);
  }
}

export async function listAuditLogs(db: AppDatabase, userId: string, limit = 50) {
  return db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.userId, userId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);
}
