import Link from "next/link";
import { Check } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="hero-gradient relative hidden flex-col justify-between p-10 text-white lg:flex">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Ledgerly home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none">
              <path d="M4 6.5 12 3l8 3.5-8 3.5-8-3.5Z" fill="#fff" />
              <path d="M4 11.5 12 15l8-3.5" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="M4 16.5 12 20l8-3.5" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" opacity="0.7" />
            </svg>
          </span>
          <span className="text-lg font-extrabold tracking-tight">Ledgerly</span>
        </Link>

        <div className="max-w-md">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/70">
            Personal finance, clearly
          </p>
          <h1 className="mt-4 text-[42px] font-extrabold leading-[1.05]">
            Know exactly
            <br />
            where you stand.
          </h1>
          <p className="mt-4 text-[14.5px] leading-relaxed text-white/80">
            Every balance in Ledgerly comes from a balanced journal entry. That means the number on
            your dashboard is the same number your reports use — and you can always see why.
          </p>
          <ul className="mt-8 space-y-3 text-[13px] text-white/85">
            {[
              "Double-entry ledger with invariant tests",
              "Budgets, goals, bills and subscriptions",
              "Multi-currency with historical rates",
              "Private receipts and CSV import/export",
            ].map((item) => (
              <li key={item} className="flex items-center gap-2.5">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20">
                  <Check size={12} aria-hidden="true" />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[11px] text-white/55">
          Ledgerly is a demonstration product. Do not store real banking credentials.
        </p>
      </aside>

      <div className="flex flex-col bg-white">
        <div className="flex items-center justify-between px-5 py-5 sm:px-8 lg:hidden">
          <Link href="/" className="flex items-center gap-2 text-ink" aria-label="Ledgerly home">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy text-white">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none">
                <path d="M4 6.5 12 3l8 3.5-8 3.5-8-3.5Z" fill="#fff" />
                <path d="M4 11.5 12 15l8-3.5" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="text-[16px] font-extrabold">Ledgerly</span>
          </Link>
          <Link href="/" className="text-[13px] font-semibold text-muted hover:text-ink">
            Back home
          </Link>
        </div>
        <main id="main" className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8">
          <div className="w-full max-w-md">{children}</div>
        </main>
        <footer className="px-5 py-6 text-center text-[11.5px] text-faint sm:px-8">
          Your data stays yours. Read the{" "}
          <Link href="/" className="underline hover:text-ink">
            product overview
          </Link>
          .
        </footer>
      </div>
    </div>
  );
}
