import type { Metadata } from "next";
import { Archive, Plus, Wallet } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { budgetCategoryOptions, listBudgets } from "@/server/services/budgets";
import { todayIn } from "@/lib/dates";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  Badge,
  Card,
  EmptyState,
  PageHeader,
  Progress,
  SectionHeading,
  Stat,
} from "@/components/ui";
import { Modal } from "@/components/modal";
import { FormShell } from "@/components/form";
import { BudgetForm } from "@/components/budget-form";
import { archiveBudgetAction, createBudgetAction } from "@/server/actions/planning";

export const metadata: Metadata = { title: "Budgets" };

const PERIOD_LABEL: Record<string, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly",
  custom: "Custom",
};

export default async function BudgetsPage() {
  const user = await requireUser();
  const db = await getDb();
  const today = todayIn(user.timezone);
  const [budgets, categories] = await Promise.all([
    listBudgets(db, user.userId, today),
    budgetCategoryOptions(db, user.userId),
  ]);

  const current = budgets.filter((budget) => today >= budget.startDate && today <= budget.endDate);
  const others = budgets.filter((budget) => !current.includes(budget));
  const totals = current.reduce(
    (acc, budget) => ({
      allocated: acc.allocated + budget.allocatedMinor,
      spent: acc.spent + budget.spentMinor,
    }),
    { allocated: 0, spent: 0 },
  );
  const usedPct = totals.allocated > 0 ? (totals.spent / totals.allocated) * 100 : 0;

  const createButton = (
    <Modal
      title="Create a budget"
      description="Set limits per category. Spending comes from posted expense entries."
      wide
      trigger={
        <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-white hover:bg-ink/85">
          <Plus size={15} aria-hidden="true" />
          New budget
        </span>
      }
    >
      <BudgetForm
        action={createBudgetAction}
        categories={categories}
        currency={user.baseCurrency}
        today={today}
      />
    </Modal>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Planning"
        title="Budgets"
        description="Budgets run on calendar periods in your timezone and read spending directly from the ledger — refunds reduce spending automatically."
        actions={createButton}
      />

      <Card className="mb-6">
        <dl className="grid gap-5 sm:grid-cols-3">
          <Stat label="Budgeted now" value={formatMoney(totals.allocated, user.baseCurrency)} />
          <Stat label="Spent" value={formatMoney(totals.spent, user.baseCurrency)} />
          <Stat
            label="Remaining"
            value={formatMoney(totals.allocated - totals.spent, user.baseCurrency)}
            tone={totals.allocated - totals.spent < 0 ? "danger" : "positive"}
            hint={`${Math.round(usedPct)}% of current budgets used`}
          />
        </dl>
        <Progress
          value={usedPct}
          tone={usedPct >= 100 ? "danger" : usedPct >= 80 ? "warning" : "sky"}
          label="Budget utilisation"
          className="mt-5"
        />
      </Card>

      {budgets.length === 0 ? (
        <EmptyState
          icon={<Wallet size={20} />}
          title="No budgets yet"
          description="Create a monthly budget with limits for food, housing, transport and anything else you want to control."
          action={createButton}
        />
      ) : (
        <div className="space-y-8">
          {[
            { title: "Active periods", items: current },
            { title: "Scheduled & past", items: others },
          ].map((group) =>
            group.items.length === 0 ? null : (
              <section key={group.title}>
                <SectionHeading title={group.title} className="mb-3" />
                <ul className="grid gap-4 lg:grid-cols-2">
                  {group.items.map((budget) => {
                    const over = budget.remainingMinor < 0;
                    return (
                      <li key={budget.id}>
                        <Card>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-[16px] font-bold text-ink">{budget.name}</h3>
                                <Badge tone="sky">{PERIOD_LABEL[budget.period]}</Badge>
                                {budget.rollover ? <Badge tone="neutral">Rollover</Badge> : null}
                              </div>
                              <p className="mt-1 text-[11.5px] text-muted">
                                {formatDate(budget.startDate)} – {formatDate(budget.endDate)} ·{" "}
                                {budget.daysLeft} day{budget.daysLeft === 1 ? "" : "s"} left
                              </p>
                            </div>
                            <Badge tone={over ? "danger" : budget.percentUsed >= 80 ? "warning" : "positive"}>
                              {over ? "Over" : budget.percentUsed >= 80 ? "Watch" : "On track"}
                            </Badge>
                          </div>

                          <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
                            <p className="tabular text-[26px] font-extrabold tracking-tight text-ink">
                              {formatMoney(budget.spentMinor, budget.currency)}
                              <span className="text-[13px] font-semibold text-faint">
                                {" "}
                                / {formatMoney(budget.allocatedMinor, budget.currency)}
                              </span>
                            </p>
                            <p className={`text-[12px] font-semibold ${over ? "text-danger" : "text-muted"}`}>
                              {over
                                ? `${formatMoney(Math.abs(budget.remainingMinor), budget.currency)} over`
                                : `${formatMoney(budget.remainingMinor, budget.currency)} left`}
                            </p>
                          </div>
                          <Progress
                            value={budget.percentUsed}
                            tone={over ? "danger" : budget.percentUsed >= 80 ? "warning" : "sky"}
                            label={`${budget.name} used`}
                            className="mt-3"
                          />

                          <ul className="mt-4 space-y-2.5">
                            {budget.allocations.map((allocation) => {
                              const allocationOver = allocation.remainingMinor < 0;
                              return (
                                <li key={allocation.id}>
                                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                                    <span className="flex min-w-0 items-center gap-2">
                                      <span
                                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                                        style={{ backgroundColor: allocation.color }}
                                        aria-hidden="true"
                                      />
                                      <span className="truncate text-ink">{allocation.categoryName}</span>
                                      {allocation.rolloverMinor > 0 ? (
                                        <span className="shrink-0 text-[10.5px] text-positive">
                                          +{formatMoney(allocation.rolloverMinor, budget.currency)} rolled
                                        </span>
                                      ) : null}
                                    </span>
                                    <span className={`tabular shrink-0 ${allocationOver ? "text-danger" : "text-muted"}`}>
                                      {formatMoney(allocation.spentMinor, budget.currency)} /{" "}
                                      {formatMoney(allocation.effectiveAllocatedMinor, budget.currency)}
                                    </span>
                                  </div>
                                  <Progress
                                    value={allocation.percentUsed}
                                    tone={allocationOver ? "danger" : allocation.percentUsed >= 80 ? "warning" : "sky"}
                                    label={`${allocation.categoryName} used`}
                                    className="mt-1.5 h-1.5"
                                  />
                                </li>
                              );
                            })}
                          </ul>

                          <div className="mt-4 flex justify-end">
                            <Modal
                              title={`Archive ${budget.name}`}
                              trigger={
                                <span className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-canvas">
                                  <Archive size={12} aria-hidden="true" />
                                  Archive
                                </span>
                              }
                            >
                              <FormShell action={archiveBudgetAction} submitLabel="Archive budget" submitVariant="danger">
                                <input type="hidden" name="budgetId" value={budget.id} />
                                <p className="text-[13px] leading-relaxed text-muted">
                                  Archiving hides the budget from your active planning. Spending
                                  records are untouched.
                                </p>
                              </FormShell>
                            </Modal>
                          </div>
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ),
          )}
        </div>
      )}

      <p className="mt-6 text-[11.5px] leading-relaxed text-faint">
        Budget spending includes expenses and refunds, valued in your base currency at the exchange
        rate stored on each entry. Transfers never count as spending.
      </p>
    </div>
  );
}
