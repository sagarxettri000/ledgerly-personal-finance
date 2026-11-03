# Changelog

## [1.0.2] — 2026-11-03

Delivery and verification hardening; Vercel deployment still not performed.

### Added
- Private GitHub repository with the full source, docs and CI workflow.
- Playwright end-to-end suite: two-user registration, account opening balance, expense posting,
  balanced journal, CSV download, logout/login persistence, cross-user isolation, 320px overflow
  and an axe WCAG A/AA scan. `npm run test:e2e`.
- Reliable same-origin `POST /api/logout` route that revokes the session, clears the cookie and
  redirects. The previous client-form action did not navigate in real browsers.

### Fixed
- Axe serious findings: contrast-adjusted muted/faint neutrals now meet 4.5:1; search and account
  menu accessible names include their visible text.

### Verified
- `npm run typecheck`, `npm run lint`, `npm test` (44/44), `npm run build` (26 routes), and
  `npm run test:e2e` (1/1) pass locally.
- `npm audit --omit=dev` reports 2 residual Next/PostCSS advisories; the breaking `--force` upgrade
  to Next 16 was deliberately not applied.

## [1.0.1] — 2026-11-03

Correctness and verification pass; still not deployed.

### Fixed
- Currency conversion now uses exact BigInt arithmetic instead of floating point, preserving the
  "integer minor units only" rule for authoritative amounts (including negative rounding).
- Foreign-currency accounts can now be created with an opening balance. Opening equity is posted in
  the account's own currency, so each journal entry balances per currency without inventing a rate.
- Bills and subscriptions now reject another user's account/category ids, and bills reject income
  categories. Bill edits validate name, amount, date, recurrence and ownership.
- CSV imports parse amounts using the selected account's currency rather than a hardcoded NPR.
- Debt payment interest is calculated with integer half-up arithmetic.
- The 320px header no longer overflows horizontally; the wordmark is hidden below 380px.

### Added
- `tests/money.test.ts` and `tests/finance.test.ts`: 26 new cases covering parsing, exact conversion,
  budgets, goals, bills, subscriptions, debts, reports, isolation, CSV import/export and formula
  injection. Total suite: 44 tests across 3 files.
- GitHub Actions workflow running install, typecheck, lint, tests and build.

### Verified
- `npm run typecheck`, `npm run lint`, `npm test` (44/44) and `npm run build` pass locally.
- Browser: sign-in, dashboard, expense creation, balanced journal inspection, accounts page.

## [1.0.0] — 2026-11-03

First complete build of Ledgerly. Implemented and locally verified; not deployed.

### Foundation
- Next.js 15.5 (App Router), React 19, TypeScript strict, Tailwind CSS v4, Manrope.
- Design tokens for the mandated palette, reusable UI primitives, native-dialog modals,
  accessible form patterns, chart components with text alternatives.
- Marketing landing page, authentication screens, responsive app shell with desktop and mobile
  navigation.

### Database and security
- 30-table Drizzle schema with constraints, indexes and explicit deletion behaviour.
- Generated SQL migrations and a migration runner with reference-data seeding.
- scrypt password hashing, hashed session tokens, httpOnly cookies, session revocation,
  database-backed login throttling, audit logging.
- Two-user isolation assertions in the test suite.

### Financial engine
- Integer minor-unit money handling with safe parsing, formatting and conversion.
- Double-entry posting with per-currency balance enforcement and atomic writes.
- Opening balances through equity; transfers without income/expense distortion; refunds that reduce
  spending; reversals; reversal-based edits; idempotency keys.
- Cross-currency clearing accounts and dated exchange rates.
- 18 passing ledger tests covering the invariants.

### Core product
- Dashboard with budget tiles, plan card, cash-flow chart, net worth, goals, bills, recent activity
  and category breakdown.
- Transactions with filters, search, pagination, splits, detail view, journal inspection, void/edit,
  receipts and CSV export.
- Accounts with opening balances, archiving, transfers and net-worth summary.
- Budgets with weekly/monthly/yearly/custom periods, category limits, rollover and progress.
- Savings goals with contributions, withdrawals and required monthly pace.
- Bills with recurrence, overdue tracking, reminders and payment that posts an expense.
- Subscriptions with interval equivalents; debts with amortisation projections and payments.
- Analytics: 12-month cash flow, categories, net worth, savings trend, merchants, budget performance,
  debt report.
- CSV import with preview, duplicate detection and atomic commit; authenticated import template.
- Notifications with dedupe; settings for profile, security, notifications, rates, data and deletion.
- PWA manifest, service worker for static assets, offline page, health endpoint.

### Documentation
- README, architecture, database, API, financial rules, security, testing, deployment and
  backup/recovery documents.

### Known limitations
- No deployment (no GitHub/Vercel credentials), no PostgreSQL instance, no email provider,
  no MFA, no Playwright suite, no Lighthouse/axe measurements, no restore drill.
