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
| Mobile | Android APK wrapping the hosted app, plus a passphrase-encrypted offline snapshot and queued income/expense sync |

### Install on a phone

The Android APK is built by the **Android APK** GitHub Actions workflow. Download
`ledgerly-android-apk` from a successful workflow run's **Artifacts** section and install it on
your Android device. This CI artifact is debug-signed for direct testing, not a Play Store release;
production distribution and seamless app updates require a private release keystore configured
outside the repository. The APK opens the hosted Ledgerly service; an internet connection is needed
to sign in, view current server data, and use features outside the offline ledger.

While signed in, open **Settings → Data & privacy → Offline access on this device** and set a
device-only passphrase to download an encrypted snapshot. Open **Offline ledger** to unlock it.
While disconnected, you can review that snapshot and queue income or expense entries using
existing base-currency accounts and categories. Reconnect and sign in to the same account to sync.
The server validates every entry and uses an idempotency key so retrying does not duplicate it.
Unconfirmed or rejected entries remain encrypted on the device and show a reason; transfers,
receipts, non-base-currency entries, and current reports are not available offline. Ledgerly cannot
recover the device passphrase. Keep the APK updated from a new successful workflow artifact.

The existing installable PWA remains available. It shares the encrypted offline ledger, but the
APK is a hosted-web Android wrapper, not a fully native interface. It requests no unrelated device
permissions.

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
