import type { Metadata } from "next";
import { CreditCard, Pause, Play, Plus, XCircle } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import {
  listSubscriptions,
  subscriptionSummary,
  type BillingInterval,
} from "@/server/services/subscriptions";
import { listCategories } from "@/server/services/users";
import { formatDate, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  Badge,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Stat,
  Textarea,
} from "@/components/ui";
import { Modal } from "@/components/modal";
import { FormShell } from "@/components/form";
import {
  createSubscriptionAction,
  setSubscriptionStatusAction,
} from "@/server/actions/planning";

export const metadata: Metadata = { title: "Subscriptions" };

const INTERVAL_LABEL: Record<BillingInterval, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
};

export default async function SubscriptionsPage() {
  const user = await requireUser();
  const db = await getDb();
  const today = todayIn(user.timezone);
  const [subscriptions, categoryRows] = await Promise.all([
    listSubscriptions(db, user.userId, today),
    listCategories(db, user.userId),
  ]);
  const summary = subscriptionSummary(subscriptions);
  const categories = categoryRows.filter(
    (category) => category.kind === "expense" && !category.archivedAt,
  );

  const active = subscriptions.filter((row) => row.status === "active");
  const inactive = subscriptions.filter((row) => row.status !== "active");

  return (
    <div>
      <PageHeader
        eyebrow="Recurring"
        title="Subscriptions"
        description="Monthly and yearly equivalents are calculated from the billing interval so you can compare plans honestly."
        actions={
          <Modal
            title="Add a subscription"
            description="Track the plan, its billing cycle and when the next charge lands."
            trigger={
              <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-white hover:bg-ink/85">
                <Plus size={15} aria-hidden="true" />
                Add subscription
              </span>
            }
          >
            <FormShell action={createSubscriptionAction} submitLabel="Add subscription">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" htmlFor="sub-name">
                  <Input id="sub-name" name="name" required placeholder="Netflix" />
                </Field>
                <Field label="Provider (optional)" htmlFor="sub-provider">
                  <Input id="sub-provider" name="provider" placeholder="Netflix Inc." />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={`Amount (${user.baseCurrency})`} htmlFor="sub-amount">
                  <Input id="sub-amount" name="amount" inputMode="decimal" required placeholder="12.99" />
                </Field>
                <Field label="Billing interval" htmlFor="sub-interval">
                  <Select id="sub-interval" name="interval" defaultValue="monthly">
                    {Object.entries(INTERVAL_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Next payment" htmlFor="sub-next">
                  <Input id="sub-next" name="nextPaymentDate" type="date" required defaultValue={today} />
                </Field>
                <Field label="Category" htmlFor="sub-category">
                  <Select id="sub-category" name="categoryId" defaultValue="">
                    <option value="">Bills &amp; Subscriptions</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Notes (optional)" htmlFor="sub-notes">
                <Textarea id="sub-notes" name="notes" />
              </Field>
            </FormShell>
          </Modal>
        }
      />

      <Card className="mb-6">
        <dl className="grid gap-5 sm:grid-cols-3">
          <Stat label="Active subscriptions" value={String(summary.activeCount)} />
          <Stat
            label="Monthly equivalent"
            value={formatMoney(summary.monthlyTotalMinor, summary.currency)}
            tone="danger"
          />
          <Stat label="Yearly equivalent" value={formatMoney(summary.yearlyTotalMinor, summary.currency)} />
        </dl>
        <p className="mt-4 text-[11.5px] leading-relaxed text-muted">
          Weekly plans are annualised (×52) and divided by 12; quarterly plans divide by 3. Totals
          include only active subscriptions in the same currency.
        </p>
      </Card>

      {subscriptions.length === 0 ? (
        <EmptyState
          icon={<CreditCard size={20} />}
          title="No subscriptions tracked"
          description="Add streaming, software or gym memberships to see what they really cost per year."
        />
      ) : (
        <div className="space-y-8">
          {[
            { title: "Active", rows: active },
            { title: "Paused & cancelled", rows: inactive },
          ].map((group) =>
            group.rows.length === 0 ? null : (
              <section key={group.title}>
                <h2 className="mb-3 text-lg font-bold text-ink">{group.title}</h2>
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {group.rows.map((subscription) => (
                    <li key={subscription.id}>
                      <Card className={subscription.status !== "active" ? "opacity-75" : undefined}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[15px] font-bold text-ink">{subscription.name}</p>
                            <p className="mt-0.5 text-[11.5px] text-muted">
                              {subscription.provider ?? subscription.categoryName ?? "Subscription"} ·{" "}
                              {INTERVAL_LABEL[subscription.interval]}
                            </p>
                          </div>
                          <Badge
                            tone={
                              subscription.status === "active"
                                ? "positive"
                                : subscription.status === "paused"
                                  ? "warning"
                                  : "neutral"
                            }
                          >
                            {subscription.status}
                          </Badge>
                        </div>

                        <p className="tabular mt-4 text-[22px] font-extrabold text-ink">
                          {formatMoney(subscription.amountMinor, subscription.currency)}
                          <span className="ml-1 text-[11px] font-medium text-faint">
                            / {subscription.interval.replace("ly", "")}
                          </span>
                        </p>
                        <div className="mt-2 grid grid-cols-2 gap-2 text-[11.5px]">
                          <div className="rounded-lg bg-canvas/70 px-2 py-1.5">
                            <p className="text-muted">Monthly</p>
                            <p className="tabular font-semibold text-ink">
                              {formatMoney(subscription.monthlyEquivalentMinor, subscription.currency)}
                            </p>
                          </div>
                          <div className="rounded-lg bg-canvas/70 px-2 py-1.5">
                            <p className="text-muted">Yearly</p>
                            <p className="tabular font-semibold text-ink">
                              {formatMoney(subscription.yearlyEquivalentMinor, subscription.currency)}
                            </p>
                          </div>
                        </div>
                        <p className="mt-3 text-[11.5px] text-muted">
                          Next charge {formatDate(subscription.nextPaymentDate)}
                          {subscription.status === "active"
                            ? subscription.daysUntilPayment >= 0
                              ? ` · in ${subscription.daysUntilPayment} days`
                              : ` · ${Math.abs(subscription.daysUntilPayment)} days ago`
                            : ""}
                        </p>

                        {subscription.status !== "cancelled" ? (
                          <div className="mt-4 flex flex-wrap gap-2">
                            <Modal
                              title={
                                subscription.status === "active"
                                  ? `Pause ${subscription.name}`
                                  : `Resume ${subscription.name}`
                              }
                              trigger={
                                <span className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-canvas">
                                  {subscription.status === "active" ? (
                                    <>
                                      <Pause size={12} aria-hidden="true" /> Pause
                                    </>
                                  ) : (
                                    <>
                                      <Play size={12} aria-hidden="true" /> Resume
                                    </>
                                  )}
                                </span>
                              }
                            >
                              <FormShell action={setSubscriptionStatusAction} submitLabel="Confirm">
                                <input type="hidden" name="subscriptionId" value={subscription.id} />
                                <input
                                  type="hidden"
                                  name="status"
                                  value={subscription.status === "active" ? "paused" : "active"}
                                />
                                <p className="text-[13px] text-muted">
                                  {subscription.status === "active"
                                    ? "Paused subscriptions stay in your list but are excluded from monthly totals."
                                    : "Resuming brings this subscription back into your monthly total."}
                                </p>
                              </FormShell>
                            </Modal>

                            <Modal
                              title={`Cancel ${subscription.name}`}
                              trigger={
                                <span className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-danger hover:bg-danger-soft">
                                  <XCircle size={12} aria-hidden="true" /> Cancel
                                </span>
                              }
                            >
                              <FormShell action={setSubscriptionStatusAction} submitLabel="Cancel subscription" submitVariant="danger">
                                <input type="hidden" name="subscriptionId" value={subscription.id} />
                                <input type="hidden" name="status" value="cancelled" />
                                <p className="text-[13px] text-muted">
                                  Cancelling keeps the record and its cost history, but excludes it
                                  from active totals.
                                </p>
                              </FormShell>
                            </Modal>
                          </div>
                        ) : null}
                      </Card>
                    </li>
                  ))}
                </ul>
              </section>
            ),
          )}
        </div>
      )}
    </div>
  );
}
