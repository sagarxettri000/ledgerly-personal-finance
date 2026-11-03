"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui";
import { Field, Input, Select } from "@/components/ui";
import { SubmitButton } from "@/components/form";
import { idleState } from "@/server/actions/types";
import type { ServerAction } from "@/components/form";
import { cn } from "@/lib/cn";

export interface AccountOption {
  id: string;
  name: string;
  currency: string;
  classification: "asset" | "liability";
}

export interface CategoryOption {
  id: string;
  name: string;
  kind: "income" | "expense";
}

type TxnType = "expense" | "income" | "transfer" | "refund" | "adjustment";

const TYPES: Array<{ value: TxnType; label: string }> = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfer" },
  { value: "refund", label: "Refund" },
  { value: "adjustment", label: "Adjustment" },
];

export function TransactionForm({
  action,
  accounts,
  categories,
  today,
  defaultType = "expense",
  submitLabel = "Save transaction",
  lockType,
}: {
  action: ServerAction;
  accounts: AccountOption[];
  categories: CategoryOption[];
  today: string;
  defaultType?: TxnType;
  submitLabel?: string;
  lockType?: boolean;
}) {
  const [state, formAction] = useActionState(action, idleState);
  const router = useRouter();
  const [type, setType] = useState<TxnType>(defaultType);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [counterAccountId, setCounterAccountId] = useState(
    accounts[1]?.id ?? accounts[0]?.id ?? "",
  );

  const account = accounts.find((row) => row.id === accountId);
  const counterAccount = accounts.find((row) => row.id === counterAccountId);
  const categoryKind: "income" | "expense" = type === "income" ? "income" : "expense";
  const filteredCategories = categories.filter((category) => category.kind === categoryKind);

  useEffect(() => {
    if (state.status === "success") {
      const dialog = document.querySelector("dialog[open]");
      if (dialog instanceof HTMLDialogElement) dialog.close();
      router.refresh();
    }
  }, [state, router]);

  if (accounts.length === 0) {
    return (
      <Alert tone="info" title="Add an account first">
        Transactions need an account to post against. Create a cash or bank account, then come back.
      </Alert>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="type" value={type} />

      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink">What happened?</legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Transaction type">
          {TYPES.map((option) => (
            <label
              key={option.value}
              className={cn(
                "cursor-pointer rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors",
                type === option.value
                  ? "border-ink bg-ink text-white"
                  : "border-line bg-white text-muted hover:border-sky/50 hover:text-ink",
                lockType && option.value !== type && "hidden",
              )}
            >
              <input
                type="radio"
                name="typeChoice"
                value={option.value}
                checked={type === option.value}
                onChange={() => setType(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={type === "transfer" ? "From account" : "Account"} htmlFor="accountId">
          <Select
            id="accountId"
            name="accountId"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            required
          >
            {accounts.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name} ({row.currency})
              </option>
            ))}
          </Select>
        </Field>

        {type === "transfer" ? (
          <Field label="To account" htmlFor="counterAccountId">
            <Select
              id="counterAccountId"
              name="counterAccountId"
              value={counterAccountId}
              onChange={(event) => setCounterAccountId(event.target.value)}
              required
            >
              {accounts.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name} ({row.currency})
                </option>
              ))}
            </Select>
          </Field>
        ) : type === "adjustment" ? (
          <Field label="Direction" htmlFor="direction">
            <Select id="direction" name="direction" defaultValue="increase">
              <option value="increase">Increase account balance</option>
              <option value="decrease">Decrease account balance</option>
            </Select>
          </Field>
        ) : (
          <Field label="Category" htmlFor="categoryId">
            <Select id="categoryId" name="categoryId" required defaultValue="">
              <option value="" disabled>
                Choose a category
              </option>
              {filteredCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={type === "transfer" ? "Amount sent" : "Amount"}
          htmlFor="amount"
          hint={account ? `In ${account.currency}` : undefined}
        >
          <Input
            id="amount"
            name="amount"
            inputMode="decimal"
            required
            placeholder="0.00"
            autoComplete="off"
          />
        </Field>

        {type === "transfer" && counterAccount && account?.currency !== counterAccount.currency ? (
          <Field
            label="Amount received"
            htmlFor="toAmount"
            hint={`In ${counterAccount.currency}`}
          >
            <Input
              id="toAmount"
              name="toAmount"
              inputMode="decimal"
              required
              placeholder="0.00"
              autoComplete="off"
            />
          </Field>
        ) : (
          <Field label="Date" htmlFor="occurredOn">
            <Input id="occurredOn" name="occurredOn" type="date" defaultValue={today} required />
          </Field>
        )}
      </div>

      {type === "transfer" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date" htmlFor="occurredOn">
            <Input id="occurredOn" name="occurredOn" type="date" defaultValue={today} required />
          </Field>
          <Field label="Transfer fee (optional)" htmlFor="fee" hint={account ? `In ${account.currency}` : undefined}>
            <Input id="fee" name="fee" inputMode="decimal" placeholder="0.00" autoComplete="off" />
          </Field>
        </div>
      ) : null}

      <Field label="Description" htmlFor="description">
        <Input
          id="description"
          name="description"
          required
          maxLength={200}
          placeholder={
            type === "expense"
              ? "Groceries at the market"
              : type === "income"
                ? "July salary"
                : type === "transfer"
                  ? "Move to savings"
                  : "What is this for?"
          }
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Merchant (optional)" htmlFor="merchant">
          <Input id="merchant" name="merchant" maxLength={120} placeholder="Store or payer" />
        </Field>
        <Field label="Notes (optional)" htmlFor="notes">
          <Input id="notes" name="notes" maxLength={1000} placeholder="Anything to remember" />
        </Field>
      </div>

      {type === "transfer" ? (
        <p className="rounded-xl bg-sky-soft px-3 py-2 text-[12px] leading-relaxed text-navy">
          Transfers move money between your accounts. They are never counted as income or spending.
        </p>
      ) : null}
      {type === "refund" ? (
        <p className="rounded-xl bg-sky-soft px-3 py-2 text-[12px] leading-relaxed text-navy">
          Refunds reduce the spending in the chosen category instead of adding income.
        </p>
      ) : null}
      {type === "adjustment" ? (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-[12px] leading-relaxed text-warning">
          Adjustments are for corrections like bank errors. They post to equity instead of income or
          spending.
        </p>
      ) : null}

      {state.status === "error" && state.message ? <Alert tone="danger">{state.message}</Alert> : null}
      {state.status === "success" && state.message ? <Alert tone="success">{state.message}</Alert> : null}

      <div className="flex justify-end pt-1">
        <SubmitButton>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
