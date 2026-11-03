"use server";

import { getDb } from "@/server/db/client";
import { requireActionUser } from "@/server/auth/guards";
import { parseAmountToMinor } from "@/lib/money";
import { isIsoDate, todayIn } from "@/lib/dates";
import { archiveBudget, createBudget, type BudgetPeriod } from "@/server/services/budgets";
import { archiveGoal, createGoal, recordGoalContribution } from "@/server/services/goals";
import { createBill, deleteBill, payBill, updateBill, type BillRecurrence } from "@/server/services/bills";
import {
  createSubscription,
  setSubscriptionStatus,
  type BillingInterval,
} from "@/server/services/subscriptions";
import { createDebt, deleteDebt, recordDebtPayment } from "@/server/services/debts";
import { errorState, successState, type ActionState } from "./types";

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function createBudgetAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const allocations = [];
    for (const [key, value] of formData.entries()) {
      const match = key.match(/^allocation_(.+)$/);
      if (!match || typeof value !== "string" || !value.trim()) continue;
      allocations.push({
        categoryId: match[1]!,
        allocatedMinor: parseAmountToMinor(value, user.baseCurrency),
      });
    }
    if (allocations.length === 0) return errorState("Add at least one category amount.");

    await createBudget(await getDb(), {
      userId: user.userId,
      name: str(formData, "name"),
      period: (str(formData, "period") || "monthly") as BudgetPeriod,
      anchorDate: str(formData, "startDate") || todayIn(user.timezone),
      endDate: str(formData, "endDate") || null,
      rollover: str(formData, "rollover") === "on",
      allocations,
    });
    return successState("Budget created.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not create the budget.");
  }
}

export async function archiveBudgetAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await archiveBudget(await getDb(), { userId: user.userId, budgetId: str(formData, "budgetId") });
    return successState("Budget archived.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not archive the budget.");
  }
}

export async function createGoalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await createGoal(await getDb(), {
      userId: user.userId,
      name: str(formData, "name"),
      targetMinor: parseAmountToMinor(str(formData, "target"), user.baseCurrency),
      targetDate: str(formData, "targetDate") || null,
      linkedAccountId: str(formData, "linkedAccountId") || null,
      note: str(formData, "note") || null,
      color: str(formData, "color") || "#399ED8",
    });
    return successState("Savings goal created.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not create the goal.");
  }
}

export async function contributeGoalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await recordGoalContribution(await getDb(), {
      userId: user.userId,
      goalId: str(formData, "goalId"),
      amountMinor: parseAmountToMinor(str(formData, "amount"), user.baseCurrency),
      direction: str(formData, "direction") === "withdraw" ? "withdraw" : "contribute",
      occurredOn: str(formData, "occurredOn") || todayIn(user.timezone),
      note: str(formData, "note") || null,
    });
    return successState("Goal progress updated.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not update the goal.");
  }
}

export async function archiveGoalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await archiveGoal(await getDb(), { userId: user.userId, goalId: str(formData, "goalId") });
    return successState("Goal archived.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not archive the goal.");
  }
}

export async function createBillAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await createBill(await getDb(), {
      userId: user.userId,
      name: str(formData, "name"),
      payee: str(formData, "payee") || null,
      amountMinor: parseAmountToMinor(str(formData, "amount"), user.baseCurrency),
      currency: user.baseCurrency,
      dueDate: str(formData, "dueDate") || todayIn(user.timezone),
      recurrence: (str(formData, "recurrence") || "none") as BillRecurrence,
      accountId: str(formData, "accountId") || null,
      categoryId: str(formData, "categoryId") || null,
      reminderDaysBefore: Number(str(formData, "reminderDaysBefore") || "3"),
      notes: str(formData, "notes") || null,
    });
    return successState("Bill added.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not add the bill.");
  }
}

export async function payBillAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const accountId = str(formData, "accountId");
    if (!accountId) return errorState("Choose the account you paid from.");
    await payBill(await getDb(), {
      userId: user.userId,
      billId: str(formData, "billId"),
      accountId,
      occurredOn: str(formData, "occurredOn") || todayIn(user.timezone),
    });
    return successState("Bill paid and recorded as an expense.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not pay the bill.");
  }
}

export async function updateBillAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const dueDate = str(formData, "dueDate");
    if (!isIsoDate(dueDate)) return errorState("Choose a valid due date.");
    await updateBill(await getDb(), {
      userId: user.userId,
      billId: str(formData, "billId"),
      name: str(formData, "name"),
      payee: str(formData, "payee") || null,
      amountMinor: parseAmountToMinor(str(formData, "amount"), user.baseCurrency),
      dueDate,
      recurrence: (str(formData, "recurrence") || "none") as BillRecurrence,
      accountId: str(formData, "accountId") || null,
      categoryId: str(formData, "categoryId") || null,
    });
    return successState("Bill updated.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not update the bill.");
  }
}

export async function deleteBillAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await deleteBill(await getDb(), { userId: user.userId, billId: str(formData, "billId") });
    return successState("Bill removed.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not remove the bill.");
  }
}

export async function createSubscriptionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await createSubscription(await getDb(), {
      userId: user.userId,
      name: str(formData, "name"),
      provider: str(formData, "provider") || null,
      amountMinor: parseAmountToMinor(str(formData, "amount"), user.baseCurrency),
      currency: user.baseCurrency,
      interval: (str(formData, "interval") || "monthly") as BillingInterval,
      nextPaymentDate: str(formData, "nextPaymentDate") || todayIn(user.timezone),
      categoryId: str(formData, "categoryId") || null,
      notes: str(formData, "notes") || null,
    });
    return successState("Subscription added.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not add the subscription.");
  }
}

export async function setSubscriptionStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const status = str(formData, "status");
    if (!["active", "paused", "cancelled"].includes(status)) {
      return errorState("Choose a valid status.");
    }
    await setSubscriptionStatus(await getDb(), {
      userId: user.userId,
      subscriptionId: str(formData, "subscriptionId"),
      status: status as "active" | "paused" | "cancelled",
    });
    return successState("Subscription updated.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not update the subscription.");
  }
}

export async function createDebtAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const ratePercent = Number(str(formData, "interestRate") || "0");
    if (!Number.isFinite(ratePercent) || ratePercent < 0 || ratePercent > 100) {
      return errorState("Interest rate must be between 0 and 100.");
    }
    const termRaw = Number(str(formData, "termMonths") || "0");
    await createDebt(await getDb(), {
      userId: user.userId,
      name: str(formData, "name"),
      lender: str(formData, "lender") || null,
      kind: (str(formData, "kind") || "loan") as "loan" | "credit_card" | "other",
      principalMinor: parseAmountToMinor(str(formData, "principal"), user.baseCurrency),
      outstandingMinor: parseAmountToMinor(
        str(formData, "outstanding") || str(formData, "principal"),
        user.baseCurrency,
      ),
      interestRateBps: Math.round(ratePercent * 100),
      startDate: str(formData, "startDate") || todayIn(user.timezone),
      termMonths: termRaw > 0 ? Math.round(termRaw) : null,
      minimumPaymentMinor: parseAmountToMinor(
        str(formData, "minimumPayment") || "0",
        user.baseCurrency,
      ),
      paymentDay: Number(str(formData, "paymentDay") || "1"),
      notes: str(formData, "notes") || null,
    });
    return successState("Debt added.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not add the debt.");
  }
}

export async function recordDebtPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    const result = await recordDebtPayment(await getDb(), {
      userId: user.userId,
      debtId: str(formData, "debtId"),
      amountMinor: parseAmountToMinor(str(formData, "amount"), user.baseCurrency),
      paidOn: str(formData, "paidOn") || todayIn(user.timezone),
      note: str(formData, "note") || null,
    });
    return successState(
      `Payment recorded: ${result.principalMinor / 100} principal, ${result.interestMinor / 100} interest.`,
    );
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not record the payment.");
  }
}

export async function deleteDebtAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const user = await requireActionUser();
    await deleteDebt(await getDb(), { userId: user.userId, debtId: str(formData, "debtId") });
    return successState("Debt removed.");
  } catch (error) {
    return errorState(error instanceof Error ? error.message : "Could not remove the debt.");
  }
}
