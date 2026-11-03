"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Search, X } from "lucide-react";
import { searchAction, type SearchHit } from "@/server/actions/settings";

const KIND_LABEL: Record<SearchHit["kind"], string> = {
  transaction: "Transaction",
  account: "Account",
  category: "Category",
  bill: "Bill",
  goal: "Goal",
};

export function GlobalSearch({ compact = false }: { compact?: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [pending, startTransition] = useTransition();

  const open = useCallback(() => {
    dialogRef.current?.showModal();
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        open();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (query.trim().length < 2) {
      setHits([]);
      return;
    }
    const handle = setTimeout(() => {
      startTransition(async () => {
        try {
          const results = await searchAction(query);
          setHits(results);
        } catch {
          setHits([]);
        }
      });
    }, 220);
    return () => clearTimeout(handle);
  }, [query]);

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="inline-flex h-10 items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3.5 text-[13px] font-medium text-white/90 transition-colors hover:bg-white/20"
      >
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">
          Search transactions, accounts, categories, bills and goals
        </span>
        {compact ? null : (
          <>
            <span className="hidden sm:inline">Search</span>
            <kbd
              aria-hidden="true"
              className="ml-2 hidden rounded-md border border-white/25 px-1.5 py-0.5 text-[10px] font-semibold sm:inline"
            >
              ⌘K
            </kbd>
          </>
        )}
      </button>

      <dialog
        ref={dialogRef}
        aria-label="Search"
        className="fixed inset-0 z-50 m-auto mt-[12vh] max-h-[70dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-card border border-line bg-white p-0 shadow-float backdrop:bg-ink/45 backdrop:backdrop-blur-sm"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Search size={18} className="text-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search transactions, bills, goals…"
            className="w-full border-0 bg-transparent text-sm outline-none placeholder:text-faint"
            aria-label="Search query"
          />
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-full p-1.5 text-muted hover:bg-canvas"
            aria-label="Close search"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="max-h-[52dvh] overflow-y-auto p-2">
          {query.trim().length < 2 ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted">
              Type at least two characters to search your records.
            </p>
          ) : pending ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted">Searching…</p>
          ) : hits.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted">No matches found.</p>
          ) : (
            <ul>
              {hits.map((hit) => (
                <li key={`${hit.kind}-${hit.id}`}>
                  <Link
                    href={hit.href}
                    onClick={() => dialogRef.current?.close()}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 hover:bg-canvas focus-visible:bg-canvas"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{hit.title}</span>
                      <span className="block truncate text-[12px] text-muted">{hit.subtitle}</span>
                    </span>
                    <span className="shrink-0 rounded-full bg-sky-soft px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-navy">
                      {KIND_LABEL[hit.kind]}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </dialog>
    </>
  );
}
