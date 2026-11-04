import { getCurrentUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { CURRENCY_CODES, currencyMeta } from "@/lib/money";
import { listAccounts } from "@/server/services/accounts";
import { listCategories } from "@/server/services/users";
import { listTransactions } from "@/server/services/transactions";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to prepare offline access." }, { status: 401 });

  const db = await getDb();
  const [accounts, categoryRows, transactionPage] = await Promise.all([
    listAccounts(db, user.userId),
    listCategories(db, user.userId),
    listTransactions(db, user.userId, { page: 1, pageSize: 50 }),
  ]);
  const currencyExponents = Object.fromEntries(
    CURRENCY_CODES.map((code) => [code, currencyMeta(code).exponent]),
  );

  return Response.json(
    {
      userId: user.userId,
      displayName: user.displayName,
      baseCurrency: user.baseCurrency,
      timezone: user.timezone,
      fetchedAt: Date.now(),
      currencyExponents,
      accounts: accounts
        .filter((account) => !account.archivedAt)
        .map(({ id, name, currency, classification, balanceMinor }) => ({
          id,
          name,
          currency,
          currencyExponent: currencyMeta(currency).exponent,
          classification,
          balanceMinor,
        })),
      categories: categoryRows
        .filter((category) => !category.archivedAt)
        .map(({ id, name, kind }) => ({ id, name, kind })),
      transactions: transactionPage.rows.map(
        ({ id, type, occurredOn, description, amountMinor, currency, accountId, accountName }) => ({
          id,
          type,
          occurredOn,
          description,
          amountMinor,
          currency,
          accountId,
          accountName,
        }),
      ),
    },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
