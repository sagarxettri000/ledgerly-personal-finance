import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, ne } from "drizzle-orm";
import { cookies } from "next/headers";
import type { AppDatabase } from "@/server/db/client";
import { sessions } from "@/server/db/schema";

export const SESSION_COOKIE = "ledgerly_session";
const DEFAULT_TTL_DAYS = 30;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  return createHash("sha256").update(`ledgerly-ip:${ip}`).digest("hex").slice(0, 32);
}

export interface SessionUser {
  userId: string;
  sessionId: string;
  email: string;
  displayName: string;
  expiresAt: number;
}

export function sessionTtlMs(): number {
  const days = Number(process.env.SESSION_TTL_DAYS ?? DEFAULT_TTL_DAYS);
  const safeDays = Number.isFinite(days) && days > 0 && days <= 365 ? days : DEFAULT_TTL_DAYS;
  return safeDays * 24 * 60 * 60 * 1000;
}

/** Creates a session row and returns the raw token for the cookie. */
export async function createSession(
  db: AppDatabase,
  input: { userId: string; userAgent?: string | null; ip?: string | null },
): Promise<{ token: string; expiresAt: number; sessionId: string }> {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const expiresAt = now + sessionTtlMs();
  const sessionId = randomBytes(16).toString("hex");

  await db.insert(sessions).values({
    id: sessionId,
    userId: input.userId,
    tokenHash: hashToken(token),
    userAgent: input.userAgent?.slice(0, 255) ?? null,
    ipHash: hashIp(input.ip),
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  });

  return { token, expiresAt, sessionId };
}

export function sessionCookieOptions(expiresAt: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(expiresAt),
  };
}

export async function readSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

export async function findSession(
  db: AppDatabase,
  token: string,
): Promise<SessionUser | null> {
  const hash = hashToken(token);
  const [row] = await db
    .select({
      sessionId: sessions.id,
      userId: sessions.userId,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, hash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, Date.now()),
      ),
    )
    .limit(1);

  if (!row) return null;
  return {
    userId: row.userId,
    sessionId: row.sessionId,
    email: "",
    displayName: "",
    expiresAt: row.expiresAt,
  };
}

export async function revokeSession(db: AppDatabase, sessionId: string): Promise<void> {
  await db.update(sessions).set({ revokedAt: Date.now() }).where(eq(sessions.id, sessionId));
}

export async function revokeAllSessions(
  db: AppDatabase,
  userId: string,
  exceptId?: string,
): Promise<void> {
  const now = Date.now();
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(
      exceptId
        ? and(eq(sessions.userId, userId), isNull(sessions.revokedAt), ne(sessions.id, exceptId))
        : and(eq(sessions.userId, userId), isNull(sessions.revokedAt)),
    );
}

export async function touchSession(db: AppDatabase, sessionId: string): Promise<void> {
  await db.update(sessions).set({ lastSeenAt: Date.now() }).where(eq(sessions.id, sessionId));
}

export async function listSessions(db: AppDatabase, userId: string) {
  return db
    .select({
      id: sessions.id,
      userAgent: sessions.userAgent,
      createdAt: sessions.createdAt,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      revokedAt: sessions.revokedAt,
    })
    .from(sessions)
    .where(eq(sessions.userId, userId));
}
