export interface ActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  /** Non-sensitive payloads only (never passwords or tokens). */
  data?: Record<string, string>;
}

export const idleState: ActionState = { status: "idle" };

export function errorState(message: string, fieldErrors?: Record<string, string>): ActionState {
  return { status: "error", message, fieldErrors };
}

export function successState(message: string, data?: Record<string, string>): ActionState {
  return { status: "success", message, data };
}

/** Collapse unexpected errors into a safe, non-revealing message. */
export function safeError(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof Error) {
    // Domain validation errors are safe to show; anything else is generic.
    const safeNames = new Set(["MoneyError", "LedgerError"]);
    if (safeNames.has(error.name)) return error.message;
    if (error.name === "ZodError") return "Please check the highlighted fields.";
  }
  return fallback;
}
