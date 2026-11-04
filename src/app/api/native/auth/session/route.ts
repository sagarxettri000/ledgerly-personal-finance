import { cookies } from "next/headers";
import { getCurrentUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { SESSION_COOKIE, hashToken, revokeSession } from "@/server/auth/session";
import { sessions } from "@/server/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  return Response.json(
    {
      userId: user.userId,
      email: user.email,
      displayName: user.displayName,
      baseCurrency: user.baseCurrency,
    },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function DELETE(): Promise<Response> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    const [session] = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)))
      .limit(1);
    if (session) await revokeSession(db, session.id);
  }
  store.delete(SESSION_COOKIE);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
}
