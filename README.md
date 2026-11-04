# Ledgerly

A personal finance platform built on a real double-entry ledger. Ledgerly covers accounts,
transactions, budgets, savings goals, bills, subscriptions, debts, analytics, multi-currency
records, receipts, CSV import/export and notifications — without requiring a bank connection.

> **Status:** implemented and locally verified. The private repository is
> [github.com/sagarxettri000/ledgerly-personal-finance](https://github.com/sagarxettri000/ledgerly-personal-finance).
> It has **not** been deployed to Vercel and no hosted PostgreSQL database has been provisioned.
> Local development and tests use PGlite; the app can also connect to PostgreSQL using
> `DATABASE_URL`. See
> [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the exact state and the path to production.

---

## Why it is different

Most budgeting apps store a number and hope it stays correct. Ledgerly posts every financial event
as a **balanced journal entry**:

```
Expense: Rs 500 groceries paid from cash
  Debit   Food & Dining   500.00
  Credit  Cash            500.00
```

Balances, budgets and reports are derived from those entries. Transfers move money without touching
income or spending. Corrections reverse and repost instead of rewriting history. The rules are
enforced server-side and covered by tests (`tests/ledger.test.ts`).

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
| `npm run test:e2e` | Playwright two-user browser journey (Chrome locally, Chromium in CI) |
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
| Savings goals | Targets, dates, contributions, withdrawals, milestones, linked account (progress kept separate from balances) |
| Bills | One-off and recurring, due/overdue/paid states, reminders, one-click payment that posts an expense |
| Subscriptions | Billing intervals, monthly and yearly equivalents, pause/cancel |
| Debts & loans | Principal, APR, amortisation projection, payoff estimate, payment recording with principal/interest split |
| Analytics | 12-month cash flow, category mix, net-worth trend, savings trend, budget performance, top merchants, debt report |
| Multi-currency | NPR, USD, EUR, GBP, INR; dated rates; per-currency balanced entries through clearing accounts |
| Receipts | PNG/JPEG/WebP/PDF up to 5 MB, private storage, authenticated streaming, deletion |
| Import/export | CSV preview with duplicate detection and atomic commit; formula-injection-safe export |
| Notifications | Bill reminders, budget thresholds, goal milestones; deduplicated |
| Auth | Registration, login, logout, password reset, email verification tokens, session revocation, brute-force limiter |
| Android | Native Kotlin/Jetpack Compose client with secure sign-in, encrypted offline snapshots, queued income/expense entries, and background sync |

### Install on a phone

The Android client is a native Kotlin/Jetpack Compose app, not a WebView. It supports account
registration and sign-in, a dashboard, linked account and transaction views, and recording income
or expenses. Download the tested debug APK from the **Get Android APK** link on the landing page
or in Settings. The **Android APK** GitHub Actions workflow runs native unit tests, publishes a
debug APK artifact, and updates `/downloads/ledgerly-android.apk` after a successful build on
`main`. Debug builds are for direct testing, not Play Store distribution; a release keystore and
signed Android App Bundle are required for Play Store submission.

After you sign in, Ledgerly caches the latest server snapshot encrypted with a device-only Android
Keystore key. Income and expense entries can be queued offline for existing base-currency accounts
and categories. They remain encrypted on the device until a network-connected background sync
posts them to the server. The server validates each entry and uses its idempotency key to prevent
duplicates. Rejected entries remain on the device with an error and can be retried or discarded.
Offline work requires a prior successful sign-in and downloaded snapshot.

The native client is an initial mobile feature set, not full web-app parity. Account creation,
transfers, budgets, bills, analytics, receipts, and other advanced tools remain available in the
web app and are not currently implemented as native screens. It requests internet access only; no
notification, contacts, location, camera, or storage permissions are requested.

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
    services/          Ledger, transactions, budgets, goals, bills, debts, reports…
    actions/           Typed server actions used by the UI
tests/                 Vitest suites against a real migrated database
drizzle/               Generated SQL migrations
scripts/               Migration, demo seed and reset scripts
docs/                  Architecture, rules, operations
```

---

## Environment variables

See `.env.example` for the supported settings. Email provider credentials are needed only to send
password reset messages:

| Name | Default | Notes |
| --- | --- | --- |
| `DATABASE_PATH` | `./data/ledgerly-pg` | Local PGlite data directory (ignored by git) |
| `DATABASE_URL` | unset | Optional PostgreSQL connection string; takes precedence over PGlite |
| `UPLOAD_DIR` | `./data/uploads` | Private receipts directory |
| `APP_URL` | local URL in development | Public origin used to build password reset links |
| `RESEND_API_KEY` | unset | Optional; enables transactional password reset email through Resend |
| `RESEND_FROM_EMAIL` | unset | Sender address on a domain verified with Resend |
| `SESSION_TTL_DAYS` | `30` | Session lifetime |
| `DEV_SHOW_AUTH_LINKS` | `1` | Shows reset links in local development logs when email is unconfigured |

No secret is required to run locally, and no credential is committed.

---

## Known limitations (honest list)

- **No production deployment.** The private GitHub repository exists, but there is no Vercel
  deployment or hosted database. Configure a managed PostgreSQL database and durable receipt
  storage before deploying to a serverless host.
- **No hosted Postgres verification.** The schema and runtime support PostgreSQL, but this
  environment has only verified the PGlite PostgreSQL engine; no managed PostgreSQL service has
  been provisioned.
- **Email delivery requires configuration.** Password reset emails use Resend when
  `RESEND_API_KEY` and `RESEND_FROM_EMAIL` are set. Configure a verified sender domain before
  enabling delivery in production. Email verification messages are not yet sent.
- **Notifications are pull-based.** They are generated when the app is opened; no cron worker runs.
- **No MFA.** Session management and password change are implemented; TOTP is not.
- **Limited browser automation.** Playwright covers one critical two-user ledger/isolation journey,
  responsive overflow and an axe scan. There is no full cross-browser matrix or exhaustive E2E suite.
- **Net-worth history** converts each month's balances at the latest known rate, not at that month's
  rate. It is labelled indicative in the UI.
- **No bank integrations.** The data model is ready for them; none are implemented.
