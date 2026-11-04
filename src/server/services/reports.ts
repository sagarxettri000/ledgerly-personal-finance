import { sql } from "drizzle-orm";
import { queryRows, type AppDatabase } from "@/server/db/client";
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

async function latestRateMicro(
  db: AppDatabase,
  from: string,
  to: string,
  today: string,
): Promise<number | null> {
  if (from === to) return 1_000_000;
  const rate = await resolveRate(db, from, to, today);
  return rate?.rateMicro ?? null;
}

export async function getNetWorth(
  db: AppDatabase,
  userId: string,
  today: string,
): Promise<NetWorth> {
  const [base, balances] = await Promise.all([
    getBaseCurrency(db, userId),
    queryRows<{ currency: string; kind: string; total: number }>(
      db,
    sql`select la.currency as currency, la.kind as kind,
               sum(jl.debit_minor - jl.credit_minor) as total
        from journal_lines jl
        join journal_entries je on je.id = jl.entry_id
        join ledger_accounts la on la.id = jl.ledger_account_id
        where je.user_id = ${userId} and la.is_system = false
        group by la.currency, la.kind`,
    ),
  ]);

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

  const rateEntries = await Promise.all(
    [...byCurrencyMap].map(async ([currency]) => [
      currency,
      await latestRateMicro(db, currency, base, today),
    ] as const),
  );
  const rates = new Map(rateEntries);

  for (const [currency, bucket] of byCurrencyMap) {
    byCurrency.push({ currency, amountMinor: bucket.assets - bucket.liabilities });
    const rate = rates.get(currency) ?? null;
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

export async function monthlySeries(
  db: AppDatabase,
  userId: string,
  today: string,
  months = 12,
): Promise<MonthlyPoint[]> {
  const start = addMonthsClamped(`${today.slice(0, 7)}-01`, -(months - 1));
  const rows = await queryRows<{ month: string; income: number; expense: number }>(
    db,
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
  goals: Awaited<ReturnType<typeof listGoals>>;
  goalSummary: Awaited<ReturnType<typeof goalSummary>>;
  bills: BillRow[];
  billSummary: ReturnType<typeof billSummary>;
  recent: TransactionRow[];
  monthlySeries: MonthlyPoint[];
  categoryBreakdown: Array<{ categoryId: string; name: string; color: string; totalMinor: number }>;
  hasData: boolean;
  subscriptions: ReturnType<typeof subscriptionSummary>;
  debts: Awaited<ReturnType<typeof listDebts>>;
}

export async function getDashboard(
  db: AppDatabase,
  userId: string,
  timezone: string,
): Promise<DashboardData> {
  const today = todayIn(timezone);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = endOfMonth(today);
  const [
    baseCurrency,
    counts,
    netWorth,
    budgets,
    goals,
    bills,
    subscriptions,
    debts,
    categoryRows,
    recentResult,
    accounts,
    budgetSummary,
    goalSummaryData,
    monthlyPoints,
  ] = await Promise.all([
    getBaseCurrency(db, userId),
    getTransactionCounts(db, userId, monthStart, monthEnd),
    getNetWorth(db, userId, today),
    listBudgets(db, userId, today),
    listGoals(db, userId, today),
    listBills(db, userId, today),
    listSubscriptions(db, userId, today),
    listDebts(db, userId),
    categorySpend(db, userId, monthStart, monthEnd),
    listTransactions(db, userId, { pageSize: 8 }),
    listAccounts(db, userId),
    budgetTotals(db, userId, today),
    goalSummary(db, userId, today),
    monthlySeries(db, userId, today),
  ]);

  const categoryBreakdown = categoryRows
    .filter((row) => row.totalMinor > 0)
    .sort((a, b) => b.totalMinor - a.totalMinor);

  const recent = recentResult.rows;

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
    accounts,
    budgets,
    budgetSummary,
    goals,
    goalSummary: goalSummaryData,
    bills,
    billSummary: billSummary(bills, today),
    recent,
    monthlySeries: monthlyPoints,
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
export async function netWorthHistory(
  db: AppDatabase,
  userId: string,
  today: string,
  months = 6,
): Promise<NetWorthPoint[]> {
  const base = await getBaseCurrency(db, userId);
  const points: NetWorthPoint[] = [];

  for (let index = months - 1; index >= 0; index -= 1) {
    const monthDate = addMonthsClamped(`${today.slice(0, 7)}-01`, -index);
    const monthEnd = endOfMonth(monthDate);
    const rows = await queryRows<{ currency: string; total: number }>(
      db,
      sql`select la.currency as currency,
                 sum(jl.debit_minor - jl.credit_minor) as total
          from journal_lines jl
          join journal_entries je on je.id = jl.entry_id
          join ledger_accounts la on la.id = jl.ledger_account_id
          where je.user_id = ${userId} and la.is_system = false and la.kind in ('asset','liability')
            and je.occurred_on <= ${monthEnd}
          group by la.currency`,
    );
    let net = 0;
    for (const row of rows) {
      const rate = await latestRateMicro(db, row.currency, base, today);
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

export async function getAnalytics(
  db: AppDatabase,
  userId: string,
  timezone: string,
  months = 12,
): Promise<AnalyticsData> {
  const today = todayIn(timezone);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = endOfMonth(today);
  const [series, merchants, savingsRows, debts, baseCurrency, categories, budgets, history, netWorth] =
    await Promise.all([
      monthlySeries(db, userId, today, months),
      queryRows<{ merchant: string; totalMinor: number; count: number }>(
        db,
        sql`select coalesce(nullif(trim(merchant), ''), 'Unspecified') as merchant,
                   sum(base_amount_minor) as "totalMinor", count(*) as count
            from transactions
            where user_id = ${userId} and status = 'posted' and type = 'expense'
              and occurred_on >= ${monthStart} and occurred_on <= ${monthEnd}
            group by coalesce(nullif(trim(merchant), ''), 'Unspecified')
            order by sum(base_amount_minor) desc
            limit 6`,
      ),
      queryRows<{ month: string; total: number }>(
        db,
        sql`select substr(occurred_on,1,7) as month,
                   sum(case when direction='contribute' then amount_minor else -amount_minor end) as total
            from goal_contributions
            where user_id = ${userId}
            group by substr(occurred_on,1,7)
            order by month asc`,
      ),
      listDebts(db, userId),
      getBaseCurrency(db, userId),
      categorySpend(db, userId, monthStart, monthEnd),
      listBudgets(db, userId, today),
      netWorthHistory(db, userId, today),
      getNetWorth(db, userId, today),
    ]);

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

  const totalIncome = series.reduce((sum, point) => sum + point.incomeMinor, 0);
  const totalExpense = series.reduce((sum, point) => sum + point.expenseMinor, 0);
  const activeMonths = series.filter((point) => point.incomeMinor > 0 || point.expenseMinor > 0).length;

  return {
    today,
    baseCurrency,
    monthlySeries: series,
    categoryBreakdown: categories
      .filter((row) => row.totalMinor > 0)
      .sort((a, b) => b.totalMinor - a.totalMinor),
    topMerchants: merchants,
    budgets,
    netWorthHistory: history,
    netWorth,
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
