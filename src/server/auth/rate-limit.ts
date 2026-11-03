import { sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { loginAttempts } from "@/server/db/schema";
import { randomUUID } from "node:crypto";
import { hashIp } from "./session";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_EMAIL = 8;
const MAX_FAILURES_PER_IP = 30;

export function recordLoginAttempt(
  db: AppDatabase,
  input: { email: string; ip?: string | null; success: boolean },
): void {
  db.insert(loginAttempts)
    .values({
      id: randomUUID(),
      emailLower: input.email.trim().toLowerCase(),
      ipHash: hashIp(input.ip),
      success: input.success,
      createdAt: Date.now(),
    })
    .run();
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMinutes: number;
}

/** Sliding-window brute-force protection backed by the database. */
export function checkLoginRateLimit(
  db: AppDatabase,
  input: { email: string; ip?: string | null },
): RateLimitResult {
  const since = Date.now() - WINDOW_MS;
  const email = input.email.trim().toLowerCase();

  const byEmail = db.get<{ n: number }>(
    sql`select count(*) as n from login_attempts
        where email_lower = ${email} and success = 0 and created_at >= ${since}`,
  );

  const ipHash = hashIp(input.ip);
  const byIp = ipHash
    ? db.get<{ n: number }>(
        sql`select count(*) as n from login_attempts
            where ip_hash = ${ipHash} and success = 0 and created_at >= ${since}`,
      )
    : undefined;

  if ((byEmail?.n ?? 0) >= MAX_FAILURES_PER_EMAIL || (byIp?.n ?? 0) >= MAX_FAILURES_PER_IP) {
    return { allowed: false, retryAfterMinutes: 15 };
  }
  return { allowed: true, retryAfterMinutes: 0 };
}

/** Generic message so enumeration is not possible. */
export const GENERIC_LOGIN_ERROR = "Email or password is incorrect.";
