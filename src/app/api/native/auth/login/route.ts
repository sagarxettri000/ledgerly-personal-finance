import { z } from "zod";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { getDb } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { writeAudit } from "@/server/services/audit";
import { verifyPassword } from "@/server/auth/password";
import {
  GENERIC_LOGIN_ERROR,
  checkLoginRateLimit,
  recordLoginAttempt,
} from "@/server/auth/rate-limit";
import {
  createSession,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/server/auth/session";

export const dynamic = "force-dynamic";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(1024),
});

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Enter your email and password." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Enter your email and password." }, { status: 400 });
  }

  const headerList = await headers();
  const forwarded = headerList.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0]!.trim() : headerList.get("x-real-ip");
  const db = await getDb();
  const limit = await checkLoginRateLimit(db, { email: parsed.data.email, ip });
  if (!limit.allowed) {
    return Response.json(
      { error: `Too many attempts. Try again in ${limit.retryAfterMinutes} minutes.` },
      { status: 429 },
    );
  }

  const [user] = await db
    .select({ id: users.id, passwordHash: users.passwordHash, deletedAt: users.deletedAt })
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);
  const valid = user ? await verifyPassword(parsed.data.password, user.passwordHash) : false;
  await recordLoginAttempt(db, {
    email: parsed.data.email,
    ip,
    success: valid && !!user && !user.deletedAt,
  });

  if (!user || !valid || user.deletedAt) {
    return Response.json({ error: GENERIC_LOGIN_ERROR }, { status: 401 });
  }

  await writeAudit(db, {
    userId: user.id,
    action: "user.login",
    entityType: "session",
    ipHash: ip,
  });
  const session = await createSession(db, {
    userId: user.id,
    userAgent: headerList.get("user-agent"),
    ip,
  });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));

  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store, private" } });
}
