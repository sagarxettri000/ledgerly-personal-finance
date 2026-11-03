import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { attachments, transactions } from "@/server/db/schema";
import { MoneyError } from "@/lib/money";

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ALLOWED_MIME_TYPES = new Map<string, string>([
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/webp", ".webp"],
  ["application/pdf", ".pdf"],
]);

export function uploadDir(): string {
  const configured = process.env.UPLOAD_DIR ?? "./data/uploads";
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

export async function saveAttachment(
  db: AppDatabase,
  input: { userId: string; transactionId: string; file: File },
): Promise<string> {
  const [txn] = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(eq(transactions.id, input.transactionId), eq(transactions.userId, input.userId)),
    )
    .limit(1);
  if (!txn) throw new MoneyError("Transaction not found");

  const extension = ALLOWED_MIME_TYPES.get(input.file.type);
  if (!extension) {
    throw new MoneyError("Receipts must be a PNG, JPEG, WebP image or a PDF");
  }
  if (input.file.size <= 0) throw new MoneyError("That file is empty");
  if (input.file.size > MAX_ATTACHMENT_BYTES) {
    throw new MoneyError("Receipts must be 5 MB or smaller");
  }

  const directory = uploadDir();
  await fs.mkdir(directory, { recursive: true });

  // Store under a random name: the original filename never touches the
  // filesystem, which prevents traversal and collision attacks.
  const storedName = `${randomUUID()}${extension}`;
  const buffer = Buffer.from(await input.file.arrayBuffer());
  await fs.writeFile(path.join(directory, storedName), buffer, { mode: 0o600 });

  const id = randomUUID();
  await db.insert(attachments)
    .values({
      id,
      userId: input.userId,
      transactionId: input.transactionId,
      originalName: input.file.name.slice(0, 200),
      storedName,
      mimeType: input.file.type,
      sizeBytes: input.file.size,
      createdAt: Date.now(),
    });

  return id;
}

export async function getAttachment(
  db: AppDatabase,
  userId: string,
  attachmentId: string,
): Promise<{ path: string; mimeType: string; originalName: string } | null> {
  const [row] = await db
    .select()
    .from(attachments)
    .where(and(eq(attachments.id, attachmentId), eq(attachments.userId, userId)))
    .limit(1);
  if (!row) return null;

  const resolved = path.resolve(uploadDir(), row.storedName);
  const root = path.resolve(uploadDir());
  if (!resolved.startsWith(root + path.sep)) return null;

  return { path: resolved, mimeType: row.mimeType, originalName: row.originalName };
}

export async function deleteAttachment(
  db: AppDatabase,
  input: { userId: string; attachmentId: string },
): Promise<void> {
  const [row] = await db
    .select()
    .from(attachments)
    .where(
      and(eq(attachments.id, input.attachmentId), eq(attachments.userId, input.userId)),
    )
    .limit(1);
  if (!row) throw new MoneyError("Receipt not found");

  await db.delete(attachments).where(eq(attachments.id, row.id));
  try {
    await fs.unlink(path.join(uploadDir(), row.storedName));
  } catch {
    // The database row is authoritative; a missing file is not fatal.
  }
}

export async function attachmentCount(
  db: AppDatabase,
  userId: string,
  transactionId: string,
): Promise<number> {
  const rows = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(
      and(eq(attachments.userId, userId), eq(attachments.transactionId, transactionId)),
    );
  return rows.length;
}
