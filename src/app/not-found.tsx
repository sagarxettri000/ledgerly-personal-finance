import Link from "next/link";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
      <div className="surface max-w-md p-8 text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky">404</p>
        <h1 className="mt-3 text-2xl font-extrabold text-ink">We couldn&apos;t find that page</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
          The link may be broken, or the record may belong to another account.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Link href="/dashboard" className="inline-flex h-11 items-center rounded-full bg-ink px-5 text-sm font-semibold text-white">
            Go to dashboard
          </Link>
          <Link href="/transactions" className="inline-flex h-11 items-center rounded-full border border-line px-5 text-sm font-semibold text-ink">
            Transactions
          </Link>
        </div>
      </div>
    </div>
  );
}
