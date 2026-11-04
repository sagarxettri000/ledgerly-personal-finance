import type { Metadata } from "next";
import Link from "next/link";
import { requestPasswordResetAction } from "@/server/actions/auth";
import { FormShell } from "@/components/form";
import { Alert, Field, Input } from "@/components/ui";
import { isEmailDeliveryConfigured } from "@/server/email";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  const emailConfigured =
    isEmailDeliveryConfigured() ||
    (process.env.NODE_ENV !== "production" && process.env.DEV_SHOW_AUTH_LINKS === "1");

  return (
    <div>
      <h1 className="text-[28px] font-extrabold tracking-tight text-ink">Forgot your password?</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        Enter the email on your account to request a reset link. The link expires after one hour.
      </p>

      <FormShell
        action={requestPasswordResetAction}
        submitLabel="Send reset link"
        className="mt-7"
        closeOnSuccess={false}
      >
        <Field label="Email address" htmlFor="email">
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
          />
        </Field>
      </FormShell>

      {!emailConfigured ? (
        <div className="mt-6">
          <Alert tone="warning" title="Password reset is temporarily unavailable">
            Email delivery has not been configured. Please try again later.
          </Alert>
        </div>
      ) : null}

      <p className="mt-6 text-center text-[13px] text-muted">
        <Link href="/login" className="font-semibold text-navy hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
