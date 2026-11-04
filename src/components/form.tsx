"use client";

import { useActionState, useEffect, useId, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Alert, Button } from "@/components/ui";
import { idleState, type ActionState } from "@/server/actions/types";
import { cn } from "@/lib/cn";

export function SubmitButton({
  children = "Save",
  variant = "primary",
  className,
  size = "md",
}: {
  children?: ReactNode;
  variant?: "primary" | "secondary" | "danger" | "sky" | "ghost";
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant={variant}
      size={size}
      className={className}
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? "Working…" : children}
    </Button>
  );
}

export type ServerAction = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function FormShell({
  action,
  children,
  submitLabel = "Save",
  submitVariant = "primary",
  cancel,
  className,
  closeOnSuccess = true,
  footer,
}: {
  action: ServerAction;
  children: ReactNode;
  submitLabel?: string;
  submitVariant?: "primary" | "secondary" | "danger" | "sky";
  cancel?: ReactNode;
  className?: string;
  closeOnSuccess?: boolean;
  footer?: ReactNode;
}) {
  const [state, formAction] = useActionState(action, idleState);
  const router = useRouter();

  useEffect(() => {
    if (state.status !== "success") return;
    if (closeOnSuccess) {
      const dialog = document.querySelector("dialog[open]");
      if (dialog instanceof HTMLDialogElement) dialog.close();
      window.location.reload();
      return;
    }
    router.refresh();
  }, [state, closeOnSuccess, router]);

  return (
    <form action={formAction} className={cn("space-y-4", className)}>
      {children}
      {state.status === "error" && state.message ? (
        <Alert tone="danger">{state.message}</Alert>
      ) : null}
      {state.status === "success" && state.message ? (
        <Alert tone="success">{state.message}</Alert>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {cancel}
        {footer}
        <SubmitButton variant={submitVariant}>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}

/** Hidden idempotency key generated once per form mount. */
export function IdempotencyField() {
  const [key, setKey] = useState("");
  const id = useId();
  useEffect(() => {
    setKey(crypto.randomUUID());
  }, []);
  return <input type="hidden" name="idempotencyKey" value={key} id={id} />;
}
