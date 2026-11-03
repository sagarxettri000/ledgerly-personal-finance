import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "@/server/actions/auth";
import { getCurrentUser } from "@/server/auth/guards";
import { FormShell } from "@/components/form";
import { Alert, Field, Input } from "@/components/ui";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string; next?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");
  const params = await searchParams;

  return (
    <div>
      <h1 className="text-[30px] font-extrabold tracking-tight text-ink">Welcome back</h1>
      <p className="mt-2 text-[14px] text-muted">
        Sign in to pick up where you left off.
      </p>

      {params.deleted === "1" ? (
        <div className="mt-5">
          <Alert tone="info">
            Your account has been deactivated and personal details removed.
          </Alert>
        </div>
      ) : null}

      <FormShell action={loginAction} submitLabel="Sign in" className="mt-7">
        <Field label="Email address" htmlFor="email">
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
            inputMode="email"
          />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            placeholder="Your password"
          />
        </Field>
        <div className="flex items-center justify-between gap-3 pt-1">
          <Link href="/forgot-password" className="text-[12.5px] font-semibold text-navy hover:underline">
            Forgot your password?
          </Link>
        </div>
      </FormShell>

      <p className="mt-6 text-center text-[13px] text-muted">
        New to Ledgerly?{" "}
        <Link href="/register" className="font-semibold text-navy hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
