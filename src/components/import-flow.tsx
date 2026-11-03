"use client";

import { useState, useTransition } from "react";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, Field, Input, Label, Select, Textarea } from "@/components/ui";
import { useActionState } from "react";
import { commitImportAction, previewImportAction, type ImportPreviewResult } from "@/server/actions/settings";
import { idleState } from "@/server/actions/types";

function formatMinor(minor: number): string {
  return (minor / 100).toFixed(2);
}

export function ImportFlow({
  accounts,
  currency,
}: {
  accounts: Array<{ id: string; name: string; currency: string }>;
  currency: string;
}) {
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [state, formAction] = useActionState(commitImportAction, idleState);
  const router = useRouter();

  useEffect(() => {
    if (state.status === "success") router.refresh();
  }, [state, router]);

  function handlePreview(formData: FormData) {
    startTransition(async () => {
      const result = await previewImportAction(formData);
      setPreview(result);
    });
  }

  return (
    <div className="space-y-6">
      <form action={handlePreview} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Account for these rows" htmlFor="import-account">
            <Select id="import-account" name="accountId" required defaultValue={accounts[0]?.id ?? ""}>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.currency})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="CSV file" htmlFor="import-file" hint="Up to 2 MB. UTF-8 encoded.">
            <Input
              id="import-file"
              name="file"
              type="file"
              accept="text/csv,application/vnd.ms-excel"
              className="py-2 text-[12px] file:mr-3 file:rounded-full file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-[11px] file:font-semibold file:text-white"
            />
          </Field>
        </div>
        <Field label="…or paste CSV contents" htmlFor="import-text">
          <Textarea
            id="import-text"
            name="csvText"
            placeholder={`date,description,amount,type,category\n2026-07-01,Salary,85000.00,income,Salary`}
            className="min-h-28 font-mono text-[12px]"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={pending || accounts.length === 0}>
            {pending ? "Reading…" : "Preview import"}
          </Button>
          <span className="text-[11.5px] text-muted">
            Amounts are read in the account currency ({currency} for base reports).
          </span>
        </div>
      </form>

      {preview ? (
        preview.ok && preview.preview ? (
          <div className="rounded-2xl border border-line">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
              <div>
                <p className="text-[13px] font-bold text-ink">Import preview</p>
                <p className="mt-0.5 text-[11.5px] text-muted">
                  {preview.preview.totalRows} rows · {preview.preview.validCount} ready ·{" "}
                  {preview.preview.duplicateCount} duplicates · {preview.preview.invalidCount} invalid
                </p>
              </div>
              <Badge tone="sky">{preview.filename}</Badge>
            </div>

            <div className="px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                Detected columns
              </p>
              <p className="mt-1 text-[11.5px] text-muted">
                {Object.entries(preview.preview.mapping)
                  .map(([field, header]) => `${field} ← "${header}"`)
                  .join(" · ")}
              </p>
            </div>

            <div className="max-h-80 overflow-auto">
              <table className="w-full text-left text-[11.5px]">
                <caption className="sr-only">Rows detected in the CSV file</caption>
                <thead className="sticky top-0 bg-canvas">
                  <tr className="border-y border-line text-[10px] uppercase tracking-wide text-muted">
                    <th scope="col" className="px-3 py-2 font-semibold">Line</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Date</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Description</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Type</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Amount</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {preview.preview.rows.slice(0, 100).map((row) => (
                    <tr key={row.line} className={!row.valid ? "bg-danger-soft/30" : undefined}>
                      <td className="px-3 py-1.5 text-muted">{row.line}</td>
                      <td className="px-3 py-1.5">{row.date}</td>
                      <td className="max-w-[220px] truncate px-3 py-1.5">{row.description}</td>
                      <td className="px-3 py-1.5 capitalize">{row.type}</td>
                      <td className="tabular px-3 py-1.5 text-right">{formatMinor(row.amountMinor)}</td>
                      <td className="px-3 py-1.5">
                        {!row.valid ? (
                          <span className="text-danger">{row.error}</span>
                        ) : row.duplicate ? (
                          <span className="text-warning">Duplicate</span>
                        ) : (
                          <span className="text-positive">Ready</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="border-t border-line px-4 py-3">
              <form action={formAction} className="space-y-3">
                <input type="hidden" name="accountId" value={preview.accountId ?? ""} />
                <input type="hidden" name="filename" value={preview.filename ?? "import.csv"} />
                <input type="hidden" name="csvText" value={preview.csvText ?? ""} />
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="skipDuplicates"
                    name="skipDuplicates"
                    defaultChecked
                    className="h-4 w-4 rounded border-line accent-[#30568A]"
                  />
                  <Label htmlFor="skipDuplicates" className="mb-0 font-medium">
                    Skip rows that duplicate existing transactions
                  </Label>
                </div>
                {state.status === "error" ? <Alert tone="danger">{state.message}</Alert> : null}
                {state.status === "success" ? <Alert tone="success">{state.message}</Alert> : null}
                <Button type="submit" size="sm" disabled={preview.preview.validCount === 0}>
                  Import {preview.preview.validCount} transaction
                  {preview.preview.validCount === 1 ? "" : "s"}
                </Button>
                <p className="text-[11px] text-faint">
                  Invalid rows are never imported. The import runs in a single database transaction.
                </p>
              </form>
            </div>
          </div>
        ) : (
          <Alert tone="danger">{preview.error ?? "Could not read that file."}</Alert>
        )
      ) : null}
    </div>
  );
}
