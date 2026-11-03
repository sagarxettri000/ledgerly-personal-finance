import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Download, Filter, Plus, Search } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { listTransactions, type TransactionFilters } from "@/server/services/transactions";
import { listAccounts } from "@/server/services/accounts";
import { listCategories } from "@/server/services/users";
import { formatDate, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  Input,
  Label,
  PageHeader,
  Select,
} from "@/components/ui";
import { Modal } from "@/components/modal";
import { TransactionForm } from "@/components/transaction-form";
import { createTransactionAction } from "@/server/actions/finance";

export const metadata: Metadata = { title: "Transactions" };

const TYPE_LABEL: Record<string, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  refund: "Refund",
  adjustment: "Adjustment",
  reversal: "Reversal",
};

function pageHref(
  params: Record<string, string | undefined>,
  page: number,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value && key !== "page") search.set(key, value);
  }
  if (page > 1) search.set("page", String(page));
  const query = search.toString();
  return query ? `/transactions?${query}` : "/transactions";
}

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const read = (key: string): string | undefined => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const filters: TransactionFilters = {
    search: read("search"),
    type: read("type") as TransactionFilters["type"],
    accountId: read("accountId"),
    categoryId: read("categoryId"),
    from: read("from"),
    to: read("to"),
    status: (read("status") as "posted" | "voided" | "all") ?? "posted",
    page: Number(read("page") ?? "1") || 1,
    pageSize: 20,
  };

  const db = await getDb();
  const [result, accounts, categoryRows] = await Promise.all([
    listTransactions(db, user.userId, filters),
    listAccounts(db, user.userId),
    listCategories(db, user.userId),
  ]);
  const categories = categoryRows.filter((row) => !row.archivedAt);
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const hasFilters = Boolean(
    filters.search || filters.type || filters.accountId || filters.categoryId || filters.from || filters.to,
  );
  const queryParams = {
    search: read("search"),
    type: read("type"),
    accountId: read("accountId"),
    categoryId: read("categoryId"),
    from: read("from"),
    to: read("to"),
    status: filters.status === "posted" ? undefined : filters.status,
  };

  return (
    <div>
      <PageHeader
        eyebrow="Activity"
        title="Transactions"
        description="Every row is backed by a balanced journal entry. Edit or void a transaction and the correction is recorded, never hidden."
        actions={
          <>
            <ButtonLink href="/api/export/transactions" variant="secondary" size="sm">
              <Download size={15} aria-hidden="true" />
              Export CSV
            </ButtonLink>
            <Modal
              title="Add a transaction"
              description="Income, spending, transfer, refund or balance adjustment."
              wide
              trigger={
                <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-white hover:bg-ink/85">
                  <Plus size={15} aria-hidden="true" />
                  New transaction
                </span>
              }
            >
              <TransactionForm
                action={createTransactionAction}
                accounts={accounts.map((account) => ({
                  id: account.id,
                  name: account.name,
                  currency: account.currency,
                  classification: account.classification,
                }))}
                categories={categories.map((category) => ({
                  id: category.id,
                  name: category.name,
                  kind: category.kind as "income" | "expense",
                }))}
                today={todayIn(user.timezone)}
              />
            </Modal>
          </>
        }
      />

      <Card className="mb-5">
        <form method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
          <div className="lg:col-span-2">
            <Label htmlFor="search">Search</Label>
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden="true" />
              <Input
                id="search"
                name="search"
                defaultValue={filters.search}
                placeholder="Description, merchant or note"
                className="pl-9"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="type">Type</Label>
            <Select id="type" name="type" defaultValue={filters.type ?? ""}>
              <option value="">All types</option>
              {Object.entries(TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="accountId">Account</Label>
            <Select id="accountId" name="accountId" defaultValue={filters.accountId ?? ""}>
              <option value="">All accounts</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="from">From</Label>
            <Input id="from" name="from" type="date" defaultValue={filters.from} />
          </div>
          <div>
            <Label htmlFor="to">To</Label>
            <Input id="to" name="to" type="date" defaultValue={filters.to} />
          </div>
          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-6">
            <Button type="submit" size="sm">
              <Filter size={14} aria-hidden="true" />
              Apply filters
            </Button>
            {hasFilters ? (
              <ButtonLink href="/transactions" variant="ghost" size="sm">
                Clear
              </ButtonLink>
            ) : null}
            <span className="ml-auto text-[12px] text-muted">
              {result.total} transaction{result.total === 1 ? "" : "s"}
            </span>
          </div>
        </form>
      </Card>

      {result.rows.length === 0 ? (
        <EmptyState
          icon={<Search size={20} />}
          title={hasFilters ? "No transactions match those filters" : "No transactions yet"}
          description={
            hasFilters
              ? "Try widening the date range or clearing a filter."
              : "Record your first expense or income, and it will appear here with its ledger entry."
          }
        />
      ) : (
        <>
          <Card className="hidden p-0 sm:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <caption className="sr-only">
                  Transactions for {user.displayName}, page {result.page} of {totalPages}
                </caption>
                <thead>
                  <tr className="border-b border-line text-[11px] uppercase tracking-wide text-muted">
                    <th scope="col" className="px-5 py-3 font-semibold">Date</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Description</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Category</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Account</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Amount</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {result.rows.map((txn) => {
                    const incoming = txn.type === "income" || txn.type === "refund";
                    return (
                      <tr key={txn.id} className="transition-colors hover:bg-canvas/60">
                        <td className="whitespace-nowrap px-5 py-3 text-muted">
                          {formatDate(txn.occurredOn)}
                        </td>
                        <td className="px-3 py-3">
                          <Link href={`/transactions/${txn.id}`} className="font-semibold text-ink hover:text-navy hover:underline">
                            {txn.description}
                          </Link>
                          <p className="text-[11.5px] text-muted">
                            {txn.merchant || TYPE_LABEL[txn.type]}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-muted">{txn.categoryName ?? "—"}</td>
                        <td className="px-3 py-3 text-muted">
                          {txn.accountName ?? "—"}
                          {txn.counterAccountName ? ` → ${txn.counterAccountName}` : ""}
                        </td>
                        <td className="tabular whitespace-nowrap px-3 py-3 text-right font-semibold">
                          <span className={incoming ? "text-positive" : txn.type === "transfer" ? "text-muted" : "text-ink"}>
                            {txn.type === "transfer" ? "" : incoming ? "+" : "−"}
                            {formatMoney(txn.amountMinor, txn.currency)}
                          </span>
                          {txn.currency !== txn.baseCurrency ? (
                            <span className="block text-[10.5px] font-normal text-faint">
                              ≈ {formatMoney(txn.baseAmountMinor, txn.baseCurrency)}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Badge tone={txn.status === "voided" ? "danger" : "positive"}>
                            {txn.status === "voided" ? "Voided" : "Posted"}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <ul className="space-y-2 sm:hidden">
            {result.rows.map((txn) => {
              const incoming = txn.type === "income" || txn.type === "refund";
              return (
                <li key={txn.id}>
                  <Link
                    href={`/transactions/${txn.id}`}
                    className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3.5"
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${incoming ? "bg-positive-soft text-positive" : "bg-sky-soft text-navy"}`}>
                      {incoming ? <ArrowDownLeft size={16} aria-hidden="true" /> : <ArrowUpRight size={16} aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">{txn.description}</span>
                      <span className="block truncate text-[11.5px] text-muted">
                        {formatDate(txn.occurredOn)} · {txn.accountName ?? "—"}
                      </span>
                    </span>
                    <span className={`tabular shrink-0 text-[12.5px] font-semibold ${incoming ? "text-positive" : txn.type === "transfer" ? "text-muted" : "text-ink"}`}>
                      {txn.type === "transfer" ? "" : incoming ? "+" : "−"}
                      {formatMoney(txn.amountMinor, txn.currency)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>

          {totalPages > 1 ? (
            <nav aria-label="Pagination" className="mt-5 flex items-center justify-between gap-3">
              <p className="text-[12px] text-muted">
                Page {result.page} of {totalPages}
              </p>
              <div className="flex gap-2">
                {result.page > 1 ? (
                  <ButtonLink href={pageHref(queryParams, result.page - 1)} variant="secondary" size="sm">
                    Previous
                  </ButtonLink>
                ) : null}
                {result.page < totalPages ? (
                  <ButtonLink href={pageHref(queryParams, result.page + 1)} variant="secondary" size="sm">
                    Next
                  </ButtonLink>
                ) : null}
              </div>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
