import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, Paperclip, Trash2 } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { getTransaction } from "@/server/services/transactions";
import { listAccounts } from "@/server/services/accounts";
import { listCategories } from "@/server/services/users";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { Badge, Button, ButtonLink, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { FormShell } from "@/components/form";
import {
  deleteReceiptAction,
  updateTransactionAction,
  uploadReceiptAction,
  voidTransactionAction,
} from "@/server/actions/finance";

export const metadata: Metadata = { title: "Transaction" };

const TYPE_LABEL: Record<string, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  refund: "Refund",
  adjustment: "Adjustment",
  reversal: "Reversal",
};

export default async function TransactionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const db = await getDb();
  const txn = await getTransaction(db, user.userId, id);
  if (!txn) notFound();

  const [accounts, categoryRows] = await Promise.all([
    listAccounts(db, user.userId),
    listCategories(db, user.userId),
  ]);
  const categories = categoryRows.filter((row) => !row.archivedAt);
  const editable = ["income", "expense", "refund"].includes(txn.type) && txn.status === "posted";
  const debitTotal = txn.journal.reduce((sum, line) => sum + line.debitMinor, 0);
  const creditTotal = txn.journal.reduce((sum, line) => sum + line.creditMinor, 0);

  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/transactions" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
        <ArrowLeft size={15} aria-hidden="true" />
        All transactions
      </Link>

      <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-5">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Badge tone={txn.status === "voided" ? "danger" : "sky"}>{TYPE_LABEL[txn.type]}</Badge>
                  <Badge tone={txn.status === "voided" ? "danger" : "positive"}>
                    {txn.status === "voided" ? "Voided" : "Posted"}
                  </Badge>
                </div>
                <h1 className="mt-3 text-2xl font-extrabold text-ink">{txn.description}</h1>
                <p className="mt-1 text-[13px] text-muted">
                  {formatDate(txn.occurredOn, { style: "long" })}
                  {txn.merchant ? ` · ${txn.merchant}` : ""}
                </p>
              </div>
              <p className="tabular text-2xl font-extrabold text-ink sm:text-3xl">
                {txn.type === "income" || txn.type === "refund" ? "+" : txn.type === "transfer" ? "" : "−"}
                {formatMoney(txn.amountMinor, txn.currency)}
              </p>
            </div>

            <dl className="mt-5 grid gap-3 text-[13px] sm:grid-cols-2">
              <div className="rounded-xl bg-canvas/70 px-3 py-2.5">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">Account</dt>
                <dd className="mt-0.5 font-semibold text-ink">{txn.accountName ?? "—"}</dd>
              </div>
              <div className="rounded-xl bg-canvas/70 px-3 py-2.5">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">
                  {txn.type === "transfer" ? "To account" : "Category"}
                </dt>
                <dd className="mt-0.5 font-semibold text-ink">
                  {txn.type === "transfer" ? txn.counterAccountName ?? "—" : txn.categoryName ?? "—"}
                </dd>
              </div>
              {txn.currency !== txn.baseCurrency ? (
                <div className="rounded-xl bg-canvas/70 px-3 py-2.5">
                  <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">
                    Converted at entry
                  </dt>
                  <dd className="tabular mt-0.5 font-semibold text-ink">
                    {formatMoney(txn.baseAmountMinor, txn.baseCurrency)}
                  </dd>
                </div>
              ) : null}
              <div className="rounded-xl bg-canvas/70 px-3 py-2.5">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">Recorded</dt>
                <dd className="mt-0.5 font-semibold text-ink">
                  {new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(txn.createdAt)}
                </dd>
              </div>
            </dl>

            {txn.notes ? (
              <p className="mt-4 rounded-xl border border-line px-3 py-2.5 text-[13px] leading-relaxed text-muted">
                {txn.notes}
              </p>
            ) : null}
          </Card>

          <Card>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-ink">Journal entry</h2>
                <p className="mt-0.5 text-[12px] text-muted">
                  Debits and credits must be equal. This is the record reports read from.
                </p>
              </div>
              <Badge tone={debitTotal === creditTotal ? "positive" : "danger"}>
                {debitTotal === creditTotal ? "Balanced" : "Unbalanced"}
              </Badge>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <caption className="sr-only">Journal lines for this transaction</caption>
                <thead>
                  <tr className="border-b border-line text-[10.5px] uppercase tracking-wide text-muted">
                    <th scope="col" className="py-2 font-semibold">Ledger account</th>
                    <th scope="col" className="py-2 text-right font-semibold">Debit</th>
                    <th scope="col" className="py-2 text-right font-semibold">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {txn.journal.map((line) => (
                    <tr key={line.id}>
                      <td className="py-2">{line.ledgerName}</td>
                      <td className="tabular py-2 text-right">
                        {line.debitMinor > 0 ? formatMoney(line.debitMinor, line.currency) : "—"}
                      </td>
                      <td className="tabular py-2 text-right">
                        {line.creditMinor > 0 ? formatMoney(line.creditMinor, line.currency) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line font-semibold">
                    <td className="py-2 text-muted">Total</td>
                    <td className="tabular py-2 text-right">{formatMoney(debitTotal, txn.currency)}</td>
                    <td className="tabular py-2 text-right">{formatMoney(creditTotal, txn.currency)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>

          {editable ? (
            <Card>
              <h2 className="text-lg font-bold text-ink">Correct this transaction</h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                Editing reverses the original entry and posts a replacement, so the audit trail stays
                intact. Voiding posts a full reversal.
              </p>
              <details className="mt-4 rounded-2xl border border-line">
                <summary className="cursor-pointer list-none px-4 py-3 text-[13px] font-semibold text-ink">
                  Edit amount, category or date
                </summary>
                <div className="border-t border-line px-4 py-4">
                  <FormShell action={updateTransactionAction} submitLabel="Save correction">
                    <input type="hidden" name="transactionId" value={txn.id} />
                    <input type="hidden" name="type" value={txn.type} />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Amount" htmlFor="edit-amount" hint={txn.currency}>
                        <Input
                          id="edit-amount"
                          name="amount"
                          inputMode="decimal"
                          required
                          defaultValue={(txn.amountMinor / 100).toFixed(2)}
                        />
                      </Field>
                      <Field label="Date" htmlFor="edit-date">
                        <Input id="edit-date" name="occurredOn" type="date" required defaultValue={txn.occurredOn} />
                      </Field>
                    </div>
                    <Field label="Description" htmlFor="edit-description">
                      <Input id="edit-description" name="description" required defaultValue={txn.description} />
                    </Field>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Account" htmlFor="edit-account">
                        <Select id="edit-account" name="accountId" required defaultValue={txn.accountId ?? ""}>
                          {accounts.map((account) => (
                            <option key={account.id} value={account.id}>
                              {account.name} ({account.currency})
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Category" htmlFor="edit-category">
                        <Select id="edit-category" name="categoryId" required defaultValue={txn.categoryId ?? ""}>
                          {categories
                            .filter((category) =>
                              txn.type === "income" ? category.kind === "income" : category.kind === "expense",
                            )
                            .map((category) => (
                              <option key={category.id} value={category.id}>
                                {category.name}
                              </option>
                            ))}
                        </Select>
                      </Field>
                    </div>
                    <Field label="Notes" htmlFor="edit-notes">
                      <Textarea id="edit-notes" name="notes" defaultValue={txn.notes ?? ""} />
                    </Field>
                  </FormShell>
                </div>
              </details>

              <div className="mt-4 rounded-2xl border border-danger/25 bg-danger-soft/40 px-4 py-3">
                <p className="text-[12.5px] font-semibold text-danger">Void this transaction</p>
                <p className="mt-0.5 text-[12px] text-danger/80">
                  A reversing entry is posted. The record stays in your history as voided.
                </p>
                <FormShell action={voidTransactionAction} submitLabel="Void transaction" submitVariant="danger" className="mt-3">
                  <input type="hidden" name="transactionId" value={txn.id} />
                </FormShell>
              </div>
            </Card>
          ) : (
            <Card>
              <p className="text-[13px] text-muted">
                Transfers and adjustments are corrected by voiding and recording a new entry.
              </p>
              {txn.status === "posted" ? (
                <FormShell action={voidTransactionAction} submitLabel="Void transaction" submitVariant="danger" className="mt-3">
                  <input type="hidden" name="transactionId" value={txn.id} />
                </FormShell>
              ) : null}
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card>
            <div className="flex items-center gap-2">
              <Paperclip size={16} className="text-navy" aria-hidden="true" />
              <h2 className="text-lg font-bold text-ink">Receipts</h2>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              PNG, JPEG, WebP or PDF up to 5 MB. Files are stored privately and served only to you.
            </p>

            {txn.attachments.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {txn.attachments.map((file) => (
                  <li key={file.id} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2">
                    <FileText size={15} className="shrink-0 text-muted" aria-hidden="true" />
                    <a
                      href={`/api/receipts/${file.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-navy hover:underline"
                    >
                      {file.originalName}
                    </a>
                    <span className="shrink-0 text-[10.5px] text-faint">
                      {(file.sizeBytes / 1024).toFixed(0)} KB
                    </span>
                    <FormShell action={deleteReceiptAction} submitLabel="Remove" submitVariant="danger" className="shrink-0 [&>div]:pt-0">
                      <input type="hidden" name="attachmentId" value={file.id} />
                      <input type="hidden" name="transactionId" value={txn.id} />
                      <span className="sr-only">Remove {file.originalName}</span>
                    </FormShell>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 rounded-xl bg-canvas/70 px-3 py-2 text-[12px] text-muted">
                No receipt attached yet.
              </p>
            )}

            <FormShell action={uploadReceiptAction} submitLabel="Upload receipt" className="mt-4">
              <input type="hidden" name="transactionId" value={txn.id} />
              <Field label="Receipt file" htmlFor="receipt">
                <Input
                  id="receipt"
                  name="receipt"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  required
                  className="py-2 text-[12px] file:mr-3 file:rounded-full file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-[11px] file:font-semibold file:text-white"
                />
              </Field>
            </FormShell>
          </Card>

          <Card>
            <h2 className="text-[13px] font-bold text-ink">Why this matters</h2>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              Deleting a transaction would silently change past reports. Ledgerly keeps history
              auditable: corrections are reversals, and every change is written to the audit log with
              the acting user.
            </p>
            <ButtonLink href="/transactions" variant="secondary" size="sm" className="mt-4">
              Back to list
            </ButtonLink>
            <Button variant="ghost" size="sm" className="mt-2 w-full" disabled title="Deletion is disabled by design">
              <Trash2 size={14} aria-hidden="true" />
              Delete is disabled
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
