import type { Metadata } from "next";
import Link from "next/link";
import { resetPasswordAction } from "@/server/actions/auth";
import { FormShell } from "@/components/form";
import { Alert, Field, Input } from "@/components/ui";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  if (!token) {
    return (
      <div>
        <h1 className="text-[28px] font-extrabold tracking-tight text-ink">Reset link missing</h1>
        <p className="mt-2 text-[14px] text-muted">
          Open the link from your reset email, or request a new one.
        </p>
        <div className="mt-6">
          <Alert tone="warning">This page needs a valid reset token.</Alert>
        </div>
        <p className="mt-6 text-[13px]">
          <Link href="/forgot-password" className="font-semibold text-navy hover:underline">
            Request a new reset link
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-[28px] font-extrabold tracking-tight text-ink">Choose a new password</h1>
      <p className="mt-2 text-[14px] text-muted">
        Signing in with the new password will end any other active sessions.
      </p>

      <FormShell action={resetPasswordAction} submitLabel="Update password" className="mt-7">
        <input type="hidden" name="token" value={token} />
        <Field label="New password" htmlFor="password" hint="At least 10 characters with a letter and a number.">
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
          />
        </Field>
        <Field label="Confirm new password" htmlFor="confirmPassword">
          <Input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
          />
        </Field>
      </FormShell>

      <p className="mt-6 text-center text-[13px] text-muted">
        <Link href="/login" className="font-semibold text-navy hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
