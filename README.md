# Ledgerly — Personal Finance With a Real Double-Entry Ledger

[![Download Android APK](https://img.shields.io/badge/Download-Android%20APK-2ea043?style=for-the-badge)](https://github.com/sagarxettri000/ledgerly-personal-finance/raw/main/public/downloads/ledgerly-android.apk)
[![Download source ZIP](https://img.shields.io/badge/Download-Source%20ZIP-2563eb?style=for-the-badge)](https://github.com/sagarxettri000/ledgerly-personal-finance/archive/refs/heads/main.zip)
[![Tests](https://img.shields.io/badge/tests-vitest%2044%20passing-brightgreen)](tests)

## Download

| What | File | Where |
| --- | --- | --- |
| **Android app (debug APK)** | `public/downloads/ledgerly-android.apk` | [Download the APK](https://github.com/sagarxettri000/ledgerly-personal-finance/raw/main/public/downloads/ledgerly-android.apk) |
| **Full source code** | `ledgerly-personal-finance-main.zip` | [Download the ZIP](https://github.com/sagarxettri000/ledgerly-personal-finance/archive/refs/heads/main.zip) |
| **Every version** | releases page | [Open releases](https://github.com/sagarxettri000/ledgerly-personal-finance/releases) |

The APK is a debug build for direct testing on a phone, not a Play Store release. The
**Android APK** workflow rebuilds it and updates `public/downloads/ledgerly-android.apk` after
successful builds on `main`. If that file is missing, run the workflow or build the app in
`android/` with Gradle.

## What it is

A personal finance platform built on a real double-entry ledger. Ledgerly covers accounts,
transactions, budgets, savings goals, bills, subscriptions, debts, analytics, multi-currency
records, receipts, CSV import/export and notifications — without requiring a bank connection.

> **Status:** implemented and locally verified. Payments data is never sent to a bank or a
> third party. Local development and tests use PGlite; the app can also connect to PostgreSQL
> with `DATABASE_URL`. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) before you host it.

---

## Why it is different

Most budgeting apps store a number and hope it stays correct. Ledgerly posts every financial
event as a **balanced journal entry**:

```
Expense: 500 groceries paid from cash
  Debit   Food & Dining   500.00
  Credit  Cash            500.00
```

Balances, budgets and reports are derived from those entries. Transfers move money without
touching income or spending. Corrections reverse and repost instead of rewriting history. The
rules are enforced server-side and covered by tests (`tests/ledger.test.ts`).

---

## Quick start

Requirements: Node.js 20.9+ (tested on Node 24), npm 10+.

```bash
npm install
cp .env.example .env          # optional; sensible defaults are built in
npm run db:migrate            # creates ./data/ledgerly.db and seeds reference data
npm run dev                   # http://localhost:3000
```

Create an account at `/register`, then add a cash or bank account with an opening balance.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run typecheck` | TypeScript, strict mode, no emit |
| `npm test` | Vitest money, ledger and finance suites (44 tests) |
| `npm run test:e2e` | Playwright two-user browser journey |
| `npm run db:generate` | Generate a new SQL migration from the schema |
| `npm run db:migrate` | Apply migrations and seed reference data |
| `npm run db:seed` | Seed a demo user with realistic data |
| `npm run db:reset` | **Development only:** delete the local database and uploads |

---

## Feature map

| Area | What works |
| --- | --- |
| Accounts | Cash, bank, savings, wallet, card, loan, investment; opening balances; archive/restore; balances derived from the ledger |
| Transactions | Income, expense (with splits), transfer, refund, adjustment; filters, search, pagination; void; edit via reversal |
| Budgets | Weekly, monthly, yearly, custom; per-category limits; rollover; progress from ledger spend |
| Savings goals | Targets, dates, contributions, withdrawals, milestones, linked account |
| Bills | One-off and recurring, due/overdue/paid states, reminders, one-click payment that posts an expense |
| Subscriptions | Billing intervals, monthly and yearly equivalents, pause/cancel |
| Debts & loans | Principal, APR, amortisation projection, payoff estimate, payment with principal/interest split |
| Analytics | 12-month cash flow, category mix, net-worth trend, savings trend, budget performance, top merchants, debt report |
| Multi-currency | NPR, USD, EUR, GBP, INR; dated rates; per-currency balanced entries through clearing accounts |
| Receipts | PNG/JPEG/WebP/PDF up to 5 MB, private storage, authenticated streaming, deletion |
| Import/export | CSV preview with duplicate detection and atomic commit; formula-injection-safe export |
| Notifications | Bill reminders, budget thresholds, goal milestones; deduplicated |
| Auth | Registration, login, logout, password reset, email verification tokens, session revocation, brute-force limiter |
| Android | Native Kotlin/Jetpack Compose client with secure sign-in, encrypted offline snapshots, queued entries, background sync |

### Install on a phone

The Android client is a native Kotlin/Jetpack Compose app, not a WebView. It supports account
registration and sign-in, a dashboard, linked account and transaction views, and recording
income or expenses. Download the tested debug APK from the link at the top of this page or from
the **Get Android APK** link in Settings.

After sign-in, Ledgerly caches the latest server snapshot encrypted with a device-only Android
Keystore key. Income and expense entries can be queued offline for existing base-currency
accounts and categories, then synced. The server validates each entry and uses its idempotency
key to prevent duplicates. Rejected entries stay on the device with an error and can be
retried or discarded. Offline work needs a prior successful sign-in and snapshot download.

The native client is an initial feature set, not full web-app parity. Transfers, budgets, bills,
analytics, receipts and other advanced tools are in the web app only. The app requests internet
access only; no notification, contacts, location, camera or storage permissions.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Database](docs/DATABASE.md)
- [Financial rules](docs/FINANCIAL_RULES.md)
- [API & server actions](docs/API.md)
- [Security](docs/SECURITY.md)
- [Testing](docs/TESTING.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Backup & recovery](docs/BACKUP_AND_RECOVERY.md)
- [Changelog](CHANGELOG.md)

---

## Project structure

```
src/
  app/                 Next.js App Router: marketing, auth, app shell, APIs
  components/          Design system, charts, forms, navigation
  lib/                 Money, dates, class names
  server/
    auth/              Passwords, sessions, guards, rate limiting
    db/                Drizzle schema, client, reference seed
  services/            Ledger, transactions, budgets, goals, bills, debts, reports…
    actions/           Typed server actions used by the UI
android/               Native Kotlin/Jetpack Compose client
tests/                 Vitest suites against a real migrated database
drizzle/               Generated SQL migrations
scripts/               Migration, demo seed and reset scripts
docs/                  Architecture, rules, operations
public/downloads/      Downloadable builds (Android APK)
```

---

## Environment variables

See `.env.example`. Email credentials are needed only to send password reset messages.

| Name | Default | Notes |
| --- | --- | --- |
| `DATABASE_PATH` | `./data/ledgerly-pg` | Local PGlite data directory (ignored by git) |
| `DATABASE_URL` | unset | Optional PostgreSQL connection string; takes precedence over PGlite |
| `UPLOAD_DIR` | `./data/uploads` | Private receipts directory |
| `APP_URL` | local URL in development | Public origin used to build password reset links |
| `RESEND_API_KEY` | unset | Optional; enables password reset email through Resend |
| `RESEND_FROM_EMAIL` | unset | Sender address on a verified domain |
| `SESSION_TTL_DAYS` | `30` | Session lifetime |
| `DEV_SHOW_AUTH_LINKS` | `1` | Shows reset links in local logs when email is unconfigured |

No secret is required to run locally, and no credential is committed.

---

## Known limitations (honest list)

- **No managed PostgreSQL verification.** The schema and runtime support PostgreSQL, but only
  PGlite has been tested here. Configure a managed database and durable receipt storage before
  you deploy to a serverless host.
- **Email delivery requires configuration.** Configure a verified sender domain before you
  enable password reset mail in production. Email verification messages are not sent yet.
- **Notifications are pull-based.** They are generated when the app is opened; no cron worker runs.
- **No MFA.** Session management and password change are implemented; TOTP is not.
- **Limited browser automation.** Playwright covers one two-user ledger/isolation journey,
  responsive overflow and an axe scan. There is no full cross-browser matrix.
- **Net-worth history** converts each month's balances at the latest known rate, not at that
  month's rate. It is labelled indicative in the UI.
- **No bank integrations.** The data model is ready for them; none are implemented.

---

## Licence

See the repository for licence terms. Copyright (c) 2026 Sagar Katwal.
