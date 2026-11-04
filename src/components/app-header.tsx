"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  Bell,
  ChevronDown,
  FileUp,
  Landmark,
  LayoutDashboard,
  LogOut,
  PiggyBank,
  Receipt,
  Settings,
  Target,
  TrendingUp,
  CreditCard,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { GlobalSearch } from "./global-search";

const PRIMARY = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/budgets", label: "Budgets", icon: Wallet },
];

const MORE = [
  { href: "/goals", label: "Savings goals", icon: Target },
  { href: "/bills", label: "Upcoming bills", icon: Receipt },
  { href: "/subscriptions", label: "Subscriptions", icon: CreditCard },
  { href: "/debts", label: "Debts & loans", icon: PiggyBank },
  { href: "/analytics", label: "Analytics", icon: TrendingUp },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/import", label: "Import & export", icon: FileUp },
  { href: "/settings", label: "Settings", icon: Settings },
];

const MOBILE_TABS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/transactions", label: "Activity", icon: ArrowLeftRight },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/budgets", label: "Budgets", icon: Wallet },
  { href: "/bills", label: "Bills", icon: Receipt },
];

export function AppHeader({
  displayName,
  email,
  unread,
}: {
  displayName: string;
  email: string;
  unread: number;
}) {
  const pathname = usePathname();
  const initials = displayName
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
      <header className="bg-[#30568A] text-white">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center gap-4 px-4 sm:h-[72px] sm:px-6 lg:px-8">
          <Link href="/dashboard" className="flex shrink-0 items-center gap-2.5" aria-label="Ledgerly home">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none">
                <path d="M4 6.5 12 3l8 3.5-8 3.5-8-3.5Z" fill="#fff" />
                <path d="M4 11.5 12 15l8-3.5" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
                <path d="M4 16.5 12 20l8-3.5" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" opacity="0.7" />
              </svg>
            </span>
            <span className="hidden text-[17px] font-extrabold tracking-tight min-[380px]:inline">
              Ledgerly
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden lg:block">
            <ul className="flex items-center gap-1">
              {PRIMARY.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isActive(item.href) ? "page" : undefined}
                    className={cn(
                      "inline-flex h-10 items-center rounded-full px-4 text-[13.5px] font-medium transition-colors",
                      isActive(item.href)
                        ? "bg-white/20 text-white shadow-inner ring-1 ring-white/20"
                        : "text-white/80 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
              <li>
                <details className="group relative">
                  <summary className="inline-flex h-10 cursor-pointer list-none items-center gap-1 rounded-full px-4 text-[13.5px] font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white [&::-webkit-details-marker]:hidden">
                    More
                    <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="absolute left-0 top-12 z-40 w-56 rounded-2xl border border-line bg-white p-2 text-ink shadow-float">
                    <ul>
                      {MORE.map((item) => {
                        const Icon = item.icon;
                        return (
                          <li key={item.href}>
                            <Link
                              href={item.href}
                              className={cn(
                                "flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium hover:bg-canvas",
                                isActive(item.href) && "bg-sky-soft text-navy",
                              )}
                            >
                              <Icon size={16} aria-hidden="true" className="text-muted" />
                              {item.label}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </details>
              </li>
            </ul>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <GlobalSearch />
            <Link
              href="/notifications"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-white/12 text-white transition-colors hover:bg-white/20"
              aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            >
              <Bell size={17} aria-hidden="true" />
              {unread > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-navy">
                  {unread > 9 ? "9+" : unread}
                </span>
              ) : null}
            </Link>

            <details className="group relative">
              <summary
                className="flex cursor-pointer list-none items-center gap-2 rounded-full p-1 pr-2 transition-colors hover:bg-white/10 [&::-webkit-details-marker]:hidden"
                aria-label={`${initials || "L"} account menu`}
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-[12px] font-bold ring-1 ring-white/30">
                  {initials || "L"}
                </span>
                <ChevronDown size={14} className="text-white/70" aria-hidden="true" />
              </summary>
              <div className="absolute right-0 top-12 z-40 w-60 rounded-2xl border border-line bg-white p-2 text-ink shadow-float">
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-semibold">{displayName}</p>
                  <p className="truncate text-[12px] text-muted">{email}</p>
                </div>
                <div className="my-1 h-px bg-line" />
                <Link
                  href="/settings"
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium hover:bg-canvas"
                >
                  <Settings size={16} className="text-muted" aria-hidden="true" />
                  Settings
                </Link>
                <form action="/api/logout" method="post">
                  <button
                    type="submit"
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-danger hover:bg-danger-soft"
                  >
                    <LogOut size={16} aria-hidden="true" />
                    Sign out
                  </button>
                </form>
              </div>
            </details>
          </div>
        </div>
      </header>

      <nav
        aria-label="Mobile"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <ul className="mx-auto flex max-w-lg items-stretch justify-between px-2 py-1.5">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = isActive(tab.href);
            return (
              <li key={tab.href} className="flex-1">
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10px] font-semibold",
                    active ? "text-navy" : "text-muted",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-7 w-10 items-center justify-center rounded-full",
                      active && "bg-sky-soft",
                    )}
                  >
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  {tab.label}
                </Link>
              </li>
            );
          })}
          <li className="flex-1">
            <details className="group relative">
              <summary
                className={cn(
                  "flex min-h-12 cursor-pointer list-none flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10px] font-semibold [&::-webkit-details-marker]:hidden",
                  MORE.some((item) => isActive(item.href)) ? "text-navy" : "text-muted",
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-10 items-center justify-center rounded-full",
                    MORE.some((item) => isActive(item.href)) && "bg-sky-soft",
                  )}
                >
                  <Settings size={18} aria-hidden="true" />
                </span>
                More
              </summary>
              <div className="absolute bottom-full right-0 mb-2 max-h-[min(70dvh,28rem)] w-60 overflow-y-auto rounded-2xl border border-line bg-white p-2 text-ink shadow-float">
                <ul>
                  {MORE.map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          className={cn(
                            "flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium hover:bg-canvas",
                            isActive(item.href) && "bg-sky-soft text-navy",
                          )}
                        >
                          <ItemIcon size={16} aria-hidden="true" className="text-muted" />
                          {item.label}
                          {item.href === "/notifications" && unread > 0 ? (
                            <span className="ml-auto rounded-full bg-sky-soft px-2 py-0.5 text-[10px] font-bold text-navy">
                              {unread > 9 ? "9+" : unread}
                            </span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </details>
          </li>
        </ul>
      </nav>
    </>
  );
}
