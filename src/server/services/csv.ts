import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { queryRows, type AppDatabase } from "@/server/db/client";
import { categories, importJobs } from "@/server/db/schema";
import { MoneyError, formatMoney, minorToDecimalString, parseAmountToMinor } from "@/lib/money";
import { isIsoDate } from "@/lib/dates";
import { createTransaction } from "./transactions";
import { assertAccountOwned } from "./accounts";

/* -------------------------------------------------------------------------- */
/* CSV serialisation                                                           */
/* -------------------------------------------------------------------------- */

/** Prevent spreadsheet formula injection in exported cells. */
export function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const dangerous = /^[=+\-@\t\r]/.test(raw);
  const text = dangerous ? `'${raw}` : raw;
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(rows: Array<Array<string | number | null | undefined>>): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (inQuotes) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char === "\r") {
      // ignore; handled by \n
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((cell) => cell.trim() !== ""));
}

/* -------------------------------------------------------------------------- */
/* Export                                                                      */
/* -------------------------------------------------------------------------- */

export async function exportTransactionsCsv(
  db: AppDatabase,
  userId: string,
): Promise<{ csv: string; count: number }> {
  const rows = await queryRows<Record<string, string | number | null>>(
    db,
    sql`select t.occurred_on as date, t.type, t.description, t.merchant,
               t.amount_minor as "amountMinor", t.currency, t.base_amount_minor as "baseAmountMinor",
               t.base_currency as "baseCurrency", t.status,
               coalesce(a.name, '') as account, coalesce(ca.name, '') as "counterAccount",
               coalesce(c.name, '') as category, coalesce(t.notes, '') as notes
        from transactions t
        left join accounts a on a.id = t.account_id
        left join accounts ca on ca.id = t.counter_account_id
        left join categories c on c.id = t.category_id
        where t.user_id = ${userId}
        order by t.occurred_on desc, t.created_at desc`,
  );

  const header = [
    "date",
    "type",
    "description",
    "merchant",
    "amount",
    "currency",
    "base_amount",
    "base_currency",
    "account",
    "counter_account",
    "category",
    "notes",
    "status",
  ];

  const csv = toCsv([
    header,
    ...rows.map((row) => [
      row.date,
      row.type,
      row.description,
      row.merchant,
      minorToDecimalString(Number(row.amountMinor), String(row.currency)),
      row.currency,
      minorToDecimalString(Number(row.baseAmountMinor), String(row.baseCurrency)),
      row.baseCurrency,
      row.account,
      row.counterAccount,
      row.category,
      row.notes,
      row.status,
    ]),
  ]);

  await db.insert(importJobs).values({
    id: randomUUID(),
    userId,
    filename: "transactions-export.csv",
    status: "committed",
    totalRows: rows.length,
    importedRows: rows.length,
    createdAt: Date.now(),
  });

  return { csv, count: rows.length };
}

/* -------------------------------------------------------------------------- */
/* Import                                                                      */
/* -------------------------------------------------------------------------- */

const HEADER_ALIASES: Record<string, string[]> = {
  date: ["date", "transaction date", "posted", "posted date", "value date"],
  description: ["description", "memo", "narration", "details", "payee", "name"],
  amount: ["amount", "value", "debit", "credit", "amount (npr)"],
  type: ["type", "transaction type", "direction"],
  category: ["category", "category name", "tag"],
  notes: ["notes", "note", "comment"],
  merchant: ["merchant", "vendor"],
};

export interface ImportPreviewRow {
  line: number;
  date: string;
  description: string;
  amountMinor: number;
  type: "income" | "expense";
  categoryName: string;
  categoryId: string | null;
  valid: boolean;
  error: string | null;
  duplicate: boolean;
}

export interface ImportPreview {
  headers: string[];
  mapping: Record<string, string>;
  rows: ImportPreviewRow[];
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  totalRows: number;
}

export async function previewImport(
  db: AppDatabase,
  input: { userId: string; accountId: string; csvText: string },
): Promise<ImportPreview> {
  const account = await assertAccountOwned(db, input.userId, input.accountId);
  const table = parseCsv(input.csvText);
  if (table.length < 2) throw new MoneyError("This file needs a header row and at least one transaction");

  const headers = table[0]!.map((header) => header.trim().toLowerCase());
  const mapping: Record<string, string> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const found = headers.find((header) => aliases.includes(header));
    if (found) mapping[field] = found;
  }
  if (!mapping.date || !mapping.description || !mapping.amount) {
    throw new MoneyError(
      "We need at least date, description and amount columns. Download the template for the expected format.",
    );
  }

  const categoryRows = await db
    .select({ id: categories.id, name: categories.name, kind: categories.kind })
    .from(categories)
    .where(eq(categories.userId, input.userId));
  const categoryByName = new Map(
    categoryRows.map((row) => [`${row.kind}:${row.name.toLowerCase()}`, row.id]),
  );

  const existing = await queryRows<{ occurred_on: string; description: string; amount_minor: number; type: string }>(
    db,
    sql`select occurred_on, description, amount_minor, type from transactions
        where user_id = ${input.userId} and account_id = ${input.accountId}`,
  );
  const existingKeys = new Set(
    existing.map((row) => `${row.occurred_on}|${row.description.toLowerCase()}|${row.amount_minor}|${row.type}`),
  );

  const rows: ImportPreviewRow[] = [];
  const seen = new Set<string>();

  for (let index = 1; index < table.length; index += 1) {
    const line = table[index]!;
    const get = (field: string): string => {
      const header = mapping[field];
      if (!header) return "";
      const columnIndex = headers.indexOf(header);
      return (line[columnIndex] ?? "").trim();
    };

    let date = get("date");
    // Accept common date formats, normalise to YYYY-MM-DD.
    const dmy = date.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
      date = `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}`;
    }
    const iso = date.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
    if (iso) {
      date = `${iso[1]}-${iso[2]!.padStart(2, "0")}-${iso[3]!.padStart(2, "0")}`;
    }

    const description = get("description");
    const amountText = get("amount");
    const typeText = get("type").toLowerCase();
    const categoryName = get("category");

    const issues: string[] = [];
    if (!isIsoDate(date)) issues.push("Invalid date");

    let amountMinor = 0;
    try {
      amountMinor = parseAmountToMinor(amountText, account.currency);
    } catch (error) {
      issues.push(error instanceof Error ? error.message : "Invalid amount");
    }

    let type: "income" | "expense" = amountMinor < 0 ? "expense" : "income";
    if (typeText.startsWith("exp") || typeText === "debit" || typeText === "dr") type = "expense";
    if (typeText.startsWith("inc") || typeText === "credit" || typeText === "cr") type = "income";
    if (amountMinor < 0) {
      type = "expense";
      amountMinor = Math.abs(amountMinor);
    }

    if (!description) issues.push("Description is required");
    if (amountMinor <= 0) issues.push("Amount must be greater than zero");

    const resolvedCategoryId = categoryName
      ? categoryByName.get(`${type}:${categoryName.toLowerCase()}`) ?? null
      : null;

    if (type === "expense" && !resolvedCategoryId && categoryName) {
      issues.push(`Category "${categoryName}" not found for expenses`);
    }

    const key = `${date}|${description.toLowerCase()}|${amountMinor}|${type}`;
    const duplicate = existingKeys.has(key) || seen.has(key);
    seen.add(key);

    rows.push({
      line: index + 1,
      date,
      description,
      amountMinor,
      type,
      categoryName,
      categoryId: resolvedCategoryId,
      valid: issues.length === 0,
      error: issues.length > 0 ? issues.join("; ") : null,
      duplicate,
    });
  }

  return {
    headers: table[0]!,
    mapping,
    rows,
    validCount: rows.filter((row) => row.valid && !row.duplicate).length,
    invalidCount: rows.filter((row) => !row.valid).length,
    duplicateCount: rows.filter((row) => row.duplicate).length,
    totalRows: rows.length,
  };
}

export async function commitImport(
  db: AppDatabase,
  input: {
    userId: string;
    accountId: string;
    filename: string;
    csvText: string;
    skipDuplicates?: boolean;
  },
): Promise<{ imported: number; skipped: number; jobId: string }> {
  const preview = await previewImport(db, input);
  const [defaultExpense] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.userId, input.userId),
        eq(categories.kind, "expense"),
        sql`lower(${categories.name}) = 'other expenses'`,
      ),
    )
    .limit(1);
  const [defaultIncome] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.userId, input.userId),
        eq(categories.kind, "income"),
        sql`lower(${categories.name}) = 'other income'`,
      ),
    )
    .limit(1);

  const jobId = randomUUID();
  let imported = 0;
  let skipped = 0;

  await db.transaction(async (tx) => {
    const dbx = tx as unknown as AppDatabase;
    await dbx.insert(importJobs)
      .values({
        id: jobId,
        userId: input.userId,
        filename: input.filename.slice(0, 200),
        accountId: input.accountId,
        status: "previewed",
        totalRows: preview.totalRows,
        createdAt: Date.now(),
      });

    for (const row of preview.rows) {
      if (!row.valid || (row.duplicate && input.skipDuplicates !== false)) {
        skipped += 1;
        continue;
      }
      const categoryId =
        row.categoryId ??
        (row.type === "expense" ? defaultExpense?.id : defaultIncome?.id) ??
        null;
      if (!categoryId) {
        skipped += 1;
        continue;
      }
      await createTransaction(dbx, {
        userId: input.userId,
        type: row.type,
        occurredOn: row.date,
        description: row.description,
        accountId: input.accountId,
        categoryId,
        amountMinor: row.amountMinor,
        notes: "Imported from CSV",
        idempotencyKey: `import:${input.userId}:${row.line}:${row.date}:${row.amountMinor}:${row.description.slice(0, 40)}`,
      });
      imported += 1;
    }

    await dbx.update(importJobs)
      .set({
        status: "committed",
        importedRows: imported,
        skippedRows: skipped,
        errorReport:
          preview.invalidCount > 0
            ? JSON.stringify(
                preview.rows
                  .filter((row) => !row.valid)
                  .slice(0, 50)
                  .map((row) => ({ line: row.line, error: row.error })),
              )
            : null,
      })
      .where(eq(importJobs.id, jobId));
  });

  return { imported, skipped, jobId };
}

export function csvTemplate(): string {
  return toCsv([
    ["date", "description", "amount", "type", "category", "merchant", "notes"],
    ["2026-07-01", "Salary", "85000.00", "income", "Salary", "Employer", "Monthly salary"],
    ["2026-07-02", "Groceries", "2450.50", "expense", "Food & Dining", "Bhatbhateni", "Weekly shop"],
  ]);
}

export function describeImportAmount(minor: number, currency: string): string {
  return formatMoney(minor, currency);
}
