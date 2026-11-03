"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Field, Input, Label, Select } from "@/components/ui";
import { SubmitButton } from "@/components/form";
import type { ServerAction } from "@/components/form";
import { idleState } from "@/server/actions/types";

export function BudgetForm({
  action,
  categories,
  currency,
  today,
}: {
  action: ServerAction;
  categories: Array<{ id: string; name: string; color: string }>;
  currency: string;
  today: string;
}) {
  const [state, formAction] = useActionState(action, idleState);
  const router = useRouter();
  const [period, setPeriod] = useState("monthly");
  const [selected, setSelected] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (state.status === "success") router.refresh();
  }, [state, router]);

  return (
    <form action={formAction} className="space-y-4">
      <Field label="Budget name" htmlFor="budget-name">
        <Input id="budget-name" name="name" required placeholder="July household budget" />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Period" htmlFor="budget-period">
          <Select
            id="budget-period"
            name="period"
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
          >
            <option value="monthly">Monthly</option>
            <option value="weekly">Weekly</option>
            <option value="yearly">Yearly</option>
            <option value="custom">Custom dates</option>
          </Select>
        </Field>
        <Field label={period === "custom" ? "Start date" : "Any date in the period"} htmlFor="budget-start">
          <Input id="budget-start" name="startDate" type="date" defaultValue={today} required />
        </Field>
      </div>

      {period === "custom" ? (
        <Field label="End date" htmlFor="budget-end">
          <Input id="budget-end" name="endDate" type="date" required />
        </Field>
      ) : null}

      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink">
          Category limits ({currency})
        </legend>
        <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-2xl border border-line p-2 scrollbar-thin">
          {categories.map((category) => {
            const checked = Boolean(selected[category.id]);
            return (
              <div
                key={category.id}
                className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-canvas/70"
              >
                <input
                  type="checkbox"
                  id={`cat-${category.id}`}
                  checked={checked}
                  onChange={(event) =>
                    setSelected((prev) => ({ ...prev, [category.id]: event.target.checked }))
                  }
                  className="h-4 w-4 rounded border-line text-navy accent-[#30568A]"
                />
                <label
                  htmlFor={`cat-${category.id}`}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-[12.5px] text-ink"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: category.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{category.name}</span>
                </label>
                <Input
                  name={`allocation_${category.id}`}
                  inputMode="decimal"
                  placeholder="0.00"
                  disabled={!checked}
                  aria-label={`Limit for ${category.name}`}
                  className="h-8 w-24 shrink-0 px-2 py-1 text-right text-[12.5px]"
                />
              </div>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11.5px] text-muted">
          Tick a category and enter its limit. Unticked categories are not part of this budget.
        </p>
      </fieldset>

      <div className="flex items-center gap-2.5">
        <input
          type="checkbox"
          id="budget-rollover"
          name="rollover"
          className="h-4 w-4 rounded border-line accent-[#30568A]"
        />
        <Label htmlFor="budget-rollover" className="mb-0 font-medium">
          Roll over unused money from the previous period
        </Label>
      </div>

      {state.status === "error" && state.message ? <Alert tone="danger">{state.message}</Alert> : null}
      {state.status === "success" && state.message ? <Alert tone="success">{state.message}</Alert> : null}

      <div className="flex justify-end pt-1">
        <SubmitButton>Create budget</SubmitButton>
      </div>
    </form>
  );
}
