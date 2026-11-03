import type { Metadata } from "next";
import Link from "next/link";
import { verifyEmailAction } from "@/server/actions/auth";
import { FormShell } from "@/components/form";
import { Alert } from "@/components/ui";

export const metadata: Metadata = { title: "Verify your email" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  return (
    <div>
      <h1 className="text-[28px] font-extrabold tracking-tight text-ink">Verify your email</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        Confirming your email helps protect your account and makes password recovery possible.
      </p>

      {token ? (
        <div className="mt-7">
          <FormShell action={verifyEmailAction} submitLabel="Verify email" closeOnSuccess={false}>
            <input type="hidden" name="token" value={token} />
          </FormShell>
        </div>
      ) : (
        <div className="mt-6">
          <Alert tone="warning" title="No verification token">
            Open the verification link from your welcome message, or sign in and request a new one
            from Settings.
          </Alert>
        </div>
      )}

      <p className="mt-6 text-[13px]">
        <Link href="/dashboard" className="font-semibold text-navy hover:underline">
          Continue to your dashboard
        </Link>
      </p>
    </div>
  );
}
