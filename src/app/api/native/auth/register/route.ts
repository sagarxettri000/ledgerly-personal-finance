import { randomBytes } from "node:crypto";
import { z } from "zod";
import { cookies, headers } from "next/headers";
import { getDb } from "@/server/db/client";
import { authTokens } from "@/server/db/schema";
import { hashPassword, passwordProblem } from "@/server/auth/password";
import { recordLoginAttempt } from "@/server/auth/rate-limit";
import { createSession, hashToken, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/session";
import { createUser } from "@/server/services/users";
import { writeAudit } from "@/server/services/audit";
import { MoneyError } from "@/lib/money";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(10).max(1024),
  currency: z.enum(["NPR", "USD", "EUR", "GBP", "INR"]).default("NPR"),
  timezone: z.string().min(1).max(64).default("Asia/Kathmandu"),
});

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Enter your name, email, and password." }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Check your registration details." },
      { status: 400 },
    );
  }
  const problem = passwordProblem(parsed.data.password);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const headerList = await headers();
  const forwarded = headerList.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0]!.trim() : headerList.get("x-real-ip");
  const db = await getDb();
  let userId: string;
  try {
    userId = await createUser(db, {
      email: parsed.data.email,
      displayName: parsed.data.displayName,
      passwordHash: await hashPassword(parsed.data.password),
      primaryCurrency: parsed.data.currency,
      timezone: parsed.data.timezone,
      locale: "en-US",
    });
  } catch (error) {
    if (error instanceof MoneyError && /already exists/i.test(error.message)) {
      return Response.json({ error: "An account with that email already exists." }, { status: 409 });
    }
    throw error;
  }

  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  await db.insert(authTokens).values({
    id: randomBytes(16).toString("hex"),
    userId,
    type: "verify_email",
    tokenHash: hashToken(token),
    expiresAt: now + 24 * 60 * 60 * 1000,
    createdAt: now,
  });
  await recordLoginAttempt(db, { email: parsed.data.email, ip, success: true });
  await writeAudit(db, {
    userId,
    action: "user.registered",
    entityType: "user",
    entityId: userId,
    ipHash: ip,
  });
  const session = await createSession(db, {
    userId,
    userAgent: headerList.get("user-agent"),
    ip,
  });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));

  return Response.json({ ok: true }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
}
