"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { requireActionUser } from "@/server/auth/guards";
import { isIsoDate } from "@/lib/dates";
import { parseRateToMicro } from "@/lib/money";
import { upsertRate } from "@/server/services/fx";
import {
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
} from "@/server/services/notifications";
import { commitImport, previewImport, type ImportPreview } from "@/server/services/csv";
import { errorState, successState, type ActionState } from "./types";

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function saveExchangeRateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const base = str(formData, "base");
    const quote = str(formData, "quote");
    const asOf = str(formData, "asOf");
    if (!isIsoDate(asOf)) return errorState("Choose a valid rate date.");
    const rateMicro = parseRateToMicro(str(formData, "rate"));
    upsertRate(getDb(), {
      userId: user.userId,
      base,
      quote,
      rateMicro,
      asOf,
    });
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    return successState("Exchange rate saved.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not save the rate.");
  }
}

export async function updateNotificationPreferencesAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    updateNotificationPreferences(getDb(), user.userId, {
      notifyBills: formData.get("notifyBills") === "on",
      notifyBudgets: formData.get("notifyBudgets") === "on",
      notifyGoals: formData.get("notifyGoals") === "on",
      notifySecurity: formData.get("notifySecurity") === "on",
    });
    revalidatePath("/settings");
    return successState("Notification preferences saved.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not save preferences.");
  }
}

export async function markNotificationsReadAction(): Promise<void> {
  const user = await requireActionUser();
  markAllNotificationsRead(getDb(), user.userId);
  revalidatePath("/notifications");
  revalidatePath("/dashboard");
}

export async function markNotificationReadAction(formData: FormData): Promise<void> {
  const user = await requireActionUser();
  const id = str(formData, "notificationId");
  if (id) markNotificationRead(getDb(), user.userId, id);
  revalidatePath("/notifications");
}

export interface ImportPreviewResult {
  ok: boolean;
  error?: string;
  preview?: ImportPreview;
  accountId?: string;
  filename?: string;
  csvText?: string;
}

export async function previewImportAction(formData: FormData): Promise<ImportPreviewResult> {
  try {
    const user = await requireActionUser();
    const accountId = str(formData, "accountId");
    if (!accountId) return { ok: false, error: "Choose the account these rows belong to." };
    const file = formData.get("file");
    const pasted = str(formData, "csvText");
    let csvText = pasted;
    let filename = "pasted.csv";
    if (file instanceof File && file.size > 0) {
      if (file.size > 2 * 1024 * 1024) {
        return { ok: false, error: "CSV files must be 2 MB or smaller." };
      }
      csvText = await file.text();
      filename = file.name;
    }
    if (!csvText.trim()) return { ok: false, error: "Upload a CSV file or paste its contents." };

    const preview = previewImport(getDb(), { userId: user.userId, accountId, csvText });
    return { ok: true, preview, accountId, filename, csvText };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not read that file.",
    };
  }
}

export async function commitImportAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const accountId = str(formData, "accountId");
    const csvText = str(formData, "csvText");
    const filename = str(formData, "filename") || "import.csv";
    if (!accountId || !csvText) return errorState("Re-upload the file and try again.");
    const result = commitImport(getDb(), {
      userId: user.userId,
      accountId,
      filename,
      csvText,
      skipDuplicates: str(formData, "skipDuplicates") !== "false",
    });
    for (const path of ["/dashboard", "/transactions", "/accounts", "/analytics", "/import"]) {
      revalidatePath(path);
    }
    return successState(
      `Imported ${result.imported} transaction${result.imported === 1 ? "" : "s"}${
        result.skipped > 0 ? `, skipped ${result.skipped}` : ""
      }.`,
    );
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Import failed.");
  }
}

export interface SearchHit {
  id: string;
  kind: "transaction" | "account" | "category" | "bill" | "goal";
  title: string;
  subtitle: string;
  href: string;
}

export async function searchAction(rawQuery: string): Promise<SearchHit[]> {
  const user = await requireActionUser();
  const query = rawQuery.trim().toLowerCase();
  if (query.length < 2) return [];
  const db = getDb();
  const like = `%${query}%`;
  const userId = user.userId;
  const hits: SearchHit[] = [];

  const txnRows = db.all<{ id: string; description: string; occurred_on: string; amount_minor: number; currency: string }>(
    sql`select id, description, occurred_on, amount_minor, currency from transactions
        where user_id = ${userId} and status = 'posted'
          and (lower(description) like ${like} or lower(coalesce(merchant,'')) like ${like})
        order by occurred_on desc limit 5`,
  );
  for (const row of txnRows) {
    hits.push({
      id: row.id,
      kind: "transaction",
      title: row.description,
      subtitle: `${row.occurred_on} · ${(row.amount_minor / 100).toFixed(2)} ${row.currency}`,
      href: `/transactions/${row.id}`,
    });
  }

  const accountRows = db.all<{ id: string; name: string; currency: string }>(
    sql`select id, name, currency from accounts
        where user_id = ${userId} and lower(name) like ${like} limit 3`,
  );
  for (const row of accountRows) {
    hits.push({
      id: row.id,
      kind: "account",
      title: row.name,
      subtitle: `Account · ${row.currency}`,
      href: `/accounts`,
    });
  }

  const categoryRows = db.all<{ id: string; name: string; kind: string }>(
    sql`select id, name, kind from categories
        where user_id = ${userId} and lower(name) like ${like} limit 3`,
  );
  for (const row of categoryRows) {
    hits.push({
      id: row.id,
      kind: "category",
      title: row.name,
      subtitle: `${row.kind === "income" ? "Income" : "Expense"} category`,
      href: `/transactions?categoryId=${row.id}`,
    });
  }

  const billRows = db.all<{ id: string; name: string; due_date: string }>(
    sql`select id, name, due_date from bills
        where user_id = ${userId} and status = 'upcoming' and lower(name) like ${like} limit 3`,
  );
  for (const row of billRows) {
    hits.push({
      id: row.id,
      kind: "bill",
      title: row.name,
      subtitle: `Bill due ${row.due_date}`,
      href: `/bills`,
    });
  }

  const goalRows = db.all<{ id: string; name: string }>(
    sql`select id, name from savings_goals
        where user_id = ${userId} and lower(name) like ${like} limit 3`,
  );
  for (const row of goalRows) {
    hits.push({
      id: row.id,
      kind: "goal",
      title: row.name,
      subtitle: "Savings goal",
      href: `/goals`,
    });
  }

  return hits;
}

export async function generateIdempotencyKeyAction(): Promise<string> {
  await requireActionUser();
  return randomUUID();
}
