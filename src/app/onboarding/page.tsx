import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Landmark, Wallet } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { countAccounts, listAccountTypes } from "@/server/services/accounts";
import { completeOnboardingAction } from "@/server/actions/auth";
import { createAccountAction } from "@/server/actions/finance";
import { FormShell } from "@/components/form";
import { Button, Card, Field, Input, Select, Label } from "@/components/ui";
import { CURRENCY_CODES } from "@/lib/money";
import { todayIn } from "@/lib/dates";

export const metadata: Metadata = { title: "Get started" };

export default async function OnboardingPage() {
  const user = await requireUser();
  const db = await getDb();
  const [types, accounts] = await Promise.all([
    listAccountTypes(db),
    countAccounts(db, user.userId),
  ]);
  const today = todayIn(user.timezone);

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="hero-gradient px-4 py-8 sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <Link href="/dashboard" className="flex items-center gap-2.5 text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none">
                <path d="M4 6.5 12 3l8 3.5-8 3.5-8-3.5Z" fill="#fff" />
                <path d="M4 11.5 12 15l8-3.5" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="text-[17px] font-extrabold">Ledgerly</span>
          </Link>
          <Link href="/dashboard" className="text-[12.5px] font-semibold text-white/80 hover:text-white">
            Skip for now
          </Link>
        </div>
        <div className="mx-auto mt-8 max-w-3xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/60">
            Step {accounts > 0 ? 2 : 1} of 2
          </p>
          <h1 className="mt-2 text-[32px] font-extrabold text-white sm:text-[38px]">
            {accounts > 0 ? "You're ready to go" : "Let's add your first account"}
          </h1>
          <p className="mt-2 max-w-xl text-[14px] text-white/80">
            {accounts > 0
              ? "Your ledger is set up. Record a transaction whenever you're ready."
              : "Start with the money you can see: cash in your wallet, your bank balance, or a savings pot. You can add more later."}
          </p>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        {accounts === 0 ? (
          <Card>
            <div className="flex items-center gap-2">
              <Wallet size={18} className="text-navy" aria-hidden="true" />
              <h2 className="text-lg font-bold text-ink">Create your first account</h2>
            </div>
            <p className="mt-1 text-[13px] text-muted">
              Opening balances are recorded through an opening-balance entry, so they are counted
              exactly once.
            </p>
            <div className="mt-4">
              <FormShell action={createAccountAction} submitLabel="Create account" closeOnSuccess={false}>
                <Field label="Account name" htmlFor="onb-name">
                  <Input id="onb-name" name="name" required maxLength={80} placeholder="Everyday cash" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Type" htmlFor="onb-type">
                    <Select id="onb-type" name="typeCode" defaultValue="cash">
                      {types.map((type) => (
                        <option key={type.code} value={type.code}>
                          {type.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Currency" htmlFor="onb-currency">
                    <Select id="onb-currency" name="currency" defaultValue={user.baseCurrency}>
                      {CURRENCY_CODES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="Opening balance (optional)" htmlFor="onb-opening">
                  <Input id="onb-opening" name="openingBalance" inputMode="decimal" placeholder="0.00" />
                </Field>
              </FormShell>
            </div>
          </Card>
        ) : (
          <Card>
            <div className="flex items-start gap-3">
              <CheckCircle2 size={22} className="mt-0.5 text-positive" aria-hidden="true" />
              <div>
                <h2 className="text-lg font-bold text-ink">Your accounts are set up</h2>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">
                  Next: record income or spending, then create a budget. Every amount you enter posts
                  a balanced journal entry.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <form action={completeOnboardingAction}>
                    <Button type="submit">Go to dashboard</Button>
                  </form>
                  <Link
                    href="/accounts"
                    className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-white px-5 text-sm font-semibold text-ink hover:bg-canvas"
                  >
                    <Landmark size={15} aria-hidden="true" />
                    Add another account
                  </Link>
                </div>
              </div>
            </div>
          </Card>
        )}

        <div className="mt-6 flex items-center gap-2.5">
          <input type="checkbox" id="skip" className="h-4 w-4 rounded border-line" disabled defaultChecked />
          <Label htmlFor="skip" className="mb-0 font-medium text-muted">
            No bank connection required — you control every record
          </Label>
        </div>
        <p className="mt-6 text-[11px] text-faint">Today is {today} in your timezone.</p>

        {accounts > 0 ? (
          <form action={completeOnboardingAction} className="mt-4">
            <Button type="submit" variant="secondary" size="sm">
              Finish setup
            </Button>
          </form>
        ) : null}
      </main>
    </div>
  );
}
