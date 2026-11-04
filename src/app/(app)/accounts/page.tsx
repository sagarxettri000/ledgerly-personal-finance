import type { Metadata } from "next";
import { Archive, ArrowLeftRight, Landmark, Plus, RotateCcw, Trash2 } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { listAccountTypes, listAccounts } from "@/server/services/accounts";
import { getNetWorth } from "@/server/services/reports";
import { listCategories } from "@/server/services/users";
import { todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  Badge,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Stat,
  Textarea,
} from "@/components/ui";
import { Modal } from "@/components/modal";
import { FormShell } from "@/components/form";
import { TransactionForm } from "@/components/transaction-form";
import {
  archiveAccountAction,
  createAccountAction,
  createTransactionAction,
  deleteAccountFinanceAction,
  updateAccountAction,
} from "@/server/actions/finance";
import { CURRENCY_CODES } from "@/lib/money";

export const metadata: Metadata = { title: "Accounts" };

export default async function AccountsPage() {
  const user = await requireUser();
  const db = await getDb();
  const [accounts, types, categoryRows, netWorth] = await Promise.all([
    listAccounts(db, user.userId),
    listAccountTypes(db),
    listCategories(db, user.userId),
    getNetWorth(db, user.userId, todayIn(user.timezone)),
  ]);
  const categories = categoryRows.filter((row) => !row.archivedAt);

  const active = accounts.filter((account) => !account.archivedAt);
  const archived = accounts.filter((account) => account.archivedAt);
  const options = active.map((account) => ({
    id: account.id,
    name: account.name,
    currency: account.currency,
    classification: account.classification,
  }));

  return (
    <div>
      <PageHeader
        eyebrow="Balances"
        title="Accounts"
        description="Every balance is calculated from posted journal lines. Opening balances are recorded once, through an opening-balance entry."
        actions={
          <>
            {active.length >= 2 ? (
              <Modal
                title="Move money between accounts"
                description="Transfers are never counted as income or spending."
                wide
                trigger={
                  <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-white px-4 text-[13px] font-semibold text-ink hover:bg-canvas">
                    <ArrowLeftRight size={15} aria-hidden="true" />
                    Transfer
                  </span>
                }
              >
                <TransactionForm
                  action={createTransactionAction}
                  accounts={options}
                  categories={categories.map((category) => ({
                    id: category.id,
                    name: category.name,
                    kind: category.kind as "income" | "expense",
                  }))}
                  today={todayIn(user.timezone)}
                  defaultType="transfer"
                  lockType
                  submitLabel="Transfer money"
                />
              </Modal>
            ) : null}
            <Modal
              title="Add an account"
              description="Cash, bank, savings, wallet, card or loan. You can set the opening balance now."
              trigger={
                <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-white hover:bg-ink/85">
                  <Plus size={15} aria-hidden="true" />
                  Add account
                </span>
              }
            >
              <FormShell action={createAccountAction} submitLabel="Create account">
                <Field label="Account name" htmlFor="account-name">
                  <Input id="account-name" name="name" required maxLength={80} placeholder="Everyday cash" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Type" htmlFor="account-type">
                    <Select id="account-type" name="typeCode" defaultValue="cash">
                      {types.map((type) => (
                        <option key={type.code} value={type.code}>
                          {type.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Currency" htmlFor="account-currency">
                    <Select id="account-currency" name="currency" defaultValue={user.baseCurrency}>
                      {CURRENCY_CODES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field
                  label="Opening balance (optional)"
                  htmlFor="account-opening"
                  hint="For a credit card or loan, enter the amount owed."
                >
                  <Input id="account-opening" name="openingBalance" inputMode="decimal" placeholder="0.00" />
                </Field>
                <Field label="Institution (optional)" htmlFor="account-institution">
                  <Input id="account-institution" name="institution" placeholder="Bank name" />
                </Field>
                <Field label="Notes (optional)" htmlFor="account-notes">
                  <Textarea id="account-notes" name="notes" />
                </Field>
              </FormShell>
            </Modal>
          </>
        }
      />

      <Card className="mb-5">
        <dl className="grid gap-5 sm:grid-cols-3">
          <Stat label="Net worth" value={formatMoney(netWorth.netMinor, netWorth.baseCurrency)} />
          <Stat label="Assets" value={formatMoney(netWorth.assetsMinor, netWorth.baseCurrency)} tone="positive" />
          <Stat label="Liabilities" value={formatMoney(netWorth.liabilitiesMinor, netWorth.baseCurrency)} hint="Money you owe" />
        </dl>
        {netWorth.missingRates.length > 0 ? (
          <p className="mt-4 rounded-xl bg-warning-soft px-3 py-2 text-[12px] text-warning">
            No conversion rate for {netWorth.missingRates.join(", ")}. Those accounts are excluded
            from the total rather than converted at a guessed rate.
          </p>
        ) : null}
      </Card>

      {accounts.length === 0 ? (
        <EmptyState
          icon={<Landmark size={20} />}
          title="No accounts yet"
          description="Add the cash in your wallet, your bank account, or a savings pot. Then record an opening balance."
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[...active, ...archived].map((account) => {
            const negative = account.balanceMinor < 0;
            return (
              <li key={account.id}>
                <Card className={account.archivedAt ? "opacity-70" : undefined}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-bold text-ink">{account.name}</p>
                      <p className="mt-0.5 text-[11.5px] text-muted">
                        {account.typeLabel} · {account.currency}
                        {account.institution ? ` · ${account.institution}` : ""}
                      </p>
                    </div>
                    <Badge tone={account.classification === "liability" ? "warning" : "sky"}>
                      {account.classification === "liability" ? "Liability" : "Asset"}
                    </Badge>
                  </div>

                  <p className={`tabular mt-4 text-[26px] font-extrabold tracking-tight ${negative ? "text-danger" : "text-ink"}`}>
                    {formatMoney(account.balanceMinor, account.currency)}
                  </p>
                  <p className="mt-1 text-[11.5px] text-muted">
                    {account.transactionCount} transaction{account.transactionCount === 1 ? "" : "s"}
                    {account.archivedAt ? " · archived" : ""}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <Modal
                      title={`Edit ${account.name}`}
                      trigger={<span className="rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-canvas">Edit</span>}
                    >
                      <FormShell action={updateAccountAction} submitLabel="Save changes">
                        <input type="hidden" name="accountId" value={account.id} />
                        <Field label="Account name" htmlFor={`name-${account.id}`}>
                          <Input id={`name-${account.id}`} name="name" required defaultValue={account.name} />
                        </Field>
                        <Field label="Institution" htmlFor={`inst-${account.id}`}>
                          <Input id={`inst-${account.id}`} name="institution" defaultValue={account.institution ?? ""} />
                        </Field>
                        <Field label="Notes" htmlFor={`notes-${account.id}`}>
                          <Textarea id={`notes-${account.id}`} name="notes" defaultValue={account.notes ?? ""} />
                        </Field>
                      </FormShell>
                    </Modal>

                    {account.archivedAt ? (
                      <Modal
                        title={`Restore ${account.name}`}
                        trigger={<span className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-canvas"><RotateCcw size={12} aria-hidden="true" />Restore</span>}
                      >
                        <FormShell action={archiveAccountAction} submitLabel="Restore account">
                          <input type="hidden" name="accountId" value={account.id} />
                          <input type="hidden" name="archived" value="false" />
                          <p className="text-[13px] text-muted">
                            Restoring keeps all history and balance calculations unchanged.
                          </p>
                        </FormShell>
                      </Modal>
                    ) : (
                      <Modal
                        title={`Archive ${account.name}`}
                        trigger={<span className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:bg-canvas"><Archive size={12} aria-hidden="true" />Archive</span>}
                      >
                        <FormShell action={archiveAccountAction} submitLabel="Archive account" submitVariant="danger">
                          <input type="hidden" name="accountId" value={account.id} />
                          <input type="hidden" name="archived" value="true" />
                          <p className="text-[13px] leading-relaxed text-muted">
                            Archived accounts keep their history but leave your active balances. An
                            account with a non-zero balance can&apos;t be archived — move the money
                            first.
                          </p>
                        </FormShell>
                      </Modal>
                    )}
                    <Modal
                      title={`Delete ${account.name}?`}
                      trigger={
                        <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 px-3 py-1.5 text-[11.5px] font-semibold text-danger hover:bg-danger/5">
                          <Trash2 size={12} aria-hidden="true" />
                          Delete
                        </span>
                      }
                    >
                      <p className="text-[13px] leading-relaxed text-muted">
                        This permanently removes this account, its current balance, and every
                        transaction and receipt linked to it. Transfers involving this account
                        are removed from both sides. This cannot be undone, even if the account
                        has money or is your only account.
                      </p>
                      <FormShell action={deleteAccountFinanceAction} submitLabel="Delete account permanently">
                        <input type="hidden" name="accountId" value={account.id} />
                        <Field label='Type "DELETE" to continue' htmlFor={`delete-ack-${account.id}`}>
                          <Input
                            id={`delete-ack-${account.id}`}
                            name="confirmation"
                            required
                            pattern="DELETE"
                            autoComplete="off"
                          />
                        </Field>
                        <details open className="rounded-xl border border-danger/20 bg-danger/5 p-3">
                          <summary className="cursor-pointer text-[12px] font-bold text-danger">
                            Final confirmation
                          </summary>
                          <p className="mt-2 text-[12px] text-muted">
                            To confirm permanent deletion, enter the account name exactly:
                            <span className="ml-1 font-bold text-ink">{account.name}</span>
                          </p>
                          <Field label="Account name" htmlFor={`delete-name-${account.id}`}>
                            <Input
                              id={`delete-name-${account.id}`}
                              name="accountName"
                              required
                              autoComplete="off"
                            />
                          </Field>
                        </details>
                      </FormShell>
                    </Modal>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-6 text-[11.5px] leading-relaxed text-faint">
        Balances use integer minor units and are reconciled against the ledger on every render. A
        credit card or loan shows the amount owed as a positive balance and reduces net worth.
      </p>
    </div>
  );
}
