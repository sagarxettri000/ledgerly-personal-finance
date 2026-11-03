"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Server-side details are intentionally not shown to the user.
    console.error("[ledgerly] unexpected UI error", error.digest ?? error.message);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
      <div className="surface max-w-md p-8 text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-danger">Something went wrong</p>
        <h1 className="mt-3 text-2xl font-extrabold text-ink">We hit an unexpected error</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
          Your financial data was not modified by this error. Try again, and if it persists check the
          server logs with the reference below.
        </p>
        {error.digest ? (
          <p className="mt-3 rounded-lg bg-canvas px-3 py-2 font-mono text-[11px] text-muted">
            Reference: {error.digest}
          </p>
        ) : null}
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-5 text-sm font-semibold text-white"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
