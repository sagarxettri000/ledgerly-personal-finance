import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getAnalytics } from "@/server/services/reports";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { Badge, Card, EmptyState, PageHeader, Progress, SectionHeading, Stat } from "@/components/ui";
import { CashflowChart, CategoryDonut, NetWorthChart, SavingsTrend } from "@/components/charts";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  const user = await requireUser();
  const db = await getDb();
  const data = await getAnalytics(db, user.userId, user.timezone);
  const totalIncome = data.monthlySeries.reduce((sum, point) => sum + point.incomeMinor, 0);
  const totalExpense = data.monthlySeries.reduce((sum, point) => sum + point.expenseMinor, 0);
  const hasData = totalIncome > 0 || totalExpense > 0;

  return (
    <div>
      <PageHeader
        eyebrow="Insights"
        title="Analytics & reports"
        description={`Every figure below is derived from posted journal entries and shown in ${data.baseCurrency}. Months are calendar months in your timezone.`}
      />

      <Card className="mb-6">
        <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Income (12 months)" value={formatMoney(totalIncome, data.baseCurrency)} tone="positive" />
          <Stat label="Spending (12 months)" value={formatMoney(totalExpense, data.baseCurrency)} />
          <Stat
            label="Average monthly spend"
            value={formatMoney(data.averageMonthlyExpenseMinor, data.baseCurrency)}
            hint="Across months with activity"
          />
          <Stat
            label="Savings rate"
            value={`${Math.round(data.savingsRate)}%`}
            tone={data.savingsRate < 0 ? "danger" : "positive"}
            hint="Income kept after expenses"
          />
        </dl>
      </Card>

      {!hasData ? (
        <EmptyState
          title="No activity to report yet"
          description="Record income and expenses to unlock cash flow, category and net-worth reports."
        />
      ) : (
        <div className="space-y-6">
          <Card>
            <SectionHeading
              title="Income vs spending"
              subtitle="Last 12 months"
              action={
                <div className="flex gap-3 text-[11px] font-medium text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-navy" aria-hidden="true" /> Income
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-sky" aria-hidden="true" /> Spending
                  </span>
                </div>
              }
            />
            <div className="mt-4">
              <CashflowChart data={data.monthlySeries} currency={data.baseCurrency} height={280} />
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <caption className="sr-only">Monthly income, spending and net cash flow</caption>
                <thead>
                  <tr className="border-b border-line text-[10.5px] uppercase tracking-wide text-muted">
                    <th scope="col" className="py-2 font-semibold">Month</th>
                    <th scope="col" className="py-2 text-right font-semibold">Income</th>
                    <th scope="col" className="py-2 text-right font-semibold">Spending</th>
                    <th scope="col" className="py-2 text-right font-semibold">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {[...data.monthlySeries].reverse().map((point) => (
                    <tr key={point.month}>
                      <td className="py-2">{point.label} {point.month.slice(0, 4)}</td>
                      <td className="tabular py-2 text-right text-positive">
                        {formatMoney(point.incomeMinor, data.baseCurrency)}
                      </td>
                      <td className="tabular py-2 text-right">
                        {formatMoney(point.expenseMinor, data.baseCurrency)}
                      </td>
                      <td className={`tabular py-2 text-right font-semibold ${point.netMinor < 0 ? "text-danger" : "text-ink"}`}>
                        {formatMoney(point.netMinor, data.baseCurrency, { signed: true })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <SectionHeading title="Where the money went" subtitle="This month by category" />
              <div className="mt-4">
                <CategoryDonut data={data.categoryBreakdown} currency={data.baseCurrency} />
              </div>
            </Card>

            <Card>
              <SectionHeading title="Net worth trend" subtitle="Month-end balances, valued at latest rates" />
              <div className="mt-3">
                <NetWorthChart data={data.netWorthHistory} currency={data.baseCurrency} height={230} />
              </div>
              {data.netWorth.missingRates.length > 0 ? (
                <p className="mt-2 rounded-lg bg-warning-soft px-2.5 py-2 text-[11.5px] text-warning">
                  Missing rates for {data.netWorth.missingRates.join(", ")} — excluded rather than guessed.
                </p>
              ) : null}
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <SectionHeading title="Savings trend" subtitle="Cumulative goal contributions" />
              <div className="mt-3">
                <SavingsTrend data={data.savingsTrend} currency={data.baseCurrency} />
              </div>
              <p className="mt-2 text-[11px] text-faint">
                Goal contributions are a plan; they do not move account balances.
              </p>
            </Card>

            <Card>
              <SectionHeading title="Top merchants" subtitle="This month" />
              {data.topMerchants.length === 0 ? (
                <p className="mt-3 text-[12.5px] text-muted">No expenses recorded this month.</p>
              ) : (
                <ul className="mt-3 divide-y divide-line/70">
                  {data.topMerchants.map((merchant) => (
                    <li key={merchant.merchant} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                      <span className="min-w-0 truncate text-ink">{merchant.merchant}</span>
                      <span className="shrink-0 text-right">
                        <span className="tabular block font-semibold text-ink">
                          {formatMoney(merchant.totalMinor, data.baseCurrency)}
                        </span>
                        <span className="block text-[10.5px] text-faint">
                          {merchant.count} transaction{merchant.count === 1 ? "" : "s"}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card>
            <SectionHeading title="Budget performance" subtitle="Current and recent budgets" />
            {data.budgets.length === 0 ? (
              <p className="mt-3 text-[12.5px] text-muted">No budgets to report yet.</p>
            ) : (
              <ul className="mt-3 space-y-4">
                {data.budgets.map((budget) => (
                  <li key={budget.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                      <span className="flex items-center gap-2">
                        <span className="font-semibold text-ink">{budget.name}</span>
                        <Badge tone={budget.percentUsed >= 100 ? "danger" : budget.percentUsed >= 80 ? "warning" : "positive"}>
                          {Math.round(budget.percentUsed)}% used
                        </Badge>
                      </span>
                      <span className="tabular text-muted">
                        {formatMoney(budget.spentMinor, budget.currency)} /{" "}
                        {formatMoney(budget.allocatedMinor, budget.currency)} ·{" "}
                        {formatDate(budget.startDate)} – {formatDate(budget.endDate)}
                      </span>
                    </div>
                    <Progress
                      value={budget.percentUsed}
                      tone={budget.percentUsed >= 100 ? "danger" : budget.percentUsed >= 80 ? "warning" : "sky"}
                      label={`${budget.name} used`}
                      className="mt-1.5"
                    />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <SectionHeading title="Debt report" subtitle="Outstanding balances and projected payoff" />
            {data.debtReport.length === 0 ? (
              <p className="mt-3 text-[12.5px] text-muted">No debts tracked.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-[12.5px]">
                  <caption className="sr-only">Debts and projected payoff dates</caption>
                  <thead>
                    <tr className="border-b border-line text-[10.5px] uppercase tracking-wide text-muted">
                      <th scope="col" className="py-2 font-semibold">Debt</th>
                      <th scope="col" className="py-2 text-right font-semibold">Outstanding</th>
                      <th scope="col" className="py-2 text-right font-semibold">APR</th>
                      <th scope="col" className="py-2 text-right font-semibold">Monthly</th>
                      <th scope="col" className="py-2 text-right font-semibold">Projected payoff</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {data.debtReport.map((debt) => (
                      <tr key={debt.id}>
                        <td className="py-2 font-medium text-ink">{debt.name}</td>
                        <td className="tabular py-2 text-right">
                          {formatMoney(debt.outstandingMinor, data.baseCurrency)}
                        </td>
                        <td className="tabular py-2 text-right">{(debt.interestRateBps / 100).toFixed(2)}%</td>
                        <td className="tabular py-2 text-right">
                          {formatMoney(debt.monthlyPaymentMinor, data.baseCurrency)}
                        </td>
                        <td className="py-2 text-right">
                          {debt.projectedPayoff ? formatDate(debt.projectedPayoff) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <p className="pb-2 text-[11px] leading-relaxed text-faint">
            Net-worth history converts each month&apos;s balances at the latest known rate, so it is
            indicative rather than a historical FX valuation. Debt payoff dates are projections.
          </p>
        </div>
      )}
    </div>
  );
}
