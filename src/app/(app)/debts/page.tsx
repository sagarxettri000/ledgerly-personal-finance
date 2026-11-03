import type { Metadata } from "next";
import { PiggyBank, Plus, Trash2, TrendingDown } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { debtSummary, listDebts } from "@/server/services/debts";
import { formatDate, todayIn } from "@/lib/dates";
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
  Textarea,
} from "@/components/ui";
import { Modal } from "@/components/modal";
import { FormShell } from "@/components/form";
import {
  createDebtAction,
  deleteDebtAction,
  recordDebtPaymentAction,
} from "@/server/actions/planning";

export const metadata: Metadata = { title: "Debts & loans" };

export default async function DebtsPage() {
  const user = await requireUser();
  const db = await getDb();
  const debts = await listDebts(db, user.userId);
  const summary = debtSummary(debts);
  const today = todayIn(user.timezone);

  return (
    <div>
      <PageHeader
        eyebrow="Liabilities"
        title="Debts & loans"
        description="Track what you owe, see the projected payoff and record payments against principal and interest."
        actions={
          <Modal
            title="Add a debt or loan"
            description="Projections use standard monthly amortisation at APR/12."
            trigger={
              <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-white hover:bg-ink/85">
                <Plus size={15} aria-hidden="true" />
                Add debt
              </span>
            }
          >
            <FormShell action={createDebtAction} submitLabel="Add debt">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" htmlFor="debt-name">
                  <Input id="debt-name" name="name" required placeholder="Student loan" />
                </Field>
                <Field label="Lender (optional)" htmlFor="debt-lender">
                  <Input id="debt-lender" name="lender" placeholder="Bank" />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Type" htmlFor="debt-kind">
                  <Select id="debt-kind" name="kind" defaultValue="loan">
                    <option value="loan">Loan</option>
                    <option value="credit_card">Credit card</option>
                    <option value="other">Other</option>
                  </Select>
                </Field>
                <Field label={`Original principal (${user.baseCurrency})`} htmlFor="debt-principal">
                  <Input id="debt-principal" name="principal" inputMode="decimal" required placeholder="500000.00" />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Outstanding now" htmlFor="debt-outstanding" hint="Leave blank if untouched.">
                  <Input id="debt-outstanding" name="outstanding" inputMode="decimal" placeholder="500000.00" />
                </Field>
                <Field label="Annual interest rate (%)" htmlFor="debt-rate">
                  <Input id="debt-rate" name="interestRate" inputMode="decimal" defaultValue="10" />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Start date" htmlFor="debt-start">
                  <Input id="debt-start" name="startDate" type="date" defaultValue={today} required />
                </Field>
                <Field label="Term (months, optional)" htmlFor="debt-term">
                  <Input id="debt-term" name="termMonths" type="number" min={1} max={600} placeholder="60" />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Monthly payment" htmlFor="debt-min" hint="Used for the payoff projection.">
                  <Input id="debt-min" name="minimumPayment" inputMode="decimal" placeholder="11000.00" />
                </Field>
                <Field label="Payment day" htmlFor="debt-day">
                  <Input id="debt-day" name="paymentDay" type="number" min={1} max={28} defaultValue={1} />
                </Field>
              </div>
              <Field label="Notes (optional)" htmlFor="debt-notes">
                <Textarea id="debt-notes" name="notes" />
              </Field>
            </FormShell>
          </Modal>
        }
      />

      <Card className="mb-6">
        <dl className="grid gap-5 sm:grid-cols-3">
          <Stat label="Total outstanding" value={formatMoney(summary.outstandingMinor, user.baseCurrency)} tone="danger" />
          <Stat label="Original borrowed" value={formatMoney(summary.originalMinor, user.baseCurrency)} />
          <Stat
            label="Monthly commitment"
            value={formatMoney(summary.monthlyCommitmentMinor, user.baseCurrency)}
            hint="Projected payments at current terms"
          />
        </dl>
        <p className="mt-4 text-[11.5px] leading-relaxed text-muted">
          Projections are estimates, not guarantees. Interest is calculated monthly at APR ÷ 12 and
          rounded to the nearest paisa. Actual lender statements may differ.
        </p>
      </Card>

      {debts.length === 0 ? (
        <EmptyState
          icon={<PiggyBank size={20} />}
          title="No debts tracked"
          description="Add a loan or credit card to see the outstanding balance, projected payoff date and interest cost."
        />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {debts.map((debt) => {
            const projected = debt.projected;
            return (
              <li key={debt.id}>
                <Card>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-[16px] font-bold text-ink">{debt.name}</h3>
                        <Badge tone="warning">{debt.kind.replace("_", " ")}</Badge>
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-muted">
                        {debt.lender ? `${debt.lender} · ` : ""}
                        {(debt.interestRateBps / 100).toFixed(2)}% APR · started {formatDate(debt.startDate)}
                      </p>
                    </div>
                    <p className="tabular shrink-0 text-right text-[20px] font-extrabold text-ink">
                      {formatMoney(debt.outstandingMinor, debt.currency)}
                    </p>
                  </div>

                  <p className="mt-1 text-[11.5px] text-muted">
                    of {formatMoney(debt.principalMinor, debt.currency)} borrowed ·{" "}
                    {Math.round(debt.progressPercent)}% repaid
                  </p>
                  <Progress
                    value={debt.progressPercent}
                    tone="positive"
                    label={`${debt.name} repaid`}
                    className="mt-2"
                  />

                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    <div className="rounded-xl bg-canvas/70 px-3 py-2">
                      <p className="text-[10.5px] uppercase tracking-wide text-muted">Projected payment</p>
                      <p className="tabular text-[13px] font-semibold text-ink">
                        {formatMoney(projected.monthlyPaymentMinor, debt.currency)} / month
                      </p>
                    </div>
                    <div className="rounded-xl bg-canvas/70 px-3 py-2">
                      <p className="text-[10.5px] uppercase tracking-wide text-muted">Projected payoff</p>
                      <p className="text-[13px] font-semibold text-ink">
                        {projected.neverPaysOff
                          ? "Payment too low"
                          : projected.estimatedPayoffDate
                            ? formatDate(projected.estimatedPayoffDate)
                            : "—"}
                      </p>
                    </div>
                  </div>

                  <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-muted">
                    <TrendingDown size={12} aria-hidden="true" />
                    Estimated interest remaining:{" "}
                    {formatMoney(projected.totalInterestMinor, debt.currency)} over{" "}
                    {projected.monthsToPayoff} months
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Modal
                      title={`Record payment — ${debt.name}`}
                      description="Interest for the month is applied first; the rest reduces principal."
                      trigger={
                        <span className="rounded-full bg-ink px-3.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-ink/85">
                          Record payment
                        </span>
                      }
                    >
                      <FormShell action={recordDebtPaymentAction} submitLabel="Record payment">
                        <input type="hidden" name="debtId" value={debt.id} />
                        <div className="grid gap-4 sm:grid-cols-2">
                          <Field label={`Amount (${debt.currency})`} htmlFor={`pay-amount-${debt.id}`}>
                            <Input
                              id={`pay-amount-${debt.id}`}
                              name="amount"
                              inputMode="decimal"
                              required
                              placeholder={(projected.monthlyPaymentMinor / 100).toFixed(2)}
                            />
                          </Field>
                          <Field label="Date" htmlFor={`pay-date-${debt.id}`}>
                            <Input id={`pay-date-${debt.id}`} name="paidOn" type="date" defaultValue={today} />
                          </Field>
                        </div>
                        <Field label="Note (optional)" htmlFor={`pay-note-${debt.id}`}>
                          <Input id={`pay-note-${debt.id}`} name="note" />
                        </Field>
                        <p className="rounded-xl bg-canvas/70 px-3 py-2 text-[12px] text-muted">
                          This updates the outstanding balance only. It does not create a bank
                          transaction — record that separately so both records stay accurate.
                        </p>
                      </FormShell>
                    </Modal>

                    {debt.actualPayments.length === 0 ? (
                      <Modal
                        title={`Remove ${debt.name}`}
                        trigger={
                          <span className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-canvas">
                            <Trash2 size={12} aria-hidden="true" /> Remove
                          </span>
                        }
                      >
                        <FormShell action={deleteDebtAction} submitLabel="Remove debt" submitVariant="danger">
                          <input type="hidden" name="debtId" value={debt.id} />
                          <p className="text-[13px] text-muted">
                            Debts with recorded payments can&apos;t be deleted.
                          </p>
                        </FormShell>
                      </Modal>
                    ) : null}
                  </div>

                  {debt.actualPayments.length > 0 ? (
                    <details className="mt-4">
                      <summary className="cursor-pointer text-[11.5px] font-semibold text-navy">
                        {debt.actualPayments.length} recorded payment
                        {debt.actualPayments.length === 1 ? "" : "s"}
                      </summary>
                      <ul className="mt-2 divide-y divide-line/70 text-[12px]">
                        {debt.actualPayments.map((payment) => (
                          <li key={payment.id} className="flex items-center justify-between py-1.5">
                            <span className="text-muted">{formatDate(payment.paidOn)}</span>
                            <span className="tabular text-ink">
                              {formatMoney(payment.amountMinor, debt.currency)}
                              <span className="ml-2 text-[10.5px] text-faint">
                                {formatMoney(payment.interestMinor, debt.currency)} interest
                              </span>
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
    </div>
  );
}
