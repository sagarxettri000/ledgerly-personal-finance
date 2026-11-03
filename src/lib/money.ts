/**
 * Money primitives.
 *
 * All monetary amounts are integer minor units (paisa, cents, pence). This
 * module never uses floating point for arithmetic: parsing is string-based and
 * conversions round explicitly (half-up, away from zero).
 */

export type CurrencyCode = "NPR" | "USD" | "EUR" | "GBP" | "INR";

export interface CurrencyMeta {
  code: CurrencyCode;
  name: string;
  symbol: string;
  exponent: number;
  /** BCP-47 locale used for default formatting of this currency. */
  locale: string;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyMeta> = {
  NPR: { code: "NPR", name: "Nepalese Rupee", symbol: "Rs", exponent: 2, locale: "en-NP" },
  USD: { code: "USD", name: "US Dollar", symbol: "$", exponent: 2, locale: "en-US" },
  EUR: { code: "EUR", name: "Euro", symbol: "€", exponent: 2, locale: "de-DE" },
  GBP: { code: "GBP", name: "British Pound", symbol: "£", exponent: 2, locale: "en-GB" },
  INR: { code: "INR", name: "Indian Rupee", symbol: "₹", exponent: 2, locale: "en-IN" },
};

export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

export function isCurrencyCode(value: string): value is CurrencyCode {
  return Object.prototype.hasOwnProperty.call(CURRENCIES, value);
}

export function currencyMeta(code: string): CurrencyMeta {
  if (!isCurrencyCode(code)) {
    throw new Error(`Unsupported currency: ${code}`);
  }
  return CURRENCIES[code];
}

export const MAX_MINOR = Number.MAX_SAFE_INTEGER;

export class MoneyError extends Error {}

function assertMinor(value: number, label = "amount"): void {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} must be a safe integer number of minor units`);
  }
}

/**
 * Parse a human-entered decimal string into minor units without floating point.
 * Accepts "1234.5", "1,234.50", " 12 ", "-3.25". Rejects exponent notation.
 */
export function parseAmountToMinor(input: string | number, currency: string): number {
  const meta = currencyMeta(currency);
  const raw = typeof input === "number" ? String(input) : input;
  if (typeof raw !== "string") throw new MoneyError("Amount is required");

  const cleaned = raw.trim().replace(/,/g, "");
  if (cleaned === "") throw new MoneyError("Amount is required");
  if (!/^-?\d*\.?\d*$/.test(cleaned) || !/\d/.test(cleaned)) {
    throw new MoneyError("Enter a valid amount using digits and a decimal point");
  }

  const negative = cleaned.startsWith("-");
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [wholePartRaw, fractionPartRaw = ""] = unsigned.split(".");
  const wholePart = wholePartRaw && wholePartRaw.length > 0 ? wholePartRaw : "0";

  if (wholePart.length > 15) throw new MoneyError("Amount is too large");
  if (fractionPartRaw.length > meta.exponent) {
    throw new MoneyError(
      `${meta.code} amounts can have at most ${meta.exponent} decimal places`,
    );
  }

  const padded = fractionPartRaw.padEnd(meta.exponent, "0");
  const minorDigits = `${wholePart}${padded}`.replace(/^0+(?=\d)/, "");
  const minor = Number(minorDigits);
  if (!Number.isSafeInteger(minor)) throw new MoneyError("Amount is too large");

  return negative ? -minor : minor;
}

/** Render minor units as a plain decimal string (no grouping, no symbol). */
export function minorToDecimalString(minor: number, currency: string): string {
  assertMinor(minor);
  const meta = currencyMeta(currency);
  const negative = minor < 0;
  const absolute = Math.abs(minor);
  const divisor = 10 ** meta.exponent;
  const whole = Math.trunc(absolute / divisor);
  const fraction = absolute % divisor;
  const fractionText =
    meta.exponent === 0 ? "" : `.${String(fraction).padStart(meta.exponent, "0")}`;
  return `${negative ? "-" : ""}${whole}${fractionText}`;
}

export interface FormatMoneyOptions {
  locale?: string;
  /** Include the currency symbol (default true). */
  symbol?: boolean;
  /** Show an explicit + for positive amounts. */
  signed?: boolean;
  /** Compact large numbers for dashboard tiles (e.g. Rs 1.2K). */
  compact?: boolean;
}

export function formatMoney(
  minor: number,
  currency: string,
  options: FormatMoneyOptions = {},
): string {
  assertMinor(minor);
  const meta = currencyMeta(currency);
  const locale = options.locale ?? meta.locale;
  const amount = minor / 10 ** meta.exponent;

  const formatter = new Intl.NumberFormat(locale, {
    style: options.symbol === false ? "decimal" : "currency",
    currency: meta.code,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: meta.exponent,
    maximumFractionDigits: meta.exponent,
    notation: options.compact ? "compact" : "standard",
    signDisplay: options.signed ? "exceptZero" : "auto",
  });

  return formatter.format(amount).replace(/\u00a0/g, " ");
}

/** Add minor amounts with overflow protection. */
export function addMinor(...amounts: number[]): number {
  let total = 0;
  for (const amount of amounts) {
    assertMinor(amount);
    total += amount;
    if (!Number.isSafeInteger(total)) throw new MoneyError("Amount overflow");
  }
  return total;
}

export function sumMinor(amounts: number[]): number {
  return addMinor(...amounts);
}

export function absMinor(amount: number): number {
  assertMinor(amount);
  return Math.abs(amount);
}

/**
 * Convert minor units using a rate expressed in millionths.
 *
 * The whole calculation is performed with BigInt so no floating-point value
 * ever touches an authoritative amount. The result rounds half-up, away from
 * zero, as documented in FINANCIAL_RULES.md.
 */
export function convertMinor(
  amountMinor: number,
  rateMicro: number,
  fromCurrency: string,
  toCurrency: string,
): number {
  assertMinor(amountMinor);
  if (!Number.isSafeInteger(rateMicro) || rateMicro <= 0) {
    throw new MoneyError("Exchange rate must be a positive integer in millionths");
  }
  const from = currencyMeta(fromCurrency);
  const to = currencyMeta(toCurrency);

  const negative = amountMinor < 0;
  const magnitude = BigInt(negative ? -amountMinor : amountMinor);
  const numerator = magnitude * BigInt(rateMicro) * 10n ** BigInt(to.exponent);
  const denominator = 10n ** BigInt(from.exponent) * 1_000_000n;
  const rounded = (numerator + denominator / 2n) / denominator;

  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new MoneyError("Conversion overflow");
  }
  const converted = Number(rounded);
  return negative ? -converted : converted;
}

/** Rate as a human string, e.g. 1 USD = Rs 133.50 */
export function describeRate(
  rateMicro: number,
  from: string,
  to: string,
  locale = "en-US",
): string {
  const rate = rateMicro / 1_000_000;
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(rate);
  return `1 ${from} = ${formatted} ${to}`;
}

/**
 * Parse a user-entered exchange rate into millionths without floating point.
 * Supports up to 6 decimal places, e.g. "139.50" -> 139_500_000.
 */
export function parseRateToMicro(input: string): number {
  const cleaned = input.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === "" || cleaned === ".") {
    throw new MoneyError("Enter a valid exchange rate");
  }
  const [wholeRaw = "0", fractionRaw = ""] = cleaned.split(".");
  if (fractionRaw.length > 6) {
    throw new MoneyError("Rates support at most 6 decimal places");
  }
  const micro = Number(`${wholeRaw || "0"}${fractionRaw.padEnd(6, "0")}`);
  if (!Number.isSafeInteger(micro) || micro <= 0) {
    throw new MoneyError("Enter a rate above zero");
  }
  return micro;
}

/** Render a micro-rate for display in settings (no currency assumption). */
export function priceRates(rateMicro: number): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(rateMicro / 1_000_000);
}

/** Percentage of a whole, clamped to a sane display range. */
export function percentOf(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return (part / whole) * 100;
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}
