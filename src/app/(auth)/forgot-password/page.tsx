import type { Metadata } from "next";
import Link from "next/link";
import { requestPasswordResetAction } from "@/server/actions/auth";
import { FormShell } from "@/components/form";
import { Alert, Field, Input } from "@/components/ui";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <div>
      <h1 className="text-[28px] font-extrabold tracking-tight text-ink">Forgot your password?</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        Enter the email on your account and we&apos;ll send a reset link. The link expires after one
        hour.
      </p>

      <FormShell action={requestPasswordResetAction} submitLabel="Send reset link" className="mt-7">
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

      <div className="mt-6">
        <Alert tone="info" title="Email delivery isn't configured in this build">
          Reset tokens are written to the server log and shown here only when
          <code className="mx-1 rounded bg-white/60 px-1">DEV_SHOW_AUTH_LINKS=1</code>
          is set. In production, connect a transactional email provider.
        </Alert>
      </div>

      <p className="mt-6 text-center text-[13px] text-muted">
        <Link href="/login" className="font-semibold text-navy hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
