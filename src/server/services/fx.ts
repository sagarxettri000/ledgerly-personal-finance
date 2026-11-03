import { randomUUID } from "node:crypto";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { exchangeRates } from "@/server/db/schema";
import { MoneyError, convertMinor, isCurrencyCode } from "@/lib/money";

export type RateSource = "identity" | "direct" | "inverse" | "cross";

export interface ResolvedRate {
  rateMicro: number;
  source: RateSource;
  asOf: string | null;
}

function latestRate(
  db: AppDatabase,
  base: string,
  quote: string,
  asOf: string,
  userId: string | null,
): { rateMicro: number; asOf: string } | null {
  // User-entered rates are stored with source 'manual:<userId>' and take
  // precedence over reference rates on the same date.
  const rows = db
    .select({
      rateMicro: exchangeRates.rateMicro,
      asOf: exchangeRates.asOf,
      source: exchangeRates.source,
    })
    .from(exchangeRates)
    .where(
      and(
        eq(exchangeRates.base, base),
        eq(exchangeRates.quote, quote),
        lte(exchangeRates.asOf, asOf),
      ),
    )
    .orderBy(sql`${exchangeRates.asOf} desc`, sql`${exchangeRates.createdAt} desc`)
    .all();

  const preferred = rows.find((row) =>
    userId ? row.source === `manual:${userId}` || row.source === "reference" : true,
  );
  const chosen = preferred ?? rows[0];
  return chosen ? { rateMicro: chosen.rateMicro, asOf: chosen.asOf } : null;
}

/**
 * Resolve an exchange rate as of a calendar date, preserving the rate used for
 * historical entries. Never invents a rate: returns null when nothing is known.
 */
export function resolveRate(
  db: AppDatabase,
  from: string,
  to: string,
  asOf: string,
  userId: string | null = null,
): ResolvedRate | null {
  if (!isCurrencyCode(from) || !isCurrencyCode(to)) return null;
  if (from === to) return { rateMicro: 1_000_000, source: "identity", asOf };

  const direct = latestRate(db, from, to, asOf, userId);
  if (direct) return { rateMicro: direct.rateMicro, source: "direct", asOf: direct.asOf };

  const inverse = latestRate(db, to, from, asOf, userId);
  if (inverse && inverse.rateMicro > 0) {
    return {
      rateMicro: Math.round(1_000_000_000_000 / inverse.rateMicro),
      source: "inverse",
      asOf: inverse.asOf,
    };
  }

  // One intermediate hop (via USD, the reference currency for seeded rates).
  if (from !== "USD" && to !== "USD") {
    const first = latestRate(db, from, "USD", asOf, userId);
    const second = latestRate(db, "USD", to, asOf, userId);
    if (first && second) {
      return {
        rateMicro: Math.round((first.rateMicro * second.rateMicro) / 1_000_000),
        source: "cross",
        asOf: first.asOf < second.asOf ? first.asOf : second.asOf,
      };
    }
  }

  return null;
}

export function requireRate(
  db: AppDatabase,
  from: string,
  to: string,
  asOf: string,
  userId: string | null = null,
): ResolvedRate {
  const rate = resolveRate(db, from, to, asOf, userId);
  if (!rate) {
    throw new MoneyError(
      `No exchange rate available for ${from} → ${to} on ${asOf}. Add a rate in Settings before recording this transaction.`,
    );
  }
  return rate;
}

export function convertToBase(
  db: AppDatabase,
  amountMinor: number,
  from: string,
  base: string,
  asOf: string,
  userId: string | null = null,
): { amountMinor: number; rateMicro: number; asOf: string | null } {
  const rate = requireRate(db, from, base, asOf, userId);
  return {
    amountMinor: convertMinor(amountMinor, rate.rateMicro, from, base),
    rateMicro: rate.rateMicro,
    asOf: rate.asOf,
  };
}

export function listRates(db: AppDatabase): Array<{
  id: string;
  base: string;
  quote: string;
  rateMicro: number;
  asOf: string;
  source: string;
}> {
  return db
    .select({
      id: exchangeRates.id,
      base: exchangeRates.base,
      quote: exchangeRates.quote,
      rateMicro: exchangeRates.rateMicro,
      asOf: exchangeRates.asOf,
      source: exchangeRates.source,
    })
    .from(exchangeRates)
    .orderBy(asc(exchangeRates.base), asc(exchangeRates.quote), sql`${exchangeRates.asOf} desc`)
    .all();
}

export function upsertRate(
  db: AppDatabase,
  input: {
    userId: string;
    base: string;
    quote: string;
    rateMicro: number;
    asOf: string;
  },
): void {
  if (input.base === input.quote) {
    throw new MoneyError("Choose two different currencies");
  }
  if (!Number.isSafeInteger(input.rateMicro) || input.rateMicro <= 0) {
    throw new MoneyError("Rate must be greater than zero");
  }
  const id = randomUUID();
  db.insert(exchangeRates)
    .values({
      id,
      base: input.base,
      quote: input.quote,
      rateMicro: input.rateMicro,
      asOf: input.asOf,
      source: `manual:${input.userId}`,
      createdAt: Date.now(),
    })
    .onConflictDoUpdate({
      target: [exchangeRates.base, exchangeRates.quote, exchangeRates.asOf],
      set: { rateMicro: input.rateMicro, source: `manual:${input.userId}` },
    })
    .run();
}
