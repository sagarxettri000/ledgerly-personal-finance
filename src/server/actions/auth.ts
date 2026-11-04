"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { authTokens, profiles, sessions, users } from "@/server/db/schema";
import { createUser, updateProfile } from "@/server/services/users";
import { writeAudit } from "@/server/services/audit";
import { hashPassword, passwordProblem, verifyPassword } from "@/server/auth/password";
import {
  GENERIC_LOGIN_ERROR,
  checkLoginRateLimit,
  recordLoginAttempt,
} from "@/server/auth/rate-limit";
import {
  SESSION_COOKIE,
  createSession,
  hashToken,
  revokeAllSessions,
  revokeSession,
  sessionCookieOptions,
} from "@/server/auth/session";
import { requireActionUser } from "@/server/auth/guards";
import { isEmailDeliveryConfigured, sendPasswordResetEmail } from "@/server/email";
import { errorState, successState, type ActionState } from "./types";

const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address");
const registerSchema = z.object({
  displayName: z.string().trim().min(2, "Tell us your name").max(80, "Name is too long"),
  email: emailSchema,
  password: z.string().min(10, "Use at least 10 characters"),
  currency: z.enum(["NPR", "USD", "EUR", "GBP", "INR"]),
  timezone: z.string().min(1).max(64),
});

async function clientMeta(): Promise<{ ip: string | null; userAgent: string | null }> {
  const headerList = await headers();
  const forwarded = headerList.get("x-forwarded-for");
  return {
    ip: forwarded ? forwarded.split(",")[0]!.trim() : headerList.get("x-real-ip"),
    userAgent: headerList.get("user-agent"),
  };
}

async function startSession(userId: string): Promise<void> {
  const db = await getDb();
  const meta = await clientMeta();
  const { token, expiresAt } = await createSession(db, {
    userId,
    userAgent: meta.userAgent,
    ip: meta.ip,
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
}

export async function registerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = registerSchema.safeParse({
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    password: formData.get("password"),
    currency: formData.get("currency") ?? "NPR",
    timezone: formData.get("timezone") ?? "Asia/Kathmandu",
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      fieldErrors[String(issue.path[0])] = issue.message;
    }
    return errorState("Please fix the highlighted fields.", fieldErrors);
  }

  const pwProblem = passwordProblem(parsed.data.password);
  if (pwProblem) return errorState(pwProblem, { password: pwProblem });

  const db = await getDb();
  const meta = await clientMeta();
  let userId: string;
  try {
    const passwordHash = await hashPassword(parsed.data.password);
    userId = await createUser(db, {
      email: parsed.data.email,
      displayName: parsed.data.displayName,
      passwordHash,
      primaryCurrency: parsed.data.currency,
      timezone: parsed.data.timezone,
      locale: "en-US",
    });
  } catch (error) {
    const message =
      error instanceof Error && /already exists/i.test(error.message)
        ? "An account with that email already exists."
        : "We couldn't create your account. Please try again.";
    return errorState(message, { email: message });
  }

  // Email verification token. Delivery is not configured in this build; the
  // token is written so a mail provider can be plugged in without schema work.
  const token = randomBytes(32).toString("base64url");
  await db.insert(authTokens)
    .values({
      id: randomBytes(16).toString("hex"),
      userId,
      type: "verify_email",
      tokenHash: hashToken(token),
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      createdAt: Date.now(),
    });

  await recordLoginAttempt(db, { email: parsed.data.email, ip: meta.ip, success: true });
  await writeAudit(db, {
    userId,
    action: "user.registered",
    entityType: "user",
    entityId: userId,
    ipHash: meta.ip,
  });

  await startSession(userId);
  redirect("/onboarding");
}

export async function loginAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return errorState("Enter your email and password.");
  }

  const db = await getDb();
  const meta = await clientMeta();
  const limit = await checkLoginRateLimit(db, { email, ip: meta.ip });
  if (!limit.allowed) {
    return errorState(
      `Too many attempts. Try again in ${limit.retryAfterMinutes} minutes.`,
    );
  }

  const [user] = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  const valid = user ? await verifyPassword(password, user.passwordHash) : false;
  await recordLoginAttempt(db, { email, ip: meta.ip, success: valid && !!user && !user.deletedAt });

  if (!user || !valid || user.deletedAt) {
    return errorState(GENERIC_LOGIN_ERROR);
  }

  await writeAudit(db, {
    userId: user.id,
    action: "user.login",
    entityType: "session",
    ipHash: meta.ip,
  });
  await startSession(user.id);
  redirect("/dashboard");
}

export async function logoutAction(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const db = await getDb();
  if (token) {
    const [session] = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)))
      .limit(1);
    if (session) await revokeSession(db, session.id);
  }
  store.delete(SESSION_COOKIE);
  redirect("/login");
}

export async function requestPasswordResetAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const emailRaw = String(formData.get("email") ?? "");
  const parsed = emailSchema.safeParse(emailRaw);
  if (!parsed.success) return errorState("Enter a valid email address.");

  const showDevelopmentLink =
    process.env.NODE_ENV !== "production" && process.env.DEV_SHOW_AUTH_LINKS === "1";
  if (!isEmailDeliveryConfigured() && !showDevelopmentLink) {
    return errorState("Password reset email is temporarily unavailable. Please try again later.");
  }

  const db = await getDb();
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, parsed.data))
    .limit(1);

  // Always report success to avoid revealing which emails are registered.
  if (user) {
    const token = randomBytes(32).toString("base64url");
    const tokenId = randomBytes(16).toString("hex");
    await db.insert(authTokens)
      .values({
        id: tokenId,
        userId: user.id,
        type: "reset_password",
        tokenHash: hashToken(token),
        expiresAt: Date.now() + 60 * 60 * 1000,
        createdAt: Date.now(),
      });
    await writeAudit(db, {
      userId: user.id,
      action: "user.password_reset_requested",
      entityType: "user",
      entityId: user.id,
    });
    if (showDevelopmentLink) {
      console.info(`[auth] password reset link: /reset-password?token=${token}`);
    } else {
      try {
        await sendPasswordResetEmail({ email: parsed.data, token });
      } catch (error) {
        await db.update(authTokens).set({ usedAt: Date.now() }).where(eq(authTokens.id, tokenId));
        console.error("[auth] Password reset email delivery failed", {
          error: error instanceof Error ? error.message : "Unknown email delivery error",
        });
        return errorState("We couldn't send the reset email. Please try again later.");
      }
    }
  }

  return successState(
    "If that email is registered, a reset link is on its way. The link expires in one hour.",
  );
}

export async function resetPasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (!token) return errorState("This reset link is missing its token.");
  if (password !== confirm) return errorState("Passwords do not match.");
  const problem = passwordProblem(password);
  if (problem) return errorState(problem);

  const db = await getDb();
  const [row] = await db
    .select()
    .from(authTokens)
    .where(
      and(
        eq(authTokens.tokenHash, hashToken(token)),
        eq(authTokens.type, "reset_password"),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, Date.now()),
      ),
    )
    .limit(1);

  if (!row) return errorState("This reset link is invalid or has expired.");

  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash, updatedAt: Date.now() }).where(eq(users.id, row.userId));
    await tx.update(authTokens).set({ usedAt: Date.now() }).where(eq(authTokens.id, row.id));
  });
  await revokeAllSessions(db, row.userId);
  await writeAudit(db, {
    userId: row.userId,
    action: "user.password_reset",
    entityType: "user",
    entityId: row.userId,
  });

  return successState("Your password has been updated. You can sign in now.");
}

export async function verifyEmailAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  if (!token) return errorState("This verification link is missing its token.");

  const db = await getDb();
  const [row] = await db
    .select()
    .from(authTokens)
    .where(
      and(
        eq(authTokens.tokenHash, hashToken(token)),
        eq(authTokens.type, "verify_email"),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, Date.now()),
      ),
    )
    .limit(1);
  if (!row) return errorState("This verification link is invalid or has expired.");

  await db.transaction(async (tx) => {
    await tx.update(users).set({ emailVerifiedAt: Date.now(), updatedAt: Date.now() }).where(eq(users.id, row.userId));
    await tx.update(authTokens).set({ usedAt: Date.now() }).where(eq(authTokens.id, row.id));
  });

  return successState("Your email address is verified.");
}

export async function updateProfileAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireActionUser();
  const schema = z.object({
    fullName: z.string().trim().min(2, "Name is required").max(80),
    baseCurrency: z.enum(["NPR", "USD", "EUR", "GBP", "INR"]),
    timezone: z.string().min(1).max(64),
    locale: z.string().min(2).max(16),
    dateFormat: z.string().min(1).max(32),
  });
  const parsed = schema.safeParse({
    fullName: formData.get("fullName"),
    baseCurrency: formData.get("baseCurrency"),
    timezone: formData.get("timezone"),
    locale: formData.get("locale"),
    dateFormat: formData.get("dateFormat"),
  });
  if (!parsed.success) return errorState("Please check the highlighted fields.");

  try {
    await updateProfile(await getDb(), { userId: user.userId, ...parsed.data });
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not save your profile.");
  }
  await writeAudit(await getDb(), {
    userId: user.userId,
    action: "user.profile_updated",
    entityType: "profile",
    entityId: user.userId,
  });
  return successState("Profile updated.");
}

export async function changePasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireActionUser();
  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");
  if (next !== confirm) return errorState("New passwords do not match.");
  const problem = passwordProblem(next);
  if (problem) return errorState(problem);

  const db = await getDb();
  const [row] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, user.userId)).limit(1);
  if (!row) return errorState("Account not found.");
  const valid = await verifyPassword(current, row.passwordHash);
  if (!valid) return errorState("Your current password is incorrect.");

  const passwordHash = await hashPassword(next);
  await db.update(users).set({ passwordHash, updatedAt: Date.now() }).where(eq(users.id, user.userId));
  await revokeAllSessions(db, user.userId, user.sessionId);
  await writeAudit(db, {
    userId: user.userId,
    action: "user.password_changed",
    entityType: "user",
    entityId: user.userId,
  });
  return successState("Password changed. Other sessions have been signed out.");
}

export async function revokeSessionAction(formData: FormData): Promise<void> {
  const user = await requireActionUser();
  const sessionId = String(formData.get("sessionId") ?? "");
  const db = await getDb();
  const [owned] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, user.userId)))
    .limit(1);
  if (owned) await revokeSession(db, owned.id);
  redirect("/settings?section=security");
}

export async function completeOnboardingAction(): Promise<void> {
  const user = await requireActionUser();
  await (await getDb())
    .update(profiles)
    .set({ onboardingCompletedAt: Date.now(), updatedAt: Date.now() })
    .where(eq(profiles.userId, user.userId));
  redirect("/dashboard");
}

export async function deleteAccountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireActionUser();
  const confirmation = String(formData.get("confirmation") ?? "").trim();
  if (confirmation !== "DELETE") {
    return errorState('Type DELETE in capitals to confirm.');
  }
  const password = String(formData.get("password") ?? "");
  const db = await getDb();
  const [row] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, user.userId)).limit(1);
  if (!row || !(await verifyPassword(password, row.passwordHash))) {
    return errorState("Your password is incorrect.");
  }

  // Financial history is retained in anonymised form for audit integrity:
  // the account is deactivated and personal identifiers are removed.
  await db.transaction(async (tx) => {
    await tx.update(users)
      .set({
        email: `deleted+${user.userId}@invalid.local`,
        displayName: "Deleted user",
        passwordHash: "!",
        deletedAt: Date.now(),
        updatedAt: Date.now(),
      })
      .where(eq(users.id, user.userId));
    await tx.update(profiles)
      .set({ fullName: "Deleted user", updatedAt: Date.now() })
      .where(eq(profiles.userId, user.userId));
  });
  await revokeAllSessions(db, user.userId);
  await writeAudit(db, {
    userId: user.userId,
    action: "user.deleted",
    entityType: "user",
    entityId: user.userId,
  });

  const store = await cookies();
  store.delete(SESSION_COOKIE);
  redirect("/login?deleted=1");
}
