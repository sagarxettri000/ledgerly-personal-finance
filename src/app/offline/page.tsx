import Link from "next/link";

export const metadata = { title: "Offline" };

export default function OfflinePage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
      <div className="surface max-w-md p-8 text-center">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky">Offline</p>
        <h1 className="mt-3 text-2xl font-extrabold text-ink">You&apos;re not connected</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
          Ledgerly doesn&apos;t cache your financial data for offline use. Reconnect to see your
          accounts and record transactions — this keeps your books consistent.
        </p>
        <Link
          href="/dashboard"
          className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-5 text-sm font-semibold text-white"
        >
          Try again
        </Link>
      </div>
    </div>
  );
}
