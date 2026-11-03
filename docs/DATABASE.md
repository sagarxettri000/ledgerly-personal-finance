# Database

Local development and automated tests use **PGlite**, an embedded PostgreSQL engine. Set
`DATABASE_URL` (or `POSTGRES_URL`) to connect to managed PostgreSQL; otherwise the application
persists PGlite data under `DATABASE_PATH`. The schema is PostgreSQL-native Drizzle in
`src/server/db/schema.ts`; migrations are generated into `drizzle/` and applied with
`npm run db:migrate`. The legacy SQLite migration archive is retained in `drizzle-sqlite/` and is
not used by the current runtime.

---

## Conventions

- IDs: application-generated UUIDv4 text.
- Money and exchange rates: `BIGINT` integer minor units/millionths; do not use floating-point values.
- Dates: `TEXT` `YYYY-MM-DD` (calendar dates).
- Timestamps: `BIGINT` epoch milliseconds.
- Every user-owned table carries `user_id`, and every query in the service layer filters on it.
- PostgreSQL foreign keys are enforced, with deliberate `ON DELETE` behaviour.

---

## Tables

### Identity & security

| Table | Purpose | Key constraints |
| --- | --- | --- |
| `users` | Login identity | unique `email`; soft delete via `deleted_at` |
| `profiles` | Base currency, timezone, locale | PK = `user_id`, cascade |
| `user_preferences` | Notifications, week start, theme | PK = `user_id` |
| `sessions` | Server sessions | unique `token_hash`; expiry; revocation |
| `auth_tokens` | Email verification, password reset | unique hash; single use; expiry |
| `login_attempts` | Brute-force window | index on `(email_lower, created_at)` |

### Reference data

| Table | Purpose |
| --- | --- |
| `currencies` | ISO code, exponent, symbol, locale |
| `exchange_rates` | Dated rate in millionths, unique `(base, quote, as_of)` |
| `account_types` | Cash/bank/savings/wallet/investment/card/loan, classification |

### Money

| Table | Purpose | Notes |
| --- | --- | --- |
| `accounts` | User accounts | unique `(user_id, name)`; archive flag |
| `categories` | Income/expense categories | unique `(user_id, kind, name)` |
| `ledger_accounts` | Chart of accounts | unique `(user_id, code)`; links to account/category |
| `journal_entries` | Entry header | unique `(user_id, entry_number)` and `(user_id, idempotency_key)` |
| `journal_lines` | Debit/credit lines | CHECK exactly one side non-zero |
| `transactions` | User-facing projection | CHECK amount > 0; indexes by date/account/category |
| `transaction_splits` | Split expenses | sum validated in service |
| `transfers` | Transfer detail (FX, fee) | CHECK distinct accounts |

### Planning

| Table | Purpose |
| --- | --- |
| `budgets`, `budget_allocations` | Period budgets per category |
| `savings_goals`, `goal_contributions` | Goal targets and contributions/withdrawals |
| `bills` | Due dates, recurrence, payment link |
| `subscriptions` | Intervals, next payment, status |
| `debts`, `loan_payments` | Principal, outstanding, interest split |

### Documents, notifications, jobs

| Table | Purpose |
| --- | --- |
| `attachments` | Private receipt metadata; unique stored name |
| `notifications` | Deduplicated alerts, unique `(user_id, dedupe_key)` |
| `import_jobs` | Import totals and error report |
| `export_jobs` | Export audit rows |
| `audit_logs` | Sensitive actions with actor and metadata |

Missing from the original specification and deliberately not created:
`recurring_rules` / `recurring_occurrences` (recurrence lives on bills and subscriptions and the next
occurrence is created on payment), `device_sessions` (covered by `sessions`),
`notification_preferences` (folded into `user_preferences`), `ledger_accounts` row-per-currency
clearing accounts created lazily. See "Deviations" below.

---

## Ownership

Every user-owned table has `user_id` with `ON DELETE CASCADE` (or `SET NULL` for historical
references such as a deleted account on a bill). The service layer always includes
`and eq(table.userId, userId)` in reads and writes; the UI never receives a query it can widen.

Tests prove isolation (`keeps each user's books independent`,
`prevents one user from posting against another user's account`). PostgreSQL row-level security is
not enabled; every service query must continue to enforce ownership explicitly.

---

## Indexes

Chosen for the actual access paths:

- `transactions(user_id, occurred_on)`, `(user_id, account_id)`, `(user_id, category_id)`,
  `(user_id, status)` — list/filter/report queries.
- `journal_lines(entry_id)`, `(ledger_account_id)` — balance aggregation.
- `journal_entries(user_id, occurred_on)` — period reports.
- `sessions(token_hash)` — login lookup.
- `notifications(user_id, read_at)` — unread counts.

---

## Deletion behaviour

| Entity | Behaviour |
| --- | --- |
| Transaction | Never deleted; void posts a reversal |
| Journal entry | Retained; reversal is a new entry |
| Account | Archived, not deleted; blocked while balance ≠ 0 |
| Receipt | Deleted with its file; transaction remains |
| Bill | Deletable only while unpaid |
| Debt | Deletable only without payments |
| User | Soft-deleted and anonymised; financial rows retained |

---

## Migrations

```bash
# after editing src/server/db/schema.ts
npm run db:generate      # writes drizzle/NNNN_*.sql
npm run db:migrate       # applies pending migrations, seeds reference data
```

Rules:

1. Never edit a migration that has been applied outside development.
2. Generate a new migration for every schema change.
3. Back up before migrating production (see `BACKUP_AND_RECOVERY.md`).
4. Migrations are applied by `scripts/migrate.ts` using Drizzle's migrator, which records applied
   files in `__drizzle_migrations`.

---

## Runtime and migrations

- `DATABASE_URL` or `POSTGRES_URL` selects PostgreSQL through `postgres-js`.
- Without either URL, `DATABASE_PATH` selects the local PGlite data directory.
- `scripts/migrate.ts` uses the matching Drizzle migrator for each driver and applies the same
  PostgreSQL migrations.
- Tests use isolated in-memory PGlite instances and the same migration files as the runtime.
- The PostgreSQL engine is verified through PGlite in CI. A separately managed PostgreSQL service
  and production deployment have not been verified.
