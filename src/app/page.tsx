import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Check,
  Landmark,
  Lock,
  Receipt,
  ShieldCheck,
  Sparkles,
  Target,
  Wallet,
} from "lucide-react";
import { ButtonLink } from "@/components/ui";
import { InstallApp } from "@/components/install-app";
import { formatMoney } from "@/lib/money";

const DEMO = {
  income: 8_400_00,
  spent: 6_120_00,
  budget: 11_600_00,
  goals: 6_800_00,
  target: 10_000_00,
};

const FEATURES = [
  {
    icon: Wallet,
    title: "Budgets that tell the truth",
    body: "Category budgets computed from posted ledger lines — not a client-side estimate. Rollover, weekly, monthly or yearly.",
  },
  {
    icon: Landmark,
    title: "Every account in one view",
    body: "Cash, bank, savings, wallets, cards and loans, each with a balance derived from double-entry bookkeeping.",
  },
  {
    icon: Target,
    title: "Savings goals with a plan",
    body: "Set a target and date, record contributions, and see the monthly amount that keeps you on schedule.",
  },
  {
    icon: Receipt,
    title: "Bills before they bite",
    body: "Recurring bills, reminders, overdue tracking, and one-click payment that posts a real expense.",
  },
  {
    icon: BarChart3,
    title: "Reports you can reconcile",
    body: "Cash flow, category breakdowns, net-worth history and budget performance, all traceable to journal entries.",
  },
  {
    icon: ShieldCheck,
    title: "Private by architecture",
    body: "Session cookies, ownership checks on every query, hashed passwords, and receipts served only to their owner.",
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-white">
      <header className="hero-gradient">
        <div className="mx-auto flex h-[72px] w-full max-w-[1200px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5 text-white" aria-label="Ledgerly home">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none">
                <path d="M4 6.5 12 3l8 3.5-8 3.5-8-3.5Z" fill="#fff" />
                <path d="M4 11.5 12 15l8-3.5" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
                <path d="M4 16.5 12 20l8-3.5" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" opacity="0.7" />
              </svg>
            </span>
            <span className="text-[17px] font-extrabold tracking-tight">Ledgerly</span>
          </Link>
          <nav aria-label="Marketing" className="hidden items-center gap-6 text-[13.5px] font-medium text-white/85 sm:flex">
            <a href="#features" className="hover:text-white">Features</a>
            <a href="#engine" className="hover:text-white">Ledger</a>
            <a href="#security" className="hover:text-white">Security</a>
          </nav>
          <div className="flex items-center gap-2">
            <ButtonLink href="/login" variant="secondary" size="sm" className="border-transparent bg-white/15 text-white hover:bg-white/25">
              Sign in
            </ButtonLink>
            <ButtonLink href="/register" size="sm" className="bg-white text-ink hover:bg-white/90">
              Get started
            </ButtonLink>
          </div>
        </div>

        <div className="mx-auto grid w-full max-w-[1200px] gap-12 px-4 pb-20 pt-10 sm:px-6 sm:pb-28 sm:pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:px-8">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[12px] font-medium text-white/90">
              <Sparkles size={14} aria-hidden="true" />
              Personal finance with real accounting
            </p>
            <h1 className="mt-5 text-[38px] font-extrabold leading-[1.05] text-white sm:text-[52px] lg:text-[56px]">
              Build a better
              <br />
              budget.
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/85 sm:text-base">
              Plan every rupee, stay ahead of bills and reach your goals. Ledgerly keeps a proper
              double-entry ledger behind a beautifully simple dashboard, so every balance you see
              can be traced to the transaction that created it.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink href="/register" size="lg" className="bg-ink text-white hover:bg-ink/85">
                Create your free account
                <ArrowRight size={17} aria-hidden="true" />
              </ButtonLink>
              <ButtonLink href="/login" size="lg" variant="secondary" className="border-transparent bg-white text-ink hover:bg-white/90">
                I already have an account
              </ButtonLink>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[12.5px] text-white/80">
              {["No bank connection required", "Multi-currency ready", "CSV import & export"].map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <Check size={14} aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            <div className="mt-7">
              <InstallApp compact />
            </div>
          </div>

          <div className="relative">
            <div className="absolute -inset-4 rounded-[40px] bg-white/5 blur-2xl" aria-hidden="true" />
            <div className="glass-strong relative rounded-[32px] p-3 shadow-float sm:p-4">
              <div className="rounded-[24px] bg-white p-4 sm:p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                      July plan
                    </p>
                    <p className="mt-1 text-[13px] text-muted">On track this month</p>
                  </div>
                  <span className="rounded-full bg-positive-soft px-2.5 py-1 text-[11px] font-semibold text-positive">
                    72% used
                  </span>
                </div>
                <p className="mt-3 text-[28px] font-extrabold tracking-tight text-ink sm:text-[32px]">
                  {formatMoney(DEMO.spent, "USD")}
                  <span className="ml-1 text-lg font-semibold text-faint">
                    / {formatMoney(DEMO.budget, "USD")}
                  </span>
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  {[
                    { label: "Home & Utilities", value: "2,480 / 3,100", pct: 80 },
                    { label: "Food & Dining", value: "624 / 900", pct: 69 },
                    { label: "Travel", value: "386 / 650", pct: 59 },
                    { label: "Lifestyle", value: "410 / 500", pct: 82 },
                  ].map((card) => (
                    <div key={card.label} className="rounded-2xl border border-line bg-canvas/60 p-3">
                      <p className="truncate text-[11px] font-semibold text-muted">{card.label}</p>
                      <p className="tabular mt-1 text-[13px] font-bold text-ink">{card.value}</p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
                        <div className="h-full rounded-full bg-sky" style={{ width: `${card.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-end justify-between gap-3 rounded-2xl bg-ink p-3.5 text-white">
                  <div>
                    <p className="text-[11px] text-white/60">Emergency fund</p>
                    <p className="text-base font-bold">
                      {formatMoney(DEMO.goals, "USD")}
                      <span className="ml-1 text-[12px] font-medium text-white/60">
                        of {formatMoney(DEMO.target, "USD")}
                      </span>
                    </p>
                  </div>
                  <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold">
                    68% saved
                  </span>
                </div>
              </div>
            </div>
            <p className="mt-3 text-center text-[11px] text-white/60">
              Illustrative preview with sample figures — not your data.
            </p>
          </div>
        </div>
      </header>

      <section id="features" className="mx-auto w-full max-w-[1200px] px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky">Everything in one place</p>
          <h2 className="mt-3 text-3xl font-extrabold text-ink sm:text-4xl">
            A complete picture of your money
          </h2>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            Accounts, transactions, budgets, goals, bills, subscriptions and loans — connected by a
            single financial engine instead of a dozen disconnected screens.
          </p>
        </div>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <li key={feature.title} className="rounded-card border border-line bg-white p-6 shadow-card">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-soft text-navy">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-[17px] font-bold text-ink">{feature.title}</h3>
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{feature.body}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <section id="engine" className="bg-canvas py-16 sm:py-24">
        <div className="mx-auto grid w-full max-w-[1200px] gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky">The financial engine</p>
            <h2 className="mt-3 text-3xl font-extrabold text-ink sm:text-4xl">
              Correct by construction
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Most finance apps store a number and hope it stays right. Ledgerly posts every
              transaction as a balanced journal entry: debits equal credits, always, checked in the
              database before the write.
            </p>
            <ul className="mt-6 space-y-3 text-[13.5px] text-ink">
              {[
                "Money stored as integer minor units — never floating point",
                "Opening balances posted once, through equity",
                "Transfers move money without inflating income or spending",
                "Edits reverse and repost, so history is never rewritten silently",
                "Cross-currency entries balance per currency via clearing accounts",
                "Idempotency keys make retries safe",
              ].map((item) => (
                <li key={item} className="flex gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-positive-soft text-positive">
                    <Check size={12} aria-hidden="true" />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-card border border-line bg-white p-6 shadow-card">
            <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-muted">
              Example posting
            </p>
            <p className="mt-2 text-[15px] font-bold text-ink">Groceries — Rs 500 from cash</p>
            <table className="mt-4 w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-[11px] uppercase tracking-wide text-muted">
                  <th className="pb-2 font-semibold">Account</th>
                  <th className="pb-2 text-right font-semibold">Debit</th>
                  <th className="pb-2 text-right font-semibold">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                <tr>
                  <td className="py-2.5">Food &amp; Dining</td>
                  <td className="tabular py-2.5 text-right font-semibold">500.00</td>
                  <td className="tabular py-2.5 text-right text-faint">—</td>
                </tr>
                <tr>
                  <td className="py-2.5">Cash</td>
                  <td className="tabular py-2.5 text-right text-faint">—</td>
                  <td className="tabular py-2.5 text-right font-semibold">500.00</td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="border-t border-line text-[12px] font-semibold">
                  <td className="pt-2.5 text-muted">Balanced</td>
                  <td className="tabular pt-2.5 text-right">500.00</td>
                  <td className="tabular pt-2.5 text-right">500.00</td>
                </tr>
              </tfoot>
            </table>
            <p className="mt-4 rounded-xl bg-sky-soft px-3 py-2 text-[12px] text-navy">
              A test asserts this for every entry, so an unbalanced write is impossible.
            </p>
          </div>
        </div>
      </section>

      <section id="security" className="mx-auto w-full max-w-[1200px] px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky">Security &amp; privacy</p>
            <h2 className="mt-3 text-3xl font-extrabold text-ink sm:text-4xl">
              Your finances are nobody else&apos;s business
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Every query is scoped to the signed-in account. Receipts live outside the public
              folder and are streamed only to their owner. Passwords use scrypt; sessions are
              httpOnly and revocable.
            </p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {[
              { icon: Lock, title: "Hashed credentials", body: "scrypt with per-password salt and tuned work factors." },
              { icon: ShieldCheck, title: "Ownership enforced", body: "Database queries scope by user id, and tests prove isolation." },
              { icon: Receipt, title: "Private receipts", body: "5 MB limit, type checked, random filenames, authenticated download." },
              { icon: Landmark, title: "Audited changes", body: "Sensitive actions are written to an audit log." },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="rounded-2xl border border-line bg-white p-4">
                  <Icon size={18} className="text-navy" aria-hidden="true" />
                  <p className="mt-2 text-[14px] font-bold text-ink">{item.title}</p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{item.body}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="mx-auto w-full max-w-[1200px] px-4 pb-20 sm:px-6 lg:px-8">
        <div className="hero-gradient rounded-[32px] px-6 py-12 text-center text-white sm:px-12 sm:py-16">
          <h2 className="text-3xl font-extrabold sm:text-4xl">Start with the numbers you trust</h2>
          <p className="mx-auto mt-3 max-w-xl text-[14.5px] text-white/85">
            Create an account, add your first balance, and record a transaction in under two minutes.
            No bank credentials, no spreadsheets.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/register" size="lg" className="bg-white text-ink hover:bg-white/90">
              Create your account
            </ButtonLink>
            <ButtonLink href="/login" size="lg" className="border border-white/40 bg-white/10 text-white hover:bg-white/20">
              Sign in
            </ButtonLink>
          </div>
        </div>
      </section>

      <footer className="border-t border-line bg-white py-8">
        <div className="mx-auto flex w-full max-w-[1200px] flex-col items-center justify-between gap-3 px-4 text-[12.5px] text-muted sm:flex-row sm:px-6 lg:px-8">
          <p>© {new Date().getFullYear()} Ledgerly. A personal finance demonstration product.</p>
          <p>Built with Next.js, TypeScript and a double-entry ledger.</p>
        </div>
      </footer>
    </div>
  );
}
