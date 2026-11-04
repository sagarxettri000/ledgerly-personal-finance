import { z } from "zod";
import { getCurrentUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { isIsoDate } from "@/lib/dates";
import { MoneyError } from "@/lib/money";
import { createTransaction } from "@/server/services/transactions";
import { assertAccountOwned } from "@/server/services/accounts";

export const dynamic = "force-dynamic";

const offlineTransactionSchema = z.object({
  userId: z.string().min(1).max(128),
  idempotencyKey: z.string().uuid(),
  type: z.enum(["income", "expense"]),
  occurredOn: z.string().refine(isIsoDate, "Choose a valid transaction date."),
  description: z.string().trim().min(1).max(200),
  accountId: z.string().min(1),
  categoryId: z.string().min(1),
  amountMinor: z.number().int().positive().safe(),
  currency: z.string().length(3),
});

export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const protocol =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ??
    new URL(request.url).protocol.slice(0, -1);
  let validOrigin = false;
  try {
    const parsedOrigin = origin ? new URL(origin) : null;
    validOrigin = Boolean(
      parsedOrigin &&
      host &&
      parsedOrigin.host === host &&
      parsedOrigin.protocol === `${protocol}:`,
    );
  } catch {
    validOrigin = false;
  }
  if (!validOrigin) {
    return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  }

  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in again before syncing." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "The queued transaction is not valid JSON." }, { status: 400 });
  }
  const parsed = offlineTransactionSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid queued transaction." }, { status: 400 });
  }
  const value = parsed.data;
  if (value.userId !== user.userId) {
    return Response.json(
      { error: "This transaction belongs to a different signed-in account. Sign in to the matching account to sync it." },
      { status: 409 },
    );
  }

  try {
    const db = await getDb();
    const account = await assertAccountOwned(db, user.userId, value.accountId);
    if (account.currency !== value.currency) {
      return Response.json({ error: "The account currency changed. Refresh offline data before syncing." }, { status: 409 });
    }
    if (account.currency !== user.baseCurrency) {
      return Response.json(
        { error: "Offline sync currently supports base-currency accounts only. This entry remains saved on this device." },
        { status: 422 },
      );
    }
    const result = await createTransaction(db, {
      userId: user.userId,
      type: value.type,
      occurredOn: value.occurredOn,
      description: value.description,
      accountId: value.accountId,
      categoryId: value.categoryId,
      amountMinor: value.amountMinor,
      idempotencyKey: value.idempotencyKey,
    });
    return Response.json(
      { ok: true, duplicate: result.duplicate, transactionId: result.transactionId },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (error) {
    if (error instanceof MoneyError) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    console.error("[offline-sync] queued transaction could not be posted", {
      userId: user.userId,
      idempotencyKey: value.idempotencyKey,
      error,
    });
    return Response.json({ error: "Could not sync this transaction. It remains saved on this device." }, { status: 500 });
  }
}
