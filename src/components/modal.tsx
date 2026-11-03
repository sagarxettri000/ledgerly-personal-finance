"use client";

import { useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Native <dialog> gives us a focus trap, Escape handling and inert background
 * without shipping a modal library.
 */
export function Modal({
  trigger,
  title,
  description,
  children,
  wide,
  triggerClassName,
}: {
  trigger: ReactNode;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
  triggerClassName?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = `modal-${title.replace(/\W+/g, "-").toLowerCase()}`;

  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        className={cn("inline-flex", triggerClassName)}
      >
        {trigger}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        className={cn(
          "fixed inset-0 z-50 m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-card border border-line bg-white p-0 text-ink shadow-float backdrop:bg-ink/45 backdrop:backdrop-blur-sm",
          wide ? "max-w-3xl" : "max-w-lg",
        )}
        onClick={(event) => {
          // Click on the backdrop (the dialog element itself) closes it.
          if (event.target === ref.current) ref.current?.close();
        }}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-white/95 px-5 py-4 backdrop-blur sm:px-6">
          <div>
            <h2 id={titleId} className="text-lg font-bold">
              {title}
            </h2>
            {description ? <p className="mt-0.5 text-[13px] text-muted">{description}</p> : null}
          </div>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="rounded-full p-2 text-muted transition-colors hover:bg-canvas hover:text-ink"
            aria-label="Close dialog"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="px-5 py-5 sm:px-6">{children}</div>
      </dialog>
    </>
  );
}
