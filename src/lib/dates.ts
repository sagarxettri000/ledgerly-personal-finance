/**
 * Calendar-date helpers for financial periods.
 *
 * Financial dates are stored as `YYYY-MM-DD` strings without time components.
 * "Today" is resolved in the user's timezone so a user in Asia/Kathmandu and a
 * user in UTC agree on which day a transaction belongs to.
 */

export const DEFAULT_TIMEZONE = "Asia/Kathmandu";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

/** Current calendar date in a specific IANA timezone. */
export function todayIn(timezone = DEFAULT_TIMEZONE, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addMonthsClamped(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const base = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1));
  base.setUTCMonth(base.getUTCMonth() + months);
  const targetYear = base.getUTCFullYear();
  const targetMonth = base.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const day = Math.min(d ?? 1, lastDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addYears(isoDate: string, years: number): string {
  return addMonthsClamped(isoDate, years * 12);
}

export function startOfMonth(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

export function endOfMonth(isoDate: string): string {
  const [y, m] = isoDate.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
  return `${isoDate.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`;
}

/** Week start (Sunday = 0 by default, matching Nepal's calendar week). */
export function startOfWeek(isoDate: string, weekStartsOn = 0): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  const diff = (date.getUTCDay() - weekStartsOn + 7) % 7;
  date.setUTCDate(date.getUTCDate() - diff);
  return date.toISOString().slice(0, 10);
}

export function endOfWeek(isoDate: string, weekStartsOn = 0): string {
  return addDays(startOfWeek(isoDate, weekStartsOn), 6);
}

export function startOfYear(isoDate: string): string {
  return `${isoDate.slice(0, 4)}-01-01`;
}

export function endOfYear(isoDate: string): string {
  return `${isoDate.slice(0, 4)}-12-31`;
}

export interface Period {
  start: string;
  end: string;
}

export function periodBounds(
  period: "weekly" | "monthly" | "yearly",
  anchor: string,
  weekStartsOn = 0,
): Period {
  switch (period) {
    case "weekly":
      return { start: startOfWeek(anchor, weekStartsOn), end: endOfWeek(anchor, weekStartsOn) };
    case "yearly":
      return { start: startOfYear(anchor), end: endOfYear(anchor) };
    case "monthly":
    default:
      return { start: startOfMonth(anchor), end: endOfMonth(anchor) };
  }
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.UTC(
    Number(fromIso.slice(0, 4)),
    Number(fromIso.slice(5, 7)) - 1,
    Number(fromIso.slice(8, 10)),
  );
  const to = Date.UTC(
    Number(toIso.slice(0, 4)),
    Number(toIso.slice(5, 7)) - 1,
    Number(toIso.slice(8, 10)),
  );
  return Math.round((to - from) / 86_400_000);
}

export function formatDate(
  isoDate: string,
  options: { locale?: string; style?: "short" | "medium" | "long" } = {},
): string {
  const locale = options.locale ?? "en-US";
  const style = options.style ?? "medium";
  const map = {
    short: { month: "short", day: "numeric" } as const,
    medium: { month: "short", day: "numeric", year: "numeric" } as const,
    long: { month: "long", day: "numeric", year: "numeric" } as const,
  };
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  return new Intl.DateTimeFormat(locale, { ...map[style], timeZone: "UTC" }).format(date);
}

export function monthLabel(isoDate: string, locale = "en-US"): string {
  const [y, m] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1));
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function relativeDayLabel(
  dueDate: string,
  today: string,
): { label: string; tone: "muted" | "warning" | "danger" | "success" } {
  const diff = daysBetween(today, dueDate);
  if (diff === 0) return { label: "Due today", tone: "warning" };
  if (diff === 1) return { label: "Due tomorrow", tone: "warning" };
  if (diff > 1) return { label: `Due in ${diff} days`, tone: "muted" };
  if (diff === -1) return { label: "1 day overdue", tone: "danger" };
  return { label: `${Math.abs(diff)} days overdue`, tone: "danger" };
}
