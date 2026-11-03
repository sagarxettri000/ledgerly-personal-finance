import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { registerAction } from "@/server/actions/auth";
import { getCurrentUser } from "@/server/auth/guards";
import { FormShell } from "@/components/form";
import { Field, Input, Select } from "@/components/ui";
import { CURRENCY_CODES, CURRENCIES } from "@/lib/money";

export const metadata: Metadata = { title: "Create your account" };

const TIMEZONES = [
  "Asia/Kathmandu",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Singapore",
  "Australia/Sydney",
  "UTC",
];

export default async function RegisterPage() {
  const existing = await getCurrentUser();
  if (existing) redirect("/dashboard");

  return (
    <div>
      <h1 className="text-[30px] font-extrabold tracking-tight text-ink">Create your account</h1>
      <p className="mt-2 text-[14px] text-muted">
        Two minutes to your first balance. No bank connection needed.
      </p>

      <FormShell action={registerAction} submitLabel="Create account" className="mt-7">
        <Field label="Your name" htmlFor="displayName">
          <Input
            id="displayName"
            name="displayName"
            autoComplete="name"
            required
            minLength={2}
            maxLength={80}
            placeholder="Sita Sharma"
          />
        </Field>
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
        <Field
          label="Password"
          htmlFor="password"
          hint="At least 10 characters, including a letter and a number."
        >
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={200}
            placeholder="Choose a strong password"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Primary currency" htmlFor="currency">
            <Select id="currency" name="currency" defaultValue="NPR">
              {CURRENCY_CODES.map((code) => (
                <option key={code} value={code}>
                  {code} — {CURRENCIES[code].name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Timezone" htmlFor="timezone">
            <Select id="timezone" name="timezone" defaultValue="Asia/Kathmandu">
              {TIMEZONES.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replace(/_/g, " ")}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="text-[11.5px] leading-relaxed text-muted">
          Your primary currency is used for reports and budgets. You can&apos;t change it once you
          record transactions, because history stays denominated in it.
        </p>
      </FormShell>

      <p className="mt-6 text-center text-[13px] text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-navy hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
