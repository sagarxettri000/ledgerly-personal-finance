import { eq } from "drizzle-orm";
import type { AppDatabase } from "./client";
import { accountTypes, currencies, exchangeRates } from "./schema";
import { CURRENCY_CODES, CURRENCIES } from "@/lib/money";

/**
 * Reference data that is not user-owned. Idempotent: safe to run repeatedly.
 */
export async function seedReferenceData(db: AppDatabase): Promise<void> {
  const now = Date.now();

  for (const code of CURRENCY_CODES) {
    const meta = CURRENCIES[code];
    await db
      .insert(currencies)
      .values({
        code: meta.code,
        name: meta.name,
        symbol: meta.symbol,
        exponent: meta.exponent,
        locale: meta.locale,
      })
      .onConflictDoUpdate({
        target: currencies.code,
        set: { name: meta.name, symbol: meta.symbol, exponent: meta.exponent, locale: meta.locale },
      });
  }

  const types = [
    { code: "cash", label: "Cash", classification: "asset", icon: "banknote", sortOrder: 1 },
    { code: "bank", label: "Bank account", classification: "asset", icon: "landmark", sortOrder: 2 },
    { code: "savings", label: "Savings", classification: "asset", icon: "piggy-bank", sortOrder: 3 },
    { code: "wallet", label: "Digital wallet", classification: "asset", icon: "smartphone", sortOrder: 4 },
    { code: "investment", label: "Investment", classification: "asset", icon: "trending-up", sortOrder: 5 },
    { code: "credit_card", label: "Credit card", classification: "liability", icon: "credit-card", sortOrder: 6 },
    { code: "loan", label: "Loan", classification: "liability", icon: "receipt", sortOrder: 7 },
    { code: "other", label: "Other", classification: "asset", icon: "wallet", sortOrder: 8 },
  ];

  for (const type of types) {
    await db
      .insert(accountTypes)
      .values(type)
      .onConflictDoUpdate({
        target: accountTypes.code,
        set: {
          label: type.label,
          classification: type.classification,
          icon: type.icon,
          sortOrder: type.sortOrder,
        },
      });
  }

  // Seed indicative USD-based rates so demo/imported multi-currency data has a
  // starting point. These are manual reference rates and are clearly marked as
  // such; real rates are entered by the user or a future rate provider.
  const seedRates: Array<{ base: string; quote: string; rateMicro: number }> = [
    { base: "USD", quote: "NPR", rateMicro: 139_500_000 },
    { base: "USD", quote: "INR", rateMicro: 83_500_000 },
    { base: "USD", quote: "EUR", rateMicro: 920_000 },
    { base: "USD", quote: "GBP", rateMicro: 790_000 },
  ];

  for (const rate of seedRates) {
    const id = `${rate.base}-${rate.quote}-2026-01-01`;
    const existing = await db
      .select({ id: exchangeRates.id })
      .from(exchangeRates)
      .where(eq(exchangeRates.id, id))
      .limit(1);
    if (existing.length > 0) continue;
    await db
      .insert(exchangeRates)
      .values({
        id,
        base: rate.base,
        quote: rate.quote,
        rateMicro: rate.rateMicro,
        asOf: "2026-01-01",
        source: "reference",
        createdAt: now,
      })
      .onConflictDoNothing();
  }
}
