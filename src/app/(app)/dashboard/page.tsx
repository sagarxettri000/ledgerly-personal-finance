import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Landmark,
  Plus,
  Receipt,
  Target,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getDashboard } from "@/server/services/reports";
import { listCategories } from "@/server/services/users";
import { listAccounts } from "@/server/services/accounts";
import { syncNotifications } from "@/server/services/notifications";
import { daysBetween, formatDate, relativeDayLabel } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { Badge, ButtonLink, Card, EmptyState, Progress, SectionHeading } from "@/components/ui";
import { Modal } from "@/components/modal";
import { CategoryIcon } from "@/components/icons";
import { CashflowChart } from "@/components/charts";
import { TransactionForm } from "@/components/transaction-form";
import { createTransactionAction } from "@/server/actions/finance";
import { createGoalAction } from "@/server/actions/planning";
import { FormShell } from "@/components/form";
import { Field, Input, Select } from "@/components/ui";

export const metadata: Metadata = { title: "Overview" };

const GOAL_COLORS = ["#399ED8", "#30568A", "#2F8F5B", "#C98A3C", "#B0578D"];

export default async function DashboardPage() {
  const user = await requireUser();
  const db = await getDb();
  const data = await getDashboard(db, user.userId, user.timezone);
  await syncNotifications(db, user.userId, data.today, data.baseCurrency);

  const [accountRows, categoryRows] = await Promise.all([
    listAccounts(db, user.userId),
    listCategories(db, user.userId),
  ]);
  const accounts = accountRows.filter((row) => !row.archivedAt);
  const categories = categoryRows.filter((row) => !row.archivedAt);
  const daysLeft = Math.max(0, daysBetween(data.today, data.monthEnd));
  const budget = data.budgets.find(
    (row) => data.today >= row.startDate && data.today <= row.endDate,
  ) ?? data.budgets[0];
  const tiles = budget?.allocations.slice(0, 4) ?? [];
  const topGoal = data.goals.find((goal) => goal.status === "active") ?? data.goals[0];
  const nextBills = [...data.billSummary.overdue, ...data.billSummary.upcoming].slice(0, 3);
  const spentPct = budget ? Math.min(100, budget.percentUsed) : 0;

  return (
    <div className="space-y-6">
      <section className="hero-gradient -mx-4 -mt-6 rounded-b-[32px] px-4 pb-8 pt-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="mx-auto max-w-[1200px]">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-xl">
              <p className="text-[12.5px] font-medium text-white/75">
                Plan every rupee, stay ahead of bills, and reach your goals
              </p>
              <h1 className="mt-2 text-[32px] font-extrabold leading-[1.05] text-white sm:text-[42px]">
                {data.hasData ? "Build a Better Budget!" : `Welcome, ${user.displayName.split(" ")[0]}`}
              </h1>
              <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-white/80">
                {data.hasData
                  ? `Here's ${data.monthName} at a glance. All amounts are in ${data.baseCurrency}.`
                  : "Start by adding an account and recording your first transaction. Your dashboard fills in from there."}
              </p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Modal
                  title="Add a transaction"
                  description="Record income, spending, a transfer or a correction."
                  wide
                  trigger={
                    <span className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-white transition-colors hover:bg-ink/85">
                      <Plus size={16} aria-hidden="true" />
                      Add transaction
                    </span>
                  }
                >
                  <TransactionForm
                    action={createTransactionAction}
                    accounts={accounts.map((account) => ({
                      id: account.id,
                      name: account.name,
                      currency: account.currency,
                      classification: account.classification,
                    }))}
                    categories={categories.map((category) => ({
                      id: category.id,
                      name: category.name,
                      kind: category.kind as "income" | "expense",
                    }))}
                    today={data.today}
                  />
                </Modal>

                <Modal
                  title="Add a savings goal"
                  description="Name the goal, set the target and we'll work out the monthly pace."
                  trigger={
                    <span className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-ink transition-colors hover:bg-white/90">
                      <Target size={16} aria-hidden="true" />
                      Add savings goal
                    </span>
                  }
                >
                  <FormShell action={createGoalAction} submitLabel="Create goal">
                    <Field label="Goal name" htmlFor="goal-name">
                      <Input id="goal-name" name="name" required placeholder="Emergency fund" />
                    </Field>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label={`Target amount (${data.baseCurrency})`} htmlFor="goal-target">
                        <Input id="goal-target" name="target" inputMode="decimal" required placeholder="10000.00" />
                      </Field>
                      <Field label="Target date (optional)" htmlFor="goal-date">
                        <Input id="goal-date" name="targetDate" type="date" />
                      </Field>
                    </div>
                    <Field label="Linked account (optional)" htmlFor="goal-account" hint="Which account holds this money? Progress itself comes from contributions.">
                      <Select id="goal-account" name="linkedAccountId" defaultValue="">
                        <option value="">No linked account</option>
                        {accounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name} ({account.currency})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Colour" htmlFor="goal-color">
                      <Select id="goal-color" name="color" defaultValue={GOAL_COLORS[0]}>
                        {GOAL_COLORS.map((color) => (
                          <option key={color} value={color}>
                            {color}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </FormShell>
                </Modal>
              </div>
            </div>

            <div className="w-full max-w-sm shrink-0">
              <div className="glass rounded-[26px] p-5 text-white shadow-float">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-white/70">
                  <span>{data.monthName.replace(/\s\d{4}$/, "")} plan</span>
                  <span>{daysLeft} days left</span>
                </div>
                {budget ? (
                  <>
                    <div className="mt-3 flex items-end justify-between">
                      <p className="text-[30px] font-extrabold leading-none tracking-tight">
                        {formatMoney(budget.spentMinor, data.baseCurrency)}
                        <span className="ml-1 text-base font-semibold text-white/60">
                          / {formatMoney(budget.allocatedMinor, data.baseCurrency)}
                        </span>
                      </p>
                      <span className="text-[26px] font-extrabold leading-none">
                        {Math.round(budget.percentUsed)}%
                      </span>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/25">
                      <div
                        className="h-full rounded-full bg-white"
                        style={{ width: `${spentPct}%` }}
                        aria-hidden="true"
                      />
                    </div>
                    <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11.5px] font-medium">
                      <TrendingUp size={13} aria-hidden="true" />
                      {budget.percentUsed >= 100
                        ? "Over budget this period"
                        : budget.percentUsed >= 80
                          ? "Close to the limit"
                          : "On track this period"}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-3 text-[30px] font-extrabold leading-none tracking-tight">
                      {formatMoney(data.netWorth.netMinor, data.baseCurrency)}
                    </p>
                    <p className="mt-1 text-[12px] text-white/70">Net worth across your accounts</p>
                    <Link
                      href="/budgets"
                      className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-[12px] font-semibold text-ink"
                    >
                      Create a budget
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {tiles.length > 0 ? (
              tiles.map((tile) => {
                const available = tile.remainingMinor;
                const over = available < 0;
                return (
                  <div key={tile.id} className="rounded-[22px] bg-white p-4 shadow-card">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[12.5px] font-semibold text-ink">{tile.categoryName}</p>
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-full"
                        style={{ backgroundColor: `${tile.color}1a`, color: tile.color }}
                      >
                        <Wallet size={15} aria-hidden="true" />
                      </span>
                    </div>
                    <p className="tabular mt-3 text-[19px] font-extrabold tracking-tight text-ink">
                      {formatMoney(tile.spentMinor, data.baseCurrency)}
                      <span className="text-[12px] font-semibold text-faint">
                        {" "}
                        / {formatMoney(tile.effectiveAllocatedMinor, data.baseCurrency)}
                      </span>
                    </p>
                    <p
                      className={`mt-1.5 text-[11.5px] ${over ? "text-danger" : "text-positive"}`}
                    >
                      {over
                        ? `${formatMoney(Math.abs(available), data.baseCurrency)} over budget`
                        : `${formatMoney(available, data.baseCurrency)} available`}
                    </p>
                    <Progress
                      value={tile.percentUsed}
                      tone={over ? "danger" : tile.percentUsed >= 80 ? "warning" : "sky"}
                      label={`${tile.categoryName} budget used`}
                      className="mt-2.5"
                    />
                  </div>
                );
              })
            ) : (
              <div className="rounded-[22px] bg-white/95 p-4 shadow-card sm:col-span-2 xl:col-span-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-semibold text-ink">No budget for this period yet</p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      Give every category a limit and this row becomes your monthly control panel.
                    </p>
                  </div>
                  <ButtonLink href="/budgets" size="sm" variant="secondary">
                    Create a budget
                  </ButtonLink>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <SectionHeading
            title="Cash flow"
            subtitle={`Income and spending over the last 12 months · ${data.baseCurrency}`}
            action={
              <ButtonLink href="/analytics" variant="secondary" size="sm">
                Yearly
                <ArrowUpRight size={14} aria-hidden="true" />
              </ButtonLink>
            }
          />
          <div className="mt-3 flex flex-wrap gap-6">
            <div>
              <p className="text-[11.5px] font-medium text-muted">Spent in {data.monthName.split(" ")[0]}</p>
              <p className="tabular mt-0.5 text-2xl font-extrabold text-ink">
                {formatMoney(data.expenseMinor, data.baseCurrency)}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] font-medium text-muted">Income</p>
              <p className="tabular mt-0.5 text-2xl font-extrabold text-positive">
                {formatMoney(data.incomeMinor, data.baseCurrency)}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] font-medium text-muted">Net</p>
              <p
                className={`tabular mt-0.5 text-2xl font-extrabold ${
                  data.netMinor < 0 ? "text-danger" : "text-ink"
                }`}
              >
                {formatMoney(data.netMinor, data.baseCurrency, { signed: true })}
              </p>
            </div>
          </div>
          <div className="mt-4">
            <CashflowChart data={data.monthlySeries} currency={data.baseCurrency} />
          </div>
        </Card>

        <div className="space-y-5">
          <Card>
            <SectionHeading
              title="Net worth"
              action={
                <Link href="/accounts" className="text-[12px] font-semibold text-navy hover:underline">
                  Accounts
                </Link>
              }
            />
            <p className="tabular mt-2 text-[30px] font-extrabold tracking-tight text-ink">
              {formatMoney(data.netWorth.netMinor, data.baseCurrency)}
            </p>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
              <span>
                Assets <strong className="font-semibold text-ink">{formatMoney(data.netWorth.assetsMinor, data.baseCurrency)}</strong>
              </span>
              <span>
                Owed <strong className="font-semibold text-ink">{formatMoney(data.netWorth.liabilitiesMinor, data.baseCurrency)}</strong>
              </span>
            </div>
            {data.netWorth.missingRates.length > 0 ? (
              <p className="mt-3 rounded-lg bg-warning-soft px-2.5 py-2 text-[11.5px] text-warning">
                No exchange rate for {data.netWorth.missingRates.join(", ")}. Those balances are
                excluded rather than guessed.
              </p>
            ) : null}
            <ul className="mt-4 space-y-2.5">
              {data.accounts
                .filter((account) => !account.archivedAt)
                .slice(0, 4)
                .map((account) => (
                  <li key={account.id} className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-canvas text-navy">
                        <Landmark size={14} aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] font-semibold text-ink">
                          {account.name}
                        </span>
                        <span className="block text-[11px] text-muted">
                          {account.typeLabel} · {account.currency}
                        </span>
                      </span>
                    </span>
                    <span className="tabular shrink-0 text-[12.5px] font-semibold text-ink">
                      {formatMoney(account.balanceMinor, account.currency)}
                    </span>
                  </li>
                ))}
              {data.accounts.length === 0 ? (
                <li className="text-[12.5px] text-muted">No accounts yet.</li>
              ) : null}
            </ul>
          </Card>

          <Card>
            <SectionHeading
              title="Savings progress"
              action={
                <Link href="/goals" className="text-[12px] font-semibold text-navy hover:underline">
                  Manage
                </Link>
              }
            />
            {topGoal ? (
              <>
                <p className="tabular mt-2 text-[26px] font-extrabold tracking-tight text-ink">
                  {formatMoney(topGoal.savedMinor, topGoal.currency)}
                  <span className="text-[13px] font-semibold text-faint">
                    {" "}
                    / {formatMoney(topGoal.targetMinor, topGoal.currency)}
                  </span>
                </p>
                <p className="mt-0.5 truncate text-[12px] text-muted">{topGoal.name}</p>
                <Progress
                  value={topGoal.percentComplete}
                  tone="positive"
                  label={`${topGoal.name} progress`}
                  className="mt-3"
                />
                <div className="mt-2 flex items-center justify-between text-[11.5px] text-muted">
                  <span>{Math.round(topGoal.percentComplete)}% saved</span>
                  {topGoal.requiredPerMonthMinor ? (
                    <span>
                      {formatMoney(topGoal.requiredPerMonthMinor, topGoal.currency)}/mo needed
                    </span>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
                Set a target and track contributions. Goal progress is a plan, not a bank balance —
                we keep those separate on purpose.
              </p>
            )}
          </Card>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <SectionHeading
            title="Recent transactions"
            subtitle={data.monthName}
            action={
              <Link href="/transactions" className="text-[12px] font-semibold text-navy hover:underline">
                View all
              </Link>
            }
          />
          {data.recent.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={<Receipt size={20} />}
                title="No transactions yet"
                description="Record your first expense or income and it will show up here, balanced in the ledger."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-line/70">
              {data.recent.map((txn) => {
                const incoming = txn.type === "income" || txn.type === "refund";
                return (
                  <li key={txn.id}>
                    <Link
                      href={`/transactions/${txn.id}`}
                      className="flex items-center gap-3 py-3 transition-colors hover:bg-canvas/60"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                          incoming ? "bg-positive-soft text-positive" : "bg-sky-soft text-navy"
                        }`}
                      >
                        {incoming ? (
                          <ArrowDownLeft size={16} aria-hidden="true" />
                        ) : (
                          <ArrowUpRight size={16} aria-hidden="true" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink">
                          {txn.description}
                        </span>
                        <span className="block truncate text-[11.5px] text-muted">
                          {formatDate(txn.occurredOn)}
                          {txn.categoryName ? ` · ${txn.categoryName}` : ""}
                          {txn.accountName ? ` · ${txn.accountName}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span
                          className={`tabular block text-[13px] font-semibold ${
                            txn.type === "transfer"
                              ? "text-muted"
                              : incoming
                                ? "text-positive"
                                : "text-ink"
                          }`}
                        >
                          {txn.type === "transfer" ? "" : incoming ? "+" : "−"}
                          {formatMoney(txn.amountMinor, txn.currency, { symbol: true })}
                        </span>
                        {txn.currency !== data.baseCurrency ? (
                          <span className="tabular block text-[10.5px] text-faint">
                            ≈ {formatMoney(txn.baseAmountMinor, data.baseCurrency)}
                          </span>
                        ) : null}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <SectionHeading
            title="Upcoming bills"
            action={
              <Link href="/bills" className="text-[12px] font-semibold text-navy hover:underline">
                Calendar
              </Link>
            }
          />
          {nextBills.length === 0 ? (
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
              No bills scheduled. Add rent, utilities or a phone plan and we&apos;ll remind you
              before each due date.
            </p>
          ) : (
            <ul className="mt-3 space-y-2.5">
              {nextBills.map((bill) => {
                const relative = relativeDayLabel(bill.dueDate, data.today);
                return (
                  <li
                    key={bill.id}
                    className="flex items-center gap-3 rounded-2xl border border-line/80 bg-canvas/40 px-3 py-2.5"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-navy shadow-sm">
                      <CalendarDays size={16} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-semibold text-ink">
                        {bill.name}
                      </span>
                      <span className="block text-[11px] text-muted">{relative.label}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="tabular block text-[12.5px] font-semibold text-ink">
                        {formatMoney(bill.amountMinor, bill.currency)}
                      </span>
                      {bill.effectiveStatus === "overdue" ? (
                        <Badge tone="danger" className="mt-1">
                          Overdue
                        </Badge>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-4 rounded-2xl bg-ink px-3.5 py-3 text-white">
            <p className="text-[11px] text-white/60">Subscriptions</p>
            <p className="tabular text-[15px] font-bold">
              {formatMoney(data.subscriptions.monthlyTotalMinor, data.subscriptions.currency)}
              <span className="ml-1 text-[11px] font-medium text-white/60">/ month</span>
            </p>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <SectionHeading title="Spending by category" subtitle={data.monthName} />
          {data.categoryBreakdown.length === 0 ? (
            <p className="mt-3 text-[12.5px] text-muted">No spending recorded this month yet.</p>
          ) : (
            <ul className="mt-3 space-y-2.5">
              {data.categoryBreakdown.slice(0, 5).map((row) => (
                <li key={row.categoryId} className="flex items-center gap-2.5">
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-full"
                    style={{ backgroundColor: `${row.color}1a`, color: row.color }}
                  >
                    <Wallet size={13} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-semibold text-ink">
                      {row.name}
                    </span>
                    <Progress
                      value={
                        data.expenseMinor > 0 ? (row.totalMinor / data.expenseMinor) * 100 : 0
                      }
                      className="mt-1"
                      label={`${row.name} share of spending`}
                    />
                  </span>
                  <span className="tabular shrink-0 text-[12px] font-semibold text-ink">
                    {formatMoney(row.totalMinor, data.baseCurrency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <SectionHeading title="Goals" action={<Link href="/goals" className="text-[12px] font-semibold text-navy hover:underline">All goals</Link>} />
          <p className="tabular mt-2 text-[26px] font-extrabold text-ink">
            {formatMoney(data.goalSummary.savedMinor, data.baseCurrency)}
            <span className="text-[13px] font-semibold text-faint">
              {" "}
              / {formatMoney(data.goalSummary.targetMinor, data.baseCurrency)}
            </span>
          </p>
          <Progress value={data.goalSummary.percent} tone="positive" className="mt-3" label="Overall goal progress" />
          <p className="mt-2 text-[11.5px] text-muted">
            {data.goalSummary.activeCount} active goal{data.goalSummary.activeCount === 1 ? "" : "s"} ·{" "}
            {Math.round(data.goalSummary.percent)}% funded
          </p>
        </Card>

        <Card>
          <SectionHeading title="This month" subtitle="Cash flow summary" />
          <dl className="mt-3 space-y-2.5 text-[12.5px]">
            <div className="flex items-center justify-between">
              <dt className="text-muted">Income</dt>
              <dd className="tabular font-semibold text-positive">
                {formatMoney(data.incomeMinor, data.baseCurrency)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Expenses</dt>
              <dd className="tabular font-semibold text-ink">
                {formatMoney(data.expenseMinor, data.baseCurrency)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Net cash flow</dt>
              <dd className={`tabular font-semibold ${data.netMinor < 0 ? "text-danger" : "text-positive"}`}>
                {formatMoney(data.netMinor, data.baseCurrency, { signed: true })}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Transfers</dt>
              <dd className="tabular font-semibold text-muted">
                {formatMoney(data.transferMinor, data.baseCurrency)}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-faint">
            Transfers are excluded from income and spending. Totals use {data.baseCurrency}.
          </p>
        </Card>
      </div>

      {data.hasData ? (
        <p className="flex items-center justify-center gap-1.5 pb-2 text-center text-[11px] text-faint">
          <CategoryIcon name="landmark" size={12} />
          Balances are derived from posted journal entries. Figures updated{" "}
          {formatDate(data.today)}.
        </p>
      ) : null}
    </div>
  );
}
