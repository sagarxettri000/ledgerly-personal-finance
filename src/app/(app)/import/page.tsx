import type { Metadata } from "next";
import { Download, FileUp, Upload } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { getDb } from "@/server/db/client";
import { listAccounts } from "@/server/services/accounts";
import { ButtonLink, Card, EmptyState, PageHeader, SectionHeading } from "@/components/ui";
import { ImportFlow } from "@/components/import-flow";

export const metadata: Metadata = { title: "Import & export" };

export default async function ImportPage() {
  const user = await requireUser();
  const db = await getDb();
  const accounts = (await listAccounts(db, user.userId)).filter((account) => !account.archivedAt);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Data"
        title="Import & export"
        description="Bring in transactions from a CSV file, or take your data with you. Exports are protected against spreadsheet formula injection."
      />

      <div className="space-y-6">
        <Card>
          <SectionHeading
            title="Export transactions"
            subtitle="Every transaction with amount, currency, base amount, account and category."
            action={
              <ButtonLink href="/api/export/transactions" variant="secondary" size="sm">
                <Download size={15} aria-hidden="true" />
                Download CSV
              </ButtonLink>
            }
          />
          <p className="mt-3 text-[11.5px] text-muted">
            Exports include voided transactions so the file reflects your full history. Reports
            exclude voided rows.
          </p>
        </Card>

        <Card>
          <SectionHeading
            title="Import transactions"
            subtitle="Upload a CSV, preview every row, then confirm. Nothing is written until you confirm."
            action={
              <ButtonLink href="/api/import/template" variant="ghost" size="sm">
                <FileUp size={15} aria-hidden="true" />
                CSV template
              </ButtonLink>
            }
          />
          <div className="mt-4">
            {accounts.length === 0 ? (
              <EmptyState
                icon={<Upload size={20} />}
                title="Add an account first"
                description="Imported rows post against an account, so create one before importing."
              />
            ) : (
              <ImportFlow
                accounts={accounts.map((account) => ({
                  id: account.id,
                  name: account.name,
                  currency: account.currency,
                }))}
                currency={user.baseCurrency}
              />
            )}
          </div>
        </Card>

        <Card>
          <SectionHeading title="How the format works" />
          <dl className="mt-3 space-y-2 text-[12.5px] text-muted">
            <div>
              <dt className="font-semibold text-ink">date</dt>
              <dd>YYYY-MM-DD, YYYY/MM/DD or DD/MM/YYYY. Rows with an invalid date are rejected.</dd>
            </div>
            <div>
              <dt className="font-semibold text-ink">description</dt>
              <dd>Required. Becomes the transaction description.</dd>
            </div>
            <div>
              <dt className="font-semibold text-ink">amount</dt>
              <dd>
                Decimal amount. A negative amount is treated as an expense; otherwise use the type
                column.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink">type</dt>
              <dd>
                Optional: income or expense. Debit/credit are also understood.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink">category</dt>
              <dd>
                Optional category name. Unknown expense categories are rejected rather than silently
                defaulted. Rows without a category fall back to &quot;Other Income&quot; or
                &quot;Other Expenses&quot;.
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-[11.5px] leading-relaxed text-faint">
            Column mapping is detected automatically from common header names (date, description,
            memo, amount, type, category, notes, merchant). Duplicate detection compares date,
            description, amount and type against existing rows in the chosen account. Import totals
            and validation errors are recorded in the import job log.
          </p>
        </Card>
      </div>
    </div>
  );
}
