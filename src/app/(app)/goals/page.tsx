import type { Metadata } from "next";
import { Archive, Plus, Target } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { listGoals } from "@/server/services/goals";
import { listAccounts } from "@/server/services/accounts";
import { todayIn, formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  Badge,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Progress,
  Select,
  Stat,
} from "@/components/ui";
import { Modal } from "@/components/modal";
import { FormShell } from "@/components/form";
import {
  archiveGoalAction,
  contributeGoalAction,
  createGoalAction,
} from "@/server/actions/planning";

export const metadata: Metadata = { title: "Savings goals" };

const COLORS = ["#399ED8", "#30568A", "#2F8F5B", "#C98A3C", "#B0578D"];

export default async function GoalsPage() {
  const user = await requireUser();
  const db = await getDb();
  const today = todayIn(user.timezone);
  const [goals, accountRows] = await Promise.all([
    listGoals(db, user.userId, today),
    listAccounts(db, user.userId),
  ]);
  const accounts = accountRows.filter((account) => !account.archivedAt);

  const active = goals.filter((goal) => goal.status === "active");
  const achieved = goals.filter((goal) => goal.status === "achieved");
  const archived = goals.filter((goal) => goal.status === "archived");
  const totalSaved = goals
    .filter((goal) => goal.status !== "archived")
    .reduce((sum, goal) => sum + goal.savedMinor, 0);
  const totalTarget = goals
    .filter((goal) => goal.status !== "archived")
    .reduce((sum, goal) => sum + goal.targetMinor, 0);

  const createButton = (
    <Modal
      title="Create a savings goal"
      description="Goals track a plan. Contributions are recorded separately, so a goal never inflates your account balance."
      trigger={
        <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-white hover:bg-ink/85">
          <Plus size={15} aria-hidden="true" />
          New goal
        </span>
      }
    >
      <FormShell action={createGoalAction} submitLabel="Create goal">
        <Field label="Goal name" htmlFor="goal-name">
          <Input id="goal-name" name="name" required placeholder="Emergency fund" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Target (${user.baseCurrency})`} htmlFor="goal-target">
            <Input id="goal-target" name="target" inputMode="decimal" required placeholder="10000.00" />
          </Field>
          <Field label="Target date (optional)" htmlFor="goal-date">
            <Input id="goal-date" name="targetDate" type="date" />
          </Field>
        </div>
        <Field
          label="Linked account (optional)"
          htmlFor="goal-account"
          hint="Where the money physically sits. Progress is still driven by recorded contributions."
        >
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
          <Select id="goal-color" name="color" defaultValue={COLORS[0]}>
            {COLORS.map((color) => (
              <option key={color} value={color}>
                {color}
              </option>
            ))}
          </Select>
        </Field>
      </FormShell>
    </Modal>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Savings"
        title="Savings goals"
        description="A goal is a plan, not a bank balance. Record contributions and withdrawals to track progress toward a target."
        actions={createButton}
      />

      <Card className="mb-6">
        <dl className="grid gap-5 sm:grid-cols-3">
          <Stat label="Saved toward goals" value={formatMoney(totalSaved, user.baseCurrency)} tone="positive" />
          <Stat label="Total targets" value={formatMoney(totalTarget, user.baseCurrency)} />
          <Stat
            label="Overall progress"
            value={`${totalTarget > 0 ? Math.round((totalSaved / totalTarget) * 100) : 0}%`}
            hint={`${active.length} active, ${achieved.length} achieved`}
          />
        </dl>
        <Progress
          value={totalTarget > 0 ? (totalSaved / totalTarget) * 100 : 0}
          tone="positive"
          label="Overall savings progress"
          className="mt-5"
        />
      </Card>

      {goals.length === 0 ? (
        <EmptyState
          icon={<Target size={20} />}
          title="No savings goals yet"
          description="Start with one thing you're saving for — an emergency fund, a trip, or a new laptop."
          action={createButton}
        />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {[...active, ...achieved, ...archived].map((goal) => {
            const linked = goal.linkedAccountId
              ? accounts.find((account) => account.id === goal.linkedAccountId)
              : null;
            const done = goal.status === "achieved";
            return (
              <li key={goal.id}>
                <Card className={goal.status === "archived" ? "opacity-70" : undefined}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: goal.color }}
                          aria-hidden="true"
                        />
                        <h3 className="truncate text-[16px] font-bold text-ink">{goal.name}</h3>
                        {done ? <Badge tone="positive">Achieved</Badge> : null}
                        {goal.status === "archived" ? <Badge tone="neutral">Archived</Badge> : null}
                      </div>
                      <p className="mt-1 text-[11.5px] text-muted">
                        {goal.targetDate ? `Target ${formatDate(goal.targetDate)}` : "No target date"}
                        {linked ? ` · Linked to ${linked.name}` : ""}
                      </p>
                    </div>
                    <p className="tabular shrink-0 text-right text-[13px] font-bold text-ink">
                      {Math.round(goal.percentComplete)}%
                    </p>
                  </div>

                  <p className="tabular mt-3 text-[26px] font-extrabold tracking-tight text-ink">
                    {formatMoney(goal.savedMinor, goal.currency)}
                    <span className="text-[13px] font-semibold text-faint">
                      {" "}
                      / {formatMoney(goal.targetMinor, goal.currency)}
                    </span>
                  </p>
                  <Progress
                    value={goal.percentComplete}
                    tone={done ? "positive" : "sky"}
                    label={`${goal.name} progress`}
                    className="mt-2"
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted">
                    <span>{formatMoney(goal.remainingMinor, goal.currency)} to go</span>
                    {goal.requiredPerMonthMinor ? (
                      <span>
                        Save {formatMoney(goal.requiredPerMonthMinor, goal.currency)}/month to hit the date
                      </span>
                    ) : null}
                  </div>

                  {linked ? (
                    <p className="mt-3 rounded-xl bg-canvas/70 px-3 py-2 text-[11.5px] text-muted">
                      Linked account balance:{" "}
                      <strong className="font-semibold text-ink">
                        {formatMoney(linked.balanceMinor, linked.currency)}
                      </strong>{" "}
                      — kept separate from goal progress.
                    </p>
                  ) : null}

                  {goal.status !== "archived" ? (
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <Modal
                        title={`Add to ${goal.name}`}
                        description="Record money you've set aside, or withdraw from the goal."
                        trigger={
                          <span className="rounded-full bg-ink px-3.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-ink/85">
                            Contribute
                          </span>
                        }
                      >
                        <FormShell action={contributeGoalAction} submitLabel="Save contribution">
                          <input type="hidden" name="goalId" value={goal.id} />
                          <div className="grid gap-4 sm:grid-cols-2">
                            <Field label={`Amount (${goal.currency})`} htmlFor={`amt-${goal.id}`}>
                              <Input id={`amt-${goal.id}`} name="amount" inputMode="decimal" required placeholder="500.00" />
                            </Field>
                            <Field label="Date" htmlFor={`date-${goal.id}`}>
                              <Input id={`date-${goal.id}`} name="occurredOn" type="date" defaultValue={today} />
                            </Field>
                          </div>
                          <Field label="Direction" htmlFor={`dir-${goal.id}`}>
                            <Select id={`dir-${goal.id}`} name="direction" defaultValue="contribute">
                              <option value="contribute">Add to this goal</option>
                              <option value="withdraw">Withdraw from this goal</option>
                            </Select>
                          </Field>
                          <Field label="Note (optional)" htmlFor={`note-${goal.id}`}>
                            <Input id={`note-${goal.id}`} name="note" placeholder="Bonus, month-end transfer…" />
                          </Field>
                        </FormShell>
                      </Modal>

                      <Modal
                        title={`Archive ${goal.name}`}
                        trigger={
                          <span className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-canvas">
                            <Archive size={12} aria-hidden="true" />
                            Archive
                          </span>
                        }
                      >
                        <FormShell action={archiveGoalAction} submitLabel="Archive goal" submitVariant="danger">
                          <input type="hidden" name="goalId" value={goal.id} />
                          <p className="text-[13px] text-muted">
                            Archived goals keep their contribution history but leave your active plan.
                          </p>
                        </FormShell>
                      </Modal>
                    </div>
                  ) : null}

                  {goal.contributions.length > 0 ? (
                    <details className="mt-4">
                      <summary className="cursor-pointer text-[11.5px] font-semibold text-navy">
                        {goal.contributions.length} recent contribution
                        {goal.contributions.length === 1 ? "" : "s"}
                      </summary>
                      <ul className="mt-2 divide-y divide-line/70 text-[12px]">
                        {goal.contributions.map((contribution) => (
                          <li key={contribution.id} className="flex items-center justify-between py-1.5">
                            <span className="text-muted">
                              {formatDate(contribution.occurredOn)}
                              {contribution.note ? ` · ${contribution.note}` : ""}
                            </span>
                            <span
                              className={`tabular font-semibold ${
                                contribution.direction === "withdraw" ? "text-danger" : "text-positive"
                              }`}
                            >
                              {contribution.direction === "withdraw" ? "−" : "+"}
                              {formatMoney(contribution.amountMinor, goal.currency)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-6 text-[11.5px] leading-relaxed text-faint">
        Goal progress is computed from contribution records in {user.baseCurrency}. It is intentionally
        not added to account balances — funding a goal is a separate, explicit step.
      </p>
    </div>
  );
}
