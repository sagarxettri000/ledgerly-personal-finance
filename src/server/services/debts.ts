import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { debts, loanPayments } from "@/server/db/schema";
import { MoneyError } from "@/lib/money";
import { addMonthsClamped, isIsoDate } from "@/lib/dates";
import { getBaseCurrency } from "./accounts";

/** Monthly interest in minor units, calculated exactly (half-up). */
function monthlyInterestMinor(outstandingMinor: number, annualRateBps: number): number {
  if (outstandingMinor <= 0 || annualRateBps <= 0) return 0;
  const numerator = BigInt(outstandingMinor) * BigInt(annualRateBps);
  const denominator = 120_000n;
  return Number((numerator + denominator / 2n) / denominator);
}

export interface AmortizationRow {
  period: number;
  dueDate: string;
  paymentMinor: number;
  interestMinor: number;
  principalMinor: number;
  balanceMinor: number;
}

export interface AmortizationResult {
  schedule: AmortizationRow[];
  monthlyPaymentMinor: number;
  totalInterestMinor: number;
  monthsToPayoff: number;
  estimatedPayoffDate: string | null;
  /** True when payments do not cover interest and the balance never clears. */
  neverPaysOff: boolean;
}

/**
 * Standard fixed-rate amortisation with a monthly rate of APR/12.
 * All arithmetic is in integer minor units, rounded half-up each period.
 */
export function amortize(input: {
  outstandingMinor: number;
  annualRateBps: number;
  paymentMinor: number;
  startDate: string;
  maxMonths?: number;
}): AmortizationResult {
  const maxMonths = input.maxMonths ?? 600;
  const monthlyRate = input.annualRateBps / 10_000 / 12;
  let balance = input.outstandingMinor;
  const schedule: AmortizationRow[] = [];
  let totalInterest = 0;

  const computedPayment =
    input.annualRateBps > 0
      ? Math.round(
          (input.outstandingMinor * monthlyRate) /
            (1 - Math.pow(1 + monthlyRate, -maxMonths)),
        )
      : Math.round(input.outstandingMinor / maxMonths);

  const payment = input.paymentMinor > 0 ? input.paymentMinor : Math.max(computedPayment, 1);

  for (let period = 1; period <= maxMonths && balance > 0; period += 1) {
    const interest = monthlyInterestMinor(balance, input.annualRateBps);
    if (payment <= interest) {
      return {
        schedule,
        monthlyPaymentMinor: payment,
        totalInterestMinor: totalInterest,
        monthsToPayoff: 0,
        estimatedPayoffDate: null,
        neverPaysOff: true,
      };
    }
    const principal = Math.min(balance, payment - interest);
    balance = Math.max(0, balance - principal);
    totalInterest += interest;
    schedule.push({
      period,
      dueDate: addMonthsClamped(input.startDate, period - 1),
      paymentMinor: interest + principal,
      interestMinor: interest,
      principalMinor: principal,
      balanceMinor: balance,
    });
    if (balance === 0) break;
  }

  return {
    schedule,
    monthlyPaymentMinor: payment,
    totalInterestMinor: totalInterest,
    monthsToPayoff: schedule.length,
    estimatedPayoffDate:
      schedule.length > 0 ? schedule[schedule.length - 1]!.dueDate : null,
    neverPaysOff: balance > 0,
  };
}

export interface DebtRow {
  id: string;
  name: string;
  lender: string | null;
  kind: "loan" | "credit_card" | "other";
  principalMinor: number;
  outstandingMinor: number;
  interestRateBps: number;
  currency: string;
  startDate: string;
  termMonths: number | null;
  minimumPaymentMinor: number;
  paymentDay: number;
  linkedAccountId: string | null;
  notes: string | null;
  paidMinor: number;
  progressPercent: number;
  projected: AmortizationResult;
  actualPayments: Array<{
    id: string;
    paidOn: string;
    amountMinor: number;
    principalMinor: number;
    interestMinor: number;
    note: string | null;
  }>;
}

export async function createDebt(
  db: AppDatabase,
  input: {
    userId: string;
    name: string;
    lender?: string | null;
    kind: "loan" | "credit_card" | "other";
    principalMinor: number;
    outstandingMinor: number;
    interestRateBps: number;
    startDate: string;
    termMonths?: number | null;
    minimumPaymentMinor?: number;
    paymentDay?: number;
    notes?: string | null;
  },
): Promise<string> {
  if (!input.name.trim()) throw new MoneyError("Name the debt");
  if (!Number.isSafeInteger(input.principalMinor) || input.principalMinor <= 0) {
    throw new MoneyError("Principal must be above zero");
  }
  if (input.outstandingMinor < 0 || input.outstandingMinor > input.principalMinor) {
    throw new MoneyError("Outstanding balance must be between zero and the principal");
  }
  if (input.interestRateBps < 0 || input.interestRateBps > 10_000) {
    throw new MoneyError("Interest rate must be between 0% and 100%");
  }
  if (!isIsoDate(input.startDate)) throw new MoneyError("Choose a valid start date");

  const id = randomUUID();
  const now = Date.now();
  await db.insert(debts).values({
    id,
    userId: input.userId,
    name: input.name.trim(),
    lender: input.lender?.trim() || null,
    kind: input.kind,
    principalMinor: input.principalMinor,
    outstandingMinor: input.outstandingMinor,
    interestRateBps: input.interestRateBps,
    currency: await getBaseCurrency(db, input.userId),
    startDate: input.startDate,
    termMonths: input.termMonths ?? null,
    minimumPaymentMinor: input.minimumPaymentMinor ?? 0,
    paymentDay: input.paymentDay ?? 1,
    notes: input.notes?.trim() || null,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function listDebts(db: AppDatabase, userId: string): Promise<DebtRow[]> {
  const rows = await db
    .select()
    .from(debts)
    .where(eq(debts.userId, userId))
    .orderBy(asc(debts.createdAt));
  const payments = await db
    .select()
    .from(loanPayments)
    .where(eq(loanPayments.userId, userId));

  return rows.map((debt) => {
    const actual = payments
      .filter((payment) => payment.debtId === debt.id)
      .sort((a, b) => (a.paidOn < b.paidOn ? 1 : -1));
    const paidMinor = debt.principalMinor - debt.outstandingMinor;
    const monthlyPayment =
      debt.minimumPaymentMinor > 0
        ? debt.minimumPaymentMinor
        : Math.round(
            (debt.outstandingMinor * (debt.interestRateBps / 10_000)) / 12 +
              debt.outstandingMinor / Math.max(1, debt.termMonths ?? 60),
          );

    return {
      ...debt,
      kind: debt.kind as DebtRow["kind"],
      paidMinor,
      progressPercent:
        debt.principalMinor > 0
          ? ((debt.principalMinor - debt.outstandingMinor) / debt.principalMinor) * 100
          : 0,
      projected: amortize({
        outstandingMinor: debt.outstandingMinor,
        annualRateBps: debt.interestRateBps,
        paymentMinor: monthlyPayment,
        startDate: debt.startDate,
      }),
      actualPayments: actual.map((payment) => ({
        id: payment.id,
        paidOn: payment.paidOn,
        amountMinor: payment.amountMinor,
        principalMinor: payment.principalMinor,
        interestMinor: payment.interestMinor,
        note: payment.note,
      })),
    };
  });
}

export async function recordDebtPayment(
  db: AppDatabase,
  input: {
    userId: string;
    debtId: string;
    amountMinor: number;
    paidOn: string;
    note?: string | null;
  },
): Promise<{ principalMinor: number; interestMinor: number }> {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new MoneyError("Enter a payment above zero");
  }
  if (!isIsoDate(input.paidOn)) throw new MoneyError("Choose a valid payment date");

  const [debt] = await db
    .select()
    .from(debts)
    .where(and(eq(debts.id, input.debtId), eq(debts.userId, input.userId)))
    .limit(1);
  if (!debt) throw new MoneyError("Debt not found");
  if (debt.outstandingMinor <= 0) throw new MoneyError("This debt is already paid off");

  const interestMinor = Math.min(
    input.amountMinor,
    monthlyInterestMinor(debt.outstandingMinor, debt.interestRateBps),
  );
  const principalMinor = Math.min(debt.outstandingMinor, input.amountMinor - interestMinor);

  if (principalMinor <= 0) {
    throw new MoneyError(
      "This payment would only cover interest. Pay more than the monthly interest to reduce the balance.",
    );
  }

  await db.transaction(async (tx) => {
    const dbx = tx as unknown as AppDatabase;
    await dbx.insert(loanPayments).values({
      id: randomUUID(),
      debtId: debt.id,
      userId: input.userId,
      paidOn: input.paidOn,
      amountMinor: interestMinor + principalMinor,
      principalMinor,
      interestMinor,
      note: input.note?.trim() || null,
      createdAt: Date.now(),
    });
    await dbx
      .update(debts)
      .set({
        outstandingMinor: debt.outstandingMinor - principalMinor,
        updatedAt: Date.now(),
      })
      .where(eq(debts.id, debt.id));
  });

  return { principalMinor, interestMinor };
}

export async function deleteDebt(
  db: AppDatabase,
  input: { userId: string; debtId: string },
): Promise<void> {
  const [owned] = await db
    .select({ id: debts.id })
    .from(debts)
    .where(and(eq(debts.id, input.debtId), eq(debts.userId, input.userId)))
    .limit(1);
  if (!owned) throw new MoneyError("Debt not found");
  const payments = await db
    .select({ id: loanPayments.id })
    .from(loanPayments)
    .where(eq(loanPayments.debtId, input.debtId));
  if (payments.length > 0) {
    throw new MoneyError("Debts with payment history can't be deleted");
  }
  await db.delete(debts).where(eq(debts.id, input.debtId));
}

export function debtSummary(rows: DebtRow[]): {
  outstandingMinor: number;
  originalMinor: number;
  monthlyCommitmentMinor: number;
  count: number;
} {
  return {
    outstandingMinor: rows.reduce((sum, row) => sum + row.outstandingMinor, 0),
    originalMinor: rows.reduce((sum, row) => sum + row.principalMinor, 0),
    monthlyCommitmentMinor: rows.reduce(
      (sum, row) => sum + row.projected.monthlyPaymentMinor,
      0,
    ),
    count: rows.length,
  };
}
