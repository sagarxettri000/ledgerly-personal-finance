"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney } from "@/lib/money";

const AXIS = { fontSize: 11, fill: "#999999" };
const GRID = "#E7E9EC";

function currencyTick(value: number, currency: string): string {
  const minor = Math.round(value);
  const compact = Math.abs(minor) >= 100_000_00;
  return formatMoney(minor, currency, { compact, symbol: true });
}

interface SeriesPoint {
  label: string;
  incomeMinor: number;
  expenseMinor: number;
}

export function CashflowChart({
  data,
  currency,
  height = 240,
}: {
  data: SeriesPoint[];
  currency: string;
  height?: number;
}) {
  const description = data
    .map(
      (point) =>
        `${point.label}: income ${formatMoney(point.incomeMinor, currency)}, expenses ${formatMoney(point.expenseMinor, currency)}`,
    )
    .join("; ");
  // Recharts picks an arbitrary 0–4 domain for all-zero series, which renders
  // meaningless "Rs 0.01" ticks. Pin a readable domain until data exists.
  const hasValues = data.some((point) => point.incomeMinor > 0 || point.expenseMinor > 0);

  return (
    <div>
      <div style={{ height }} role="img" aria-label={`Monthly cash flow. ${description}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }} barGap={2}>
            <XAxis dataKey="label" tick={AXIS} axisLine={{ stroke: GRID }} tickLine={false} />
            <YAxis
              tick={AXIS}
              axisLine={false}
              tickLine={false}
              width={62}
              domain={hasValues ? [0, "auto"] : [0, 100]}
              tickFormatter={(value: number) => currencyTick(value, currency)}
            />
            <Tooltip
              cursor={{ fill: "rgba(57,158,216,0.06)" }}
              contentStyle={{
                borderRadius: 12,
                border: "1px solid #E7E9EC",
                fontSize: 12,
                boxShadow: "0 18px 40px -24px rgba(23,23,23,0.3)",
              }}
              formatter={(value, name) => [
                formatMoney(Number(value ?? 0), currency),
                name === "incomeMinor" ? "Income" : "Expenses",
              ]}
            />
            <Bar dataKey="incomeMinor" fill="#30568A" radius={[4, 4, 0, 0]} maxBarSize={18} />
            <Bar dataKey="expenseMinor" fill="#399ED8" radius={[4, 4, 0, 0]} maxBarSize={18} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex items-center gap-4 text-[11px] font-medium text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-navy" aria-hidden="true" /> Income
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-sky" aria-hidden="true" /> Expenses
        </span>
      </div>
    </div>
  );
}

export function NetWorthChart({
  data,
  currency,
  height = 200,
}: {
  data: Array<{ label: string; netMinor: number }>;
  currency: string;
  height?: number;
}) {
  return (
    <div style={{ height }} role="img" aria-label="Net worth trend over recent months">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#399ED8" stopOpacity={0.32} />
              <stop offset="100%" stopColor="#399ED8" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
          <YAxis
            tick={AXIS}
            axisLine={false}
            tickLine={false}
            width={66}
            tickFormatter={(value: number) => currencyTick(value, currency)}
          />
          <Tooltip
            contentStyle={{ borderRadius: 12, border: "1px solid #E7E9EC", fontSize: 12 }}
            formatter={(value) => [formatMoney(Number(value ?? 0), currency), "Net worth"]}
          />
          <Area
            type="monotone"
            dataKey="netMinor"
            stroke="#30568A"
            strokeWidth={2.5}
            fill="url(#netWorthFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CategoryDonut({
  data,
  currency,
  height = 220,
}: {
  data: Array<{ name: string; color: string; totalMinor: number }>;
  currency: string;
  height?: number;
}) {
  const total = data.reduce((sum, row) => sum + row.totalMinor, 0);
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div style={{ height, width: height }} role="img" aria-label="Spending by category">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="totalMinor"
              nameKey="name"
              innerRadius="58%"
              outerRadius="88%"
              paddingAngle={2}
              strokeWidth={0}
            >
              {data.map((row) => (
                <Cell key={row.name} fill={row.color} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{ borderRadius: 12, border: "1px solid #E7E9EC", fontSize: 12 }}
              formatter={(value, name) => [
                `${formatMoney(Number(value ?? 0), currency)} · ${
                  total > 0 ? Math.round((Number(value) / total) * 100) : 0
                }%`,
                String(name),
              ]}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="w-full space-y-2">
        {data.slice(0, 6).map((row) => (
          <li key={row.name} className="flex items-center justify-between gap-3 text-[13px]">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: row.color }}
                aria-hidden="true"
              />
              <span className="truncate text-ink">{row.name}</span>
            </span>
            <span className="tabular shrink-0 text-muted">
              {total > 0 ? Math.round((row.totalMinor / total) * 100) : 0}%
            </span>
          </li>
        ))}
        {data.length === 0 ? <li className="text-[13px] text-muted">No spending yet this month.</li> : null}
      </ul>
    </div>
  );
}

export function SavingsTrend({
  data,
  currency,
  height = 160,
}: {
  data: Array<{ label: string; savedMinor: number }>;
  currency: string;
  height?: number;
}) {
  return (
    <div style={{ height }} role="img" aria-label="Cumulative savings goal progress">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 10, left: -18, bottom: 0 }}>
          <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
          <YAxis
            tick={AXIS}
            axisLine={false}
            tickLine={false}
            width={64}
            tickFormatter={(value: number) => currencyTick(value, currency)}
          />
          <Tooltip
            contentStyle={{ borderRadius: 12, border: "1px solid #E7E9EC", fontSize: 12 }}
            formatter={(value) => [formatMoney(Number(value ?? 0), currency), "Saved"]}
          />
          <Line
            type="monotone"
            dataKey="savedMinor"
            stroke="#171717"
            strokeWidth={2}
            dot={{ r: 3, fill: "#171717" }}
            activeDot={{ r: 5 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
