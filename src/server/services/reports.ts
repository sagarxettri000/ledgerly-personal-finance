import { sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { MoneyError, convertMinor, formatMoney } from "@/lib/money";
import { addMonthsClamped, monthLabel, endOfMonth, todayIn } from "@/lib/dates";
import { getBaseCurrency, listAccounts, type AccountSummary } from "./accounts";
import { categorySpend, getTransactionCounts, listTransactions, type TransactionRow } from "./transactions";
import { budgetTotals, listBudgets, type BudgetProgress } from "./budgets";
import { goalSummary, listGoals } from "./goals";
import { billSummary, listBills, type BillRow } from "./bills";
import { listSubscriptions, subscriptionSummary } from "./subscriptions";
import { listDebts } from "./debts";
import { resolveRate } from "./fx";

export interface CurrencyTotal {
  currency: string;
  amountMinor: number;
}

export interface NetWorth {
  baseCurrency: string;
  assetsMinor: number;
  liabilitiesMinor: number;
  netMinor: number;
  byCurrency: CurrencyTotal[];
  missingRates: string[];
}

function latestRateMicro(
  db: AppDatabase,
  from: string,
  to: string,
  today: string,
): number | null {
  if (from === to) return 1_000_000;
  const rate = resolveRate(db, from, to, today);
  return rate?.rateMicro ?? null;
}

export function getNetWorth(db: AppDatabase, userId: string, today: string): NetWorth {
  const base = getBaseCurrency(db, userId);
  const balances = db.all<{ currency: string; kind: string; total: number }>(
    sql`select la.currency as currency, la.kind as kind,
               sum(jl.debit_minor - jl.credit_minor) as total
        from journal_lines jl
        join journal_entries je on je.id = jl.entry_id
        join ledger_accounts la on la.id = jl.ledger_account_id
        where je.user_id = ${userId} and la.is_system = 0
        group by la.currency, la.kind`,
  );

  const byCurrencyMap = new Map<string, { assets: number; liabilities: number }>();
  for (const row of balances) {
    const bucket = byCurrencyMap.get(row.currency) ?? { assets: 0, liabilities: 0 };
    if (row.kind === "asset") bucket.assets += row.total;
    if (row.kind === "liability") bucket.liabilities += -row.total;
    byCurrencyMap.set(row.currency, bucket);
  }

  let assetsMinor = 0;
  let liabilitiesMinor = 0;
  const missingRates: string[] = [];
  const byCurrency: CurrencyTotal[] = [];

  for (const [currency, bucket] of byCurrencyMap) {
    byCurrency.push({ currency, amountMinor: bucket.assets - bucket.liabilities });
    const rate = latestRateMicro(db, currency, base, today);
    if (rate === null) {
      missingRates.push(currency);
      continue;
    }
    assetsMinor += convertMinor(bucket.assets, rate, currency, base);
    liabilitiesMinor += convertMinor(bucket.liabilities, rate, currency, base);
  }

  return {
    baseCurrency: base,
    assetsMinor,
    liabilitiesMinor,
    netMinor: assetsMinor - liabilitiesMinor,
    byCurrency,
    missingRates: [...new Set(missingRates)],
  };
}

export interface MonthlyPoint {
  month: string;
  label: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
}

export function monthlySeries(
  db: AppDatabase,
  userId: string,
  today: string,
  months = 12,
): MonthlyPoint[] {
  const start = addMonthsClamped(`${today.slice(0, 7)}-01`, -(months - 1));
  const rows = db.all<{ month: string; income: number; expense: number }>(
    sql`select substr(occurred_on, 1, 7) as month,
               coalesce(sum(case when type in ('income') then base_amount_minor
                                 when type = 'refund' then -base_amount_minor else 0 end), 0) as income,
               coalesce(sum(case when type = 'expense' then base_amount_minor else 0 end), 0) as expense
        from transactions
        where user_id = ${userId} and status = 'posted'
          and occurred_on >= ${start}
        group by substr(occurred_on, 1, 7)
        order by month asc`,
  );
  const byMonth = new Map(rows.map((row) => [row.month, row]));

  const points: MonthlyPoint[] = [];
  for (let index = 0; index < months; index += 1) {
    const monthDate = addMonthsClamped(`${today.slice(0, 7)}-01`, index - (months - 1));
    const key = monthDate.slice(0, 7);
    const row = byMonth.get(key);
    const incomeMinor = row?.income ?? 0;
    const expenseMinor = row?.expense ?? 0;
    points.push({
      month: key,
      label: monthLabel(`${key}-01`).split(" ")[0] ?? key,
      incomeMinor,
      expenseMinor,
      netMinor: incomeMinor - expenseMinor,
    });
  }
  return points;
}

export interface DashboardData {
  today: string;
  monthStart: string;
  monthEnd: string;
  monthName: string;
  baseCurrency: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  transferMinor: number;
  netWorth: NetWorth;
  accounts: AccountSummary[];
  budgets: BudgetProgress[];
  budgetSummary: { allocatedMinor: number; spentMinor: number; percentUsed: number; count: number };
  goals: ReturnType<typeof listGoals>;
  goalSummary: ReturnType<typeof goalSummary>;
  bills: BillRow[];
  billSummary: ReturnType<typeof billSummary>;
  recent: TransactionRow[];
  monthlySeries: MonthlyPoint[];
  categoryBreakdown: Array<{ categoryId: string; name: string; color: string; totalMinor: number }>;
  hasData: boolean;
  subscriptions: ReturnType<typeof subscriptionSummary>;
  debts: ReturnType<typeof listDebts>;
}

export function getDashboard(
  db: AppDatabase,
  userId: string,
  timezone: string,
): DashboardData {
  const today = todayIn(timezone);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = endOfMonth(today);
  const baseCurrency = getBaseCurrency(db, userId);

  const counts = getTransactionCounts(db, userId, monthStart, monthEnd);
  const netWorth = getNetWorth(db, userId, today);
  const budgets = listBudgets(db, userId, today);
  const goals = listGoals(db, userId, today);
  const bills = listBills(db, userId, today);
  const subscriptions = listSubscriptions(db, userId, today);
  const debts = listDebts(db, userId);

  const categoryBreakdown = categorySpend(db, userId, monthStart, monthEnd)
    .filter((row) => row.totalMinor > 0)
    .sort((a, b) => b.totalMinor - a.totalMinor);

  const recent = listTransactions(db, userId, { pageSize: 8 }).rows;

  return {
    today,
    monthStart,
    monthEnd,
    monthName: monthLabel(today),
    baseCurrency,
    incomeMinor: counts.incomeMinor,
    expenseMinor: counts.expenseMinor,
    netMinor: counts.incomeMinor - counts.expenseMinor,
    transferMinor: counts.transferMinor,
    netWorth,
    accounts: listAccounts(db, userId),
    budgets,
    budgetSummary: budgetTotals(db, userId, today),
    goals,
    goalSummary: goalSummary(db, userId, today),
    bills,
    billSummary: billSummary(bills, today),
    recent,
    monthlySeries: monthlySeries(db, userId, today),
    categoryBreakdown,
    hasData: counts.count > 0 || netWorth.byCurrency.length > 0,
    subscriptions: subscriptionSummary(subscriptions),
    debts,
  };
}

export interface NetWorthPoint {
  month: string;
  label: string;
  netMinor: number;
}

/** Net worth at each month end, valued at the latest known exchange rates. */
export function netWorthHistory(
  db: AppDatabase,
  userId: string,
  today: string,
  months = 6,
): NetWorthPoint[] {
  const base = getBaseCurrency(db, userId);
  const points: NetWorthPoint[] = [];

  for (let index = months - 1; index >= 0; index -= 1) {
    const monthDate = addMonthsClamped(`${today.slice(0, 7)}-01`, -index);
    const monthEnd = endOfMonth(monthDate);
    const rows = db.all<{ currency: string; total: number }>(
      sql`select la.currency as currency,
                 sum(jl.debit_minor - jl.credit_minor) as total
          from journal_lines jl
          join journal_entries je on je.id = jl.entry_id
          join ledger_accounts la on la.id = jl.ledger_account_id
          where je.user_id = ${userId} and la.is_system = 0 and la.kind in ('asset','liability')
            and je.occurred_on <= ${monthEnd}
          group by la.currency`,
    );
    let net = 0;
    for (const row of rows) {
      const rate = latestRateMicro(db, row.currency, base, today);
      if (rate === null) continue;
      net += convertMinor(row.total, rate, row.currency, base);
    }
    points.push({
      month: monthEnd.slice(0, 7),
      label: monthLabel(`${monthEnd.slice(0, 7)}-01`).split(" ")[0] ?? "",
      netMinor: net,
    });
  }
  return points;
}

export interface AnalyticsData {
  today: string;
  baseCurrency: string;
  monthlySeries: MonthlyPoint[];
  categoryBreakdown: Array<{ categoryId: string; name: string; color: string; totalMinor: number }>;
  topMerchants: Array<{ merchant: string; totalMinor: number; count: number }>;
  budgets: BudgetProgress[];
  netWorthHistory: NetWorthPoint[];
  netWorth: NetWorth;
  savingsTrend: Array<{ month: string; label: string; savedMinor: number }>;
  debtReport: Array<{
    id: string;
    name: string;
    outstandingMinor: number;
    originalMinor: number;
    interestRateBps: number;
    projectedPayoff: string | null;
    monthlyPaymentMinor: number;
  }>;
  savingsRate: number;
  averageMonthlyExpenseMinor: number;
}

export function getAnalytics(
  db: AppDatabase,
  userId: string,
  timezone: string,
  months = 12,
): AnalyticsData {
  const today = todayIn(timezone);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = endOfMonth(today);
  const series = monthlySeries(db, userId, today, months);

  const merchants = db.all<{ merchant: string; totalMinor: number; count: number }>(
    sql`select coalesce(nullif(trim(merchant), ''), 'Unspecified') as merchant,
               sum(base_amount_minor) as totalMinor, count(*) as count
        from transactions
        where user_id = ${userId} and status = 'posted' and type = 'expense'
          and occurred_on >= ${monthStart} and occurred_on <= ${monthEnd}
        group by coalesce(nullif(trim(merchant), ''), 'Unspecified')
        order by totalMinor desc
        limit 6`,
  );

  const savingsRows = db.all<{ month: string; total: number }>(
    sql`select substr(occurred_on,1,7) as month,
               sum(case when direction='contribute' then amount_minor else -amount_minor end) as total
        from goal_contributions
        where user_id = ${userId}
        group by substr(occurred_on,1,7)
        order by month asc`,
  );
  const savingsByMonth = new Map(savingsRows.map((row) => [row.month, row.total]));

  const savingsTrend: Array<{ month: string; label: string; savedMinor: number }> = [];
  let cumulative = 0;
  for (let index = months - 1; index >= 0; index -= 1) {
    const monthDate = addMonthsClamped(`${today.slice(0, 7)}-01`, -index);
    const key = monthDate.slice(0, 7);
    cumulative += savingsByMonth.get(key) ?? 0;
    savingsTrend.push({
      month: key,
      label: monthLabel(`${key}-01`).split(" ")[0] ?? "",
      savedMinor: cumulative,
    });
  }

  const debts = listDebts(db, userId);
  const totalIncome = series.reduce((sum, point) => sum + point.incomeMinor, 0);
  const totalExpense = series.reduce((sum, point) => sum + point.expenseMinor, 0);
  const activeMonths = series.filter((point) => point.incomeMinor > 0 || point.expenseMinor > 0).length;

  return {
    today,
    baseCurrency: getBaseCurrency(db, userId),
    monthlySeries: series,
    categoryBreakdown: categorySpend(db, userId, monthStart, monthEnd)
      .filter((row) => row.totalMinor > 0)
      .sort((a, b) => b.totalMinor - a.totalMinor),
    topMerchants: merchants,
    budgets: listBudgets(db, userId, today),
    netWorthHistory: netWorthHistory(db, userId, today),
    netWorth: getNetWorth(db, userId, today),
    savingsTrend,
    debtReport: debts.map((debt) => ({
      id: debt.id,
      name: debt.name,
      outstandingMinor: debt.outstandingMinor,
      originalMinor: debt.principalMinor,
      interestRateBps: debt.interestRateBps,
      projectedPayoff: debt.projected.estimatedPayoffDate,
      monthlyPaymentMinor: debt.projected.monthlyPaymentMinor,
    })),
    savingsRate: totalIncome > 0 ? ((totalIncome - totalExpense) / totalIncome) * 100 : 0,
    averageMonthlyExpenseMinor: activeMonths > 0 ? Math.round(totalExpense / activeMonths) : 0,
  };
}

export function assertReportCurrency(currency: string, base: string): void {
  if (currency !== base) {
    throw new MoneyError("Reports are produced in your base currency");
  }
}

export function describeMoney(minor: number, currency: string, locale = "en-US"): string {
  return formatMoney(minor, currency, { locale });
}
