import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getProfile } from "@/server/services/users";
import { listSessions } from "@/server/auth/session";
import { listRates } from "@/server/services/fx";
import { getDashboard } from "@/server/services/reports";
import { priceRates } from "@/lib/money";
import { CURRENCY_CODES, CURRENCIES } from "@/lib/money";
import { formatDate, todayIn } from "@/lib/dates";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  Field,
  Input,
  PageHeader,
  Select,
  SectionHeading,
} from "@/components/ui";
import { FormShell } from "@/components/form";
import {
  changePasswordAction,
  deleteAccountAction,
  revokeSessionAction,
  updateProfileAction,
} from "@/server/actions/auth";
import {
  saveExchangeRateAction,
  resetFinancialDataAction,
  updateNotificationPreferencesAction,
} from "@/server/actions/settings";
import { Alert } from "@/components/ui";
import { InstallApp } from "@/components/install-app";
import { OfflineAccessSetup } from "@/components/offline-access-setup";

export const metadata: Metadata = { title: "Settings" };

const TIMEZONES = [
  "Asia/Kathmandu",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
];

const LOCALES = [
  { value: "en-US", label: "English (United States)" },
  { value: "en-GB", label: "English (United Kingdom)" },
  { value: "en-NP", label: "English (Nepal)" },
  { value: "en-IN", label: "English (India)" },
  { value: "de-DE", label: "Deutsch (Deutschland)" },
];

const DATE_FORMATS = ["MMM d, yyyy", "d MMM yyyy", "dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd"];

export default async function SettingsPage() {
  const user = await requireUser();
  const db = await getDb();
  const [profile, sessions, rates, dashboard] = await Promise.all([
    getProfile(db, user.userId),
    listSessions(db, user.userId),
    listRates(db),
    getDashboard(db, user.userId, user.timezone),
  ]);
  const today = todayIn(user.timezone);

  const activeSessions = sessions.filter(
    (session) => !session.revokedAt && session.expiresAt > Date.now(),
  );

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Your account"
        title="Settings"
        description="Profile, reporting currency, security, notifications and your data."
      />

      <nav aria-label="Settings sections" className="mb-6 flex flex-wrap gap-2">
        {[
          ["#profile", "Profile"],
          ["#security", "Security"],
          ["#notifications", "Notifications"],
          ["#currency", "Currency"],
          ["#data", "Data & privacy"],
        ].map(([href, label]) => (
          <a
            key={href}
            href={href}
            className="rounded-full border border-line bg-white px-3.5 py-1.5 text-[12px] font-semibold text-ink hover:bg-canvas"
          >
            {label}
          </a>
        ))}
      </nav>

      <div className="space-y-6">
        <Card id="profile">
          <SectionHeading
            title="Profile & reporting"
            subtitle="Your base currency determines how budgets and reports are denominated."
          />
          <div className="mt-4">
            <FormShell action={updateProfileAction} submitLabel="Save profile" closeOnSuccess={false}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" htmlFor="fullName">
                  <Input id="fullName" name="fullName" defaultValue={profile?.fullName ?? user.displayName} required />
                </Field>
                <Field label="Email" htmlFor="email-display" hint="Email changes are not enabled in this build.">
                  <Input id="email-display" value={user.email} readOnly disabled />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Base currency" htmlFor="baseCurrency" hint="Locked once transactions exist.">
                  <Select id="baseCurrency" name="baseCurrency" defaultValue={profile?.primaryCurrency ?? "NPR"}>
                    {CURRENCY_CODES.map((code) => (
                      <option key={code} value={code}>
                        {code} — {CURRENCIES[code].name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Timezone" htmlFor="timezone">
                  <Select id="timezone" name="timezone" defaultValue={profile?.timezone ?? "Asia/Kathmandu"}>
                    {TIMEZONES.map((zone) => (
                      <option key={zone} value={zone}>
                        {zone.replace(/_/g, " ")}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Locale" htmlFor="locale">
                  <Select id="locale" name="locale" defaultValue={profile?.locale ?? "en-US"}>
                    {LOCALES.map((locale) => (
                      <option key={locale.value} value={locale.value}>
                        {locale.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Date format" htmlFor="dateFormat">
                  <Select id="dateFormat" name="dateFormat" defaultValue={profile?.dateFormat ?? DATE_FORMATS[0]}>
                    {DATE_FORMATS.map((format) => (
                      <option key={format} value={format}>
                        {format}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </FormShell>
          </div>
        </Card>

        <Card id="security">
          <SectionHeading
            title="Security"
            subtitle="Passwords use scrypt. Sessions are httpOnly cookies that you can revoke at any time."
          />
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="text-[13px] font-bold text-ink">Change password</h3>
              <div className="mt-3">
                <FormShell action={changePasswordAction} submitLabel="Update password" closeOnSuccess={false}>
                  <Field label="Current password" htmlFor="currentPassword">
                    <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required />
                  </Field>
                  <Field label="New password" htmlFor="newPassword" hint="At least 10 characters with a letter and a number.">
                    <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" required minLength={10} />
                  </Field>
                  <Field label="Confirm new password" htmlFor="confirmPassword">
                    <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required minLength={10} />
                  </Field>
                </FormShell>
              </div>
            </div>

            <div>
              <h3 className="text-[13px] font-bold text-ink">Active sessions</h3>
              <ul className="mt-3 space-y-2">
                {activeSessions.map((session) => (
                  <li key={session.id} className="rounded-xl border border-line px-3 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[12px] font-semibold text-ink">
                          {session.userAgent ? session.userAgent.slice(0, 60) : "Unknown device"}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted">
                          Started {formatDate(new Date(session.createdAt).toISOString().slice(0, 10))} · expires{" "}
                          {formatDate(new Date(session.expiresAt).toISOString().slice(0, 10))}
                        </p>
                      </div>
                      {session.id === user.sessionId ? (
                        <Badge tone="positive">This device</Badge>
                      ) : (
                        <form action={revokeSessionAction}>
                          <input type="hidden" name="sessionId" value={session.id} />
                          <Button type="submit" variant="secondary" size="sm">
                            Revoke
                          </Button>
                        </form>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <Alert tone="info">
                {user.emailVerifiedAt
                  ? "Your email address is verified."
                  : "Your email is not verified yet. Verification tokens are issued at registration; email delivery is not configured in this build."}
              </Alert>
            </div>
          </div>
        </Card>

        <Card id="notifications">
          <SectionHeading
            title="Notifications"
            subtitle="In-app reminders sync across devices when you use Ledgerly. Duplicate reminders are suppressed."
          />
          <div className="mt-4">
            <FormShell action={updateNotificationPreferencesAction} submitLabel="Save preferences" closeOnSuccess={false}>
              <div className="space-y-2.5">
                {[
                  ["notifyBills", "Bill reminders and overdue warnings"],
                  ["notifyBudgets", "Budget thresholds (80% and 100%)"],
                  ["notifyGoals", "Savings goal milestones"],
                  ["notifySecurity", "Security and account events"],
                ].map(([name, label]) => (
                  <div key={name} className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      id={name}
                      name={name}
                      defaultChecked
                      className="h-4 w-4 rounded border-line accent-[#30568A]"
                    />
                    <label htmlFor={name} className="text-[12.5px] text-ink">
                      {label}
                    </label>
                  </div>
                ))}
              </div>
            </FormShell>
          </div>
        </Card>

        <Card id="currency">
          <SectionHeading
            title="Exchange rates"
            subtitle="Rates are stored as of a date, so historical entries keep the rate they were recorded with."
          />
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="text-[13px] font-bold text-ink">Add or update a rate</h3>
              <div className="mt-3">
                <FormShell action={saveExchangeRateAction} submitLabel="Save rate" closeOnSuccess={false}>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="From" htmlFor="rate-base">
                      <Select id="rate-base" name="base" defaultValue="USD">
                        {CURRENCY_CODES.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="To" htmlFor="rate-quote">
                      <Select id="rate-quote" name="quote" defaultValue="NPR">
                        {CURRENCY_CODES.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Rate" htmlFor="rate-value">
                      <Input id="rate-value" name="rate" inputMode="decimal" placeholder="139.50" required />
                    </Field>
                  </div>
                  <Field label="As of date" htmlFor="rate-date">
                    <Input id="rate-date" name="asOf" type="date" defaultValue={today} required />
                  </Field>
                </FormShell>
              </div>
            </div>
            <div>
              <h3 className="text-[13px] font-bold text-ink">Known rates</h3>
              <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto scrollbar-thin">
                {rates.map((rate) => (
                  <li key={rate.id} className="flex items-center justify-between gap-2 rounded-lg bg-canvas/70 px-2.5 py-1.5 text-[11.5px]">
                    <span className="text-ink">
                      1 {rate.base} = {priceRates(rate.rateMicro)} {rate.quote}
                    </span>
                    <span className="shrink-0 text-muted">{rate.asOf}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] text-faint">
                Seeded reference rates are indicative and labelled as such. Add your bank&apos;s rate
                for accurate conversions.
              </p>
            </div>
          </div>
        </Card>

        <Card id="data">
          <SectionHeading title="Data & privacy" subtitle="Export, reset or remove your account." />
          <div className="mt-4 grid gap-4">
            <InstallApp />
            <OfflineAccessSetup />
            <div className="rounded-2xl border border-warning/30 bg-warning-soft/40 p-4">
              <h3 className="text-[13px] font-bold text-ink">Start fresh</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                Permanently remove your accounts, transactions, budgets, goals, bills, subscriptions,
                debts, receipts, custom categories, imports, exports and notifications. Default
                categories will be restored. Your login, profile and preferences will stay.
              </p>
              <details className="mt-3">
                <summary className="cursor-pointer text-[12px] font-semibold text-warning">
                  Reset all financial data
                </summary>
                <div className="mt-3 rounded-xl border border-warning/30 bg-white p-3">
                  <p className="text-[12px] leading-relaxed text-muted">
                    This cannot be undone. Enter your current password and type RESET to confirm.
                  </p>
                  <div className="mt-3">
                    <FormShell
                      action={resetFinancialDataAction}
                      submitLabel="Start fresh"
                      submitVariant="danger"
                      closeOnSuccess={false}
                    >
                      <Field label="Current password" htmlFor="reset-data-password">
                        <Input
                          id="reset-data-password"
                          name="password"
                          type="password"
                          autoComplete="current-password"
                          required
                        />
                      </Field>
                      <Field label='Type "RESET" to confirm' htmlFor="reset-data-confirmation">
                        <Input
                          id="reset-data-confirmation"
                          name="confirmation"
                          required
                          pattern="RESET"
                        />
                      </Field>
                    </FormShell>
                  </div>
                </div>
              </details>
            </div>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-line p-4">
              <h3 className="text-[13px] font-bold text-ink">Export your data</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                Download every transaction with its currency, base amount, account and category.
              </p>
              <ButtonLink href="/api/export/transactions" variant="secondary" size="sm" className="mt-3">
                Download CSV
              </ButtonLink>
            </div>
            <div className="rounded-2xl border border-danger/25 bg-danger-soft/30 p-4">
              <h3 className="text-[13px] font-bold text-danger">Deactivate account</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-danger/80">
                Personal identifiers are removed and you are signed out. Financial history is
                retained in anonymised form so ledger integrity and audit trails survive.
              </p>
              <details className="mt-3">
                <summary className="cursor-pointer text-[12px] font-semibold text-danger">
                  I understand — show the form
                </summary>
                <div className="mt-3">
                  <FormShell action={deleteAccountAction} submitLabel="Deactivate account" submitVariant="danger" closeOnSuccess={false}>
                    <Field label="Current password" htmlFor="delete-password">
                      <Input id="delete-password" name="password" type="password" autoComplete="current-password" required />
                    </Field>
                    <Field label='Type "DELETE" to confirm' htmlFor="delete-confirmation">
                      <Input id="delete-confirmation" name="confirmation" required pattern="DELETE" />
                    </Field>
                  </FormShell>
                </div>
              </details>
            </div>
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-faint">
            Resetting financial data is permanent and requires your password. Deactivating your
            account is separate and retains anonymised financial history. This build does not
            claim legal compliance with any specific privacy regime.
          </p>
          <p className="mt-3 text-[11.5px] text-muted">
            Accounts: {dashboard.accounts.length} · Base currency: {dashboard.baseCurrency}
          </p>
        </Card>
      </div>
    </div>
  );
}
