import type { Metadata } from "next";
import { CalendarDays, CheckCircle2, Plus, Trash2 } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { billSummary, listBills, type BillRecurrence } from "@/server/services/bills";
import { listAccounts } from "@/server/services/accounts";
import { listCategories } from "@/server/services/users";
import { formatDate, relativeDayLabel, todayIn } from "@/lib/dates";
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
  createBillAction,
  deleteBillAction,
  payBillAction,
  updateBillAction,
} from "@/server/actions/planning";

export const metadata: Metadata = { title: "Bills" };

const RECURRENCE_LABEL: Record<BillRecurrence, string> = {
  none: "One-off",
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
};

export default async function BillsPage() {
  const user = await requireUser();
  const db = await getDb();
  const today = todayIn(user.timezone);
  const [bills, accountRows, categoryRows] = await Promise.all([
    listBills(db, user.userId, today),
    listAccounts(db, user.userId),
    listCategories(db, user.userId),
  ]);
  const summary = billSummary(bills, today);
  const accounts = accountRows.filter((account) => !account.archivedAt);
  const categories = categoryRows.filter(
    (category) => category.kind === "expense" && !category.archivedAt,
  );
  const upcoming = bills
    .filter((bill) => bill.status === "upcoming")
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
  const paid = bills
    .filter((bill) => bill.status === "paid")
    .sort((a, b) => (a.dueDate < b.dueDate ? 1 : -1))
    .slice(0, 10);

  const createButton = (
    <Modal
      title="Add a bill"
      description="Bills become reminders until you record a payment — then they post a real expense."
      trigger={
        <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-white hover:bg-ink/85">
          <Plus size={15} aria-hidden="true" />
          Add bill
        </span>
      }
    >
      <FormShell action={createBillAction} submitLabel="Add bill">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Bill name" htmlFor="bill-name">
            <Input id="bill-name" name="name" required placeholder="Apartment rent" />
          </Field>
          <Field label={`Amount (${user.baseCurrency})`} htmlFor="bill-amount">
            <Input id="bill-amount" name="amount" inputMode="decimal" required placeholder="1500.00" />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Due date" htmlFor="bill-due">
            <Input id="bill-due" name="dueDate" type="date" required defaultValue={today} />
          </Field>
          <Field label="Repeats" htmlFor="bill-recurrence">
            <Select id="bill-recurrence" name="recurrence" defaultValue="none">
              {Object.entries(RECURRENCE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Payee (optional)" htmlFor="bill-payee">
          <Input id="bill-payee" name="payee" placeholder="Landlord" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Pay from (optional)" htmlFor="bill-account">
            <Select id="bill-account" name="accountId" defaultValue="">
              <option value="">Choose when paying</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.currency})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Category" htmlFor="bill-category">
            <Select id="bill-category" name="categoryId" defaultValue="">
              <option value="">Bills &amp; Subscriptions</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Remind me (days before)" htmlFor="bill-reminder">
          <Input id="bill-reminder" name="reminderDaysBefore" type="number" min={0} max={30} defaultValue={3} />
        </Field>
        <Field label="Notes (optional)" htmlFor="bill-notes">
          <Textarea id="bill-notes" name="notes" />
        </Field>
      </FormShell>
    </Modal>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Obligations"
        title="Bills"
        description="A bill is not paid until you record the payment. Paying posts an expense and, for repeating bills, schedules the next occurrence."
        actions={createButton}
      />

      <Card className="mb-6">
        <dl className="grid gap-5 sm:grid-cols-3">
          <Stat label="Upcoming" value={String(summary.upcoming.length)} hint="Scheduled and not yet due" />
          <Stat label="Overdue" value={String(summary.overdue.length)} tone={summary.overdue.length > 0 ? "danger" : "default"} />
          <Stat
            label="Due this month"
            value={String(summary.dueCount)}
            hint={
              summary.nextDue
                ? `Next: ${summary.nextDue.name} · ${formatMoney(summary.nextDue.amountMinor, summary.nextDue.currency)}`
                : "Nothing scheduled"
            }
          />
        </dl>
      </Card>

      {bills.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={20} />}
          title="No bills tracked"
          description="Add rent, utilities, internet or a phone plan. We'll show what's due and warn you before it's late."
          action={createButton}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
          <section>
            <h2 className="mb-3 text-lg font-bold text-ink">Due &amp; upcoming</h2>
            <ul className="space-y-2.5">
              {upcoming.map((bill) => {
                const relative = relativeDayLabel(bill.dueDate, today);
                return (
                  <li key={bill.id}>
                    <Card className="p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-[14.5px] font-bold text-ink">{bill.name}</p>
                            <Badge tone={bill.effectiveStatus === "overdue" ? "danger" : "sky"}>
                              {bill.effectiveStatus === "overdue" ? "Overdue" : "Upcoming"}
                            </Badge>
                            <Badge tone="neutral">{RECURRENCE_LABEL[bill.recurrence]}</Badge>
                          </div>
                          <p className="mt-1 text-[11.5px] text-muted">
                            {bill.payee ? `${bill.payee} · ` : ""}
                            {formatDate(bill.dueDate)} · {relative.label}
                          </p>
                        </div>
                        <p className="tabular shrink-0 text-[18px] font-extrabold text-ink">
                          {formatMoney(bill.amountMinor, bill.currency)}
                        </p>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Modal
                          title={`Pay ${bill.name}`}
                          description="This posts an expense and marks the bill paid."
                          trigger={
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-ink/85">
                              <CheckCircle2 size={13} aria-hidden="true" />
                              Mark paid
                            </span>
                          }
                        >
                          <FormShell action={payBillAction} submitLabel="Record payment">
                            <input type="hidden" name="billId" value={bill.id} />
                            <div className="grid gap-4 sm:grid-cols-2">
                              <Field label="Paid from" htmlFor={`pay-account-${bill.id}`}>
                                <Select
                                  id={`pay-account-${bill.id}`}
                                  name="accountId"
                                  required
                                  defaultValue={bill.accountId ?? accounts[0]?.id ?? ""}
                                >
                                  {accounts.map((account) => (
                                    <option key={account.id} value={account.id}>
                                      {account.name} ({account.currency})
                                    </option>
                                  ))}
                                </Select>
                              </Field>
                              <Field label="Payment date" htmlFor={`pay-date-${bill.id}`}>
                                <Input id={`pay-date-${bill.id}`} name="occurredOn" type="date" defaultValue={today} />
                              </Field>
                            </div>
                            <p className="rounded-xl bg-canvas/70 px-3 py-2 text-[12px] text-muted">
                              {formatMoney(bill.amountMinor, bill.currency)} from a {bill.currency} account.
                              {bill.recurrence !== "none"
                                ? " The next occurrence will be scheduled automatically."
                                : ""}
                            </p>
                          </FormShell>
                        </Modal>

                        <Modal
                          title={`Edit ${bill.name}`}
                          trigger={
                            <span className="rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-canvas">
                              Edit
                            </span>
                          }
                        >
                          <FormShell action={updateBillAction} submitLabel="Save changes">
                            <input type="hidden" name="billId" value={bill.id} />
                            <div className="grid gap-4 sm:grid-cols-2">
                              <Field label="Name" htmlFor={`edit-name-${bill.id}`}>
                                <Input id={`edit-name-${bill.id}`} name="name" required defaultValue={bill.name} />
                              </Field>
                              <Field label={`Amount (${bill.currency})`} htmlFor={`edit-amount-${bill.id}`}>
                                <Input
                                  id={`edit-amount-${bill.id}`}
                                  name="amount"
                                  inputMode="decimal"
                                  required
                                  defaultValue={(bill.amountMinor / 100).toFixed(2)}
                                />
                              </Field>
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                              <Field label="Due date" htmlFor={`edit-due-${bill.id}`}>
                                <Input id={`edit-due-${bill.id}`} name="dueDate" type="date" required defaultValue={bill.dueDate} />
                              </Field>
                              <Field label="Repeats" htmlFor={`edit-rec-${bill.id}`}>
                                <Select id={`edit-rec-${bill.id}`} name="recurrence" defaultValue={bill.recurrence}>
                                  {Object.entries(RECURRENCE_LABEL).map(([value, label]) => (
                                    <option key={value} value={value}>
                                      {label}
                                    </option>
                                  ))}
                                </Select>
                              </Field>
                            </div>
                            <Field label="Payee" htmlFor={`edit-payee-${bill.id}`}>
                              <Input id={`edit-payee-${bill.id}`} name="payee" defaultValue={bill.payee ?? ""} />
                            </Field>
                          </FormShell>
                        </Modal>

                        <Modal
                          title={`Remove ${bill.name}`}
                          trigger={
                            <span className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-canvas">
                              <Trash2 size={12} aria-hidden="true" />
                              Remove
                            </span>
                          }
                        >
                          <FormShell action={deleteBillAction} submitLabel="Remove bill" submitVariant="danger">
                            <input type="hidden" name="billId" value={bill.id} />
                            <p className="text-[13px] text-muted">
                              Only unpaid bills can be removed. Paid bills stay in history.
                            </p>
                          </FormShell>
                        </Modal>
                      </div>
                    </Card>
                  </li>
                );
              })}
              {upcoming.length === 0 ? (
                <li>
                  <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">
                    Nothing due right now. Add a bill to plan ahead.
                  </p>
                </li>
              ) : null}
            </ul>
          </section>

          <section>
            <h2 className="mb-3 text-lg font-bold text-ink">Paid recently</h2>
            {paid.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">
                No payments recorded yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {paid.map((bill) => (
                  <li key={bill.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-white px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-semibold text-ink">{bill.name}</p>
                      <p className="text-[11px] text-muted">{formatDate(bill.dueDate)}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tabular text-[12.5px] font-semibold text-ink">
                        {formatMoney(bill.amountMinor, bill.currency)}
                      </p>
                      <Badge tone="positive" className="mt-1">
                        Paid
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
