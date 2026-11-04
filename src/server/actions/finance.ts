"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireActionUser } from "@/server/auth/guards";
import { parseAmountToMinor, MoneyError } from "@/lib/money";
import { isIsoDate, todayIn } from "@/lib/dates";
import {
  assertAccountOwned,
  createAccount,
  setAccountArchived,
  updateAccount,
} from "@/server/services/accounts";
import {
  createTransaction,
  updateTransaction,
  voidTransaction,
} from "@/server/services/transactions";
import { saveAttachment, deleteAttachment } from "@/server/services/attachments";
import { deleteUserAccount } from "@/server/services/account-deletion";
import { errorState, successState, type ActionState } from "./types";

function readString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function createAccountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const currency = readString(formData, "currency") || user.baseCurrency;
    const openingRaw = readString(formData, "openingBalance");
    const openingBalanceMinor = openingRaw ? parseAmountToMinor(openingRaw, currency) : 0;

    await createAccount(await getDb(), {
      userId: user.userId,
      name: readString(formData, "name"),
      typeCode: readString(formData, "typeCode") || "cash",
      currency,
      openingBalanceMinor,
      institution: readString(formData, "institution") || null,
      notes: readString(formData, "notes") || null,
    });
    return successState("Account created.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not create the account.");
  }
}

export async function updateAccountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await updateAccount(await getDb(), {
      userId: user.userId,
      accountId: readString(formData, "accountId"),
      name: readString(formData, "name"),
      institution: readString(formData, "institution") || null,
      notes: readString(formData, "notes") || null,
    });
    return successState("Account updated.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not update the account.");
  }
}

export async function archiveAccountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const archived = readString(formData, "archived") === "true";
    await setAccountArchived(await getDb(), {
      userId: user.userId,
      accountId: readString(formData, "accountId"),
      archived,
    });
    return successState(archived ? "Account archived." : "Account restored.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not archive the account.");
  }
}

export async function deleteAccountFinanceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const result = await deleteUserAccount(await getDb(), {
      userId: user.userId,
      accountId: readString(formData, "accountId"),
      accountName: readString(formData, "accountName"),
      confirmation: readString(formData, "confirmation"),
    });
    return successState(
      result.receiptCleanupFailed
        ? "The account was deleted, but some receipt files could not be removed. Contact support."
        : "Account and its transaction history were permanently deleted.",
    );
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not delete the account.");
  }
}

const transactionSchema = z.object({
  type: z.enum(["income", "expense", "transfer", "refund", "adjustment"]),
  occurredOn: z.string().refine(isIsoDate, "Choose a valid date"),
  description: z.string().trim().min(1, "Add a description").max(200),
  merchant: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
  accountId: z.string().optional(),
  categoryId: z.string().optional(),
  counterAccountId: z.string().optional(),
  toAmount: z.string().optional(),
  fee: z.string().optional(),
  direction: z.enum(["increase", "decrease"]).optional(),
  idempotencyKey: z.string().max(120).optional(),
});

export async function createTransactionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const parsed = transactionSchema.safeParse({
      type: formData.get("type"),
      occurredOn: formData.get("occurredOn") || todayIn(user.timezone),
      description: formData.get("description"),
      merchant: formData.get("merchant") ?? undefined,
      notes: formData.get("notes") ?? undefined,
      accountId: formData.get("accountId") ?? undefined,
      categoryId: formData.get("categoryId") ?? undefined,
      counterAccountId: formData.get("counterAccountId") ?? undefined,
      toAmount: formData.get("toAmount") ?? undefined,
      fee: formData.get("fee") ?? undefined,
      direction: formData.get("direction") ?? undefined,
      idempotencyKey: formData.get("idempotencyKey") ?? undefined,
    });
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        fieldErrors[String(issue.path[0])] = issue.message;
      }
      return errorState("Please check the form.", fieldErrors);
    }
    const values = parsed.data;
    const db = await getDb();
    const idempotencyKey = values.idempotencyKey || randomUUID();

    if (values.type === "transfer") {
      if (!values.accountId || !values.counterAccountId) {
        return errorState("Choose both accounts.", { accountId: "Choose an account" });
      }
      const from = await assertAccountOwned(db, user.userId, values.accountId);
      const amountMinor = parseAmountToMinor(readString(formData, "amount"), from.currency);
      const toAccount = await assertAccountOwned(db, user.userId, values.counterAccountId);
      let toAmountMinor: number | undefined;
      if (toAccount.currency !== from.currency) {
        if (!values.toAmount) {
          return errorState(
            `Enter the amount received in ${toAccount.currency}.`,
            { toAmount: "Required for different currencies" },
          );
        }
        toAmountMinor = parseAmountToMinor(values.toAmount, toAccount.currency);
      }
      const feeMinor = values.fee ? parseAmountToMinor(values.fee, from.currency) : 0;

      await createTransaction(db, {
        userId: user.userId,
        type: "transfer",
        occurredOn: values.occurredOn,
        description: values.description,
        notes: values.notes ?? null,
        fromAccountId: values.accountId,
        toAccountId: values.counterAccountId,
        amountMinor,
        toAmountMinor,
        feeMinor,
        idempotencyKey,
      });
    } else if (values.type === "adjustment") {
      if (!values.accountId) return errorState("Choose an account.");
      const account = await assertAccountOwned(db, user.userId, values.accountId);
      const amountMinor = parseAmountToMinor(readString(formData, "amount"), account.currency);
      await createTransaction(db, {
        userId: user.userId,
        type: "adjustment",
        occurredOn: values.occurredOn,
        description: values.description,
        notes: values.notes ?? null,
        accountId: values.accountId,
        amountMinor,
        direction: (values.direction ?? "increase") as "increase" | "decrease",
        idempotencyKey,
      });
    } else {
      if (!values.accountId) return errorState("Choose an account.");
      if (!values.categoryId) return errorState("Choose a category.");
      const account = await assertAccountOwned(db, user.userId, values.accountId);
      const amountMinor = parseAmountToMinor(readString(formData, "amount"), account.currency);
      await createTransaction(db, {
        userId: user.userId,
        type: values.type,
        occurredOn: values.occurredOn,
        description: values.description,
        merchant: values.merchant ?? null,
        notes: values.notes ?? null,
        accountId: values.accountId,
        categoryId: values.categoryId,
        amountMinor,
        idempotencyKey,
      });
    }

    return successState("Transaction saved.");
  } catch (error) {
    if (error instanceof MoneyError) return errorState(error.message);
    console.error("[transaction] create failed", error);
    return errorState("Could not save the transaction. Please try again.");
  }
}

export async function updateTransactionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const db = await getDb();
    const transactionId = readString(formData, "transactionId");
    const type = readString(formData, "type") as "income" | "expense" | "refund";
    const occurredOn = readString(formData, "occurredOn");
    const description = readString(formData, "description");
    const accountId = readString(formData, "accountId");
    const categoryId = readString(formData, "categoryId");
    if (!isIsoDate(occurredOn)) return errorState("Choose a valid date.");
    if (!description) return errorState("Add a description.");
    if (!accountId || !categoryId) return errorState("Choose an account and a category.");
    if (!["income", "expense", "refund"].includes(type)) {
      return errorState("Only income, expenses and refunds can be edited. Void and re-record transfers.");
    }
    const account = await assertAccountOwned(db, user.userId, accountId);
    const amountMinor = parseAmountToMinor(readString(formData, "amount"), account.currency);

    await updateTransaction(db, {
      userId: user.userId,
      transactionId,
      values: {
        userId: user.userId,
        type,
        occurredOn,
        description,
        merchant: readString(formData, "merchant") || null,
        notes: readString(formData, "notes") || null,
        accountId,
        categoryId,
        amountMinor,
      },
    });
    return successState("Correction saved. The original entry was reversed, not erased.");
  } catch (error) {
    return errorState(
      error instanceof Error ? error.message : "Could not update the transaction.",
    );
  }
}

export async function voidTransactionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const transactionId = readString(formData, "transactionId");
    await voidTransaction(await getDb(), {
      userId: user.userId,
      transactionId,
    });
    return successState("Transaction voided. A reversing entry was posted.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not void the transaction.");
  }
}

export async function uploadReceiptAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const file = formData.get("receipt");
    if (!(file instanceof File) || file.size === 0) return errorState("Choose a file to upload.");
    const transactionId = readString(formData, "transactionId");
    await saveAttachment(await getDb(), { userId: user.userId, transactionId, file });
    return successState("Receipt attached.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not upload the receipt.");
  }
}

export async function deleteReceiptAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await deleteAttachment(await getDb(), {
      userId: user.userId,
      attachmentId: readString(formData, "attachmentId"),
    });
    return successState("Receipt removed.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not remove the receipt.");
  }
}
