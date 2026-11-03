# Database

Local development uses **SQLite** via `better-sqlite3` and Drizzle ORM. The schema is defined in
`src/server/db/schema.ts`; migrations are generated into `drizzle/` and applied with
`npm run db:migrate`. A PostgreSQL migration path is documented at the end.

> The production prompt asked for PostgreSQL/Supabase. This machine has neither `psql` nor Docker, so
> a PostgreSQL database could not be created or verified. Rather than claim one, the app uses SQLite
> locally with a portable Drizzle schema. No production database exists.

---

## Conventions

- IDs: application-generated UUIDv4 text.
- Money: `INTEGER` minor units.
- Dates: `TEXT` `YYYY-MM-DD` (calendar dates).
- Timestamps: `INTEGER` epoch milliseconds.
- Every user-owned table carries `user_id`, and every query in the service layer filters on it.
- Foreign keys are enforced (`PRAGMA foreign_keys = ON`), with deliberate `ON DELETE` behaviour.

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
`prevents one user from posting against another user's account`). SQLite has no row-level security;
PostgreSQL/Supabase would use RLS policies keyed on `auth.uid()` as an additional layer.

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

## PostgreSQL migration path (not executed)

1. Change `drizzle.config.ts` `dialect` to `postgresql` and point `dbCredentials` at `DATABASE_URL`.
2. Port `schema.ts` from `sqlite-core` to `pg-core`; `integer` money columns to `bigint`, text
   timestamps to `timestamptz`.
3. Add RLS policies for every user-owned table:
   `create policy owner_all on transactions using (user_id = auth.uid()) with check (user_id = auth.uid());`
4. Replace `better-sqlite3` with `postgres-js` in `src/server/db/client.ts`; Drizzle's API is
   otherwise the same, but `db.get()`/`db.all()` raw helpers become `db.execute()` +
   `.rows`, and transactions become `async`.
5. Wrap multi-step operations in `db.transaction(async (tx) => …)` and make the service functions
   async. The `postEntry` invariant checks remain unchanged.
6. Re-run the ledger test suite against the Postgres database before trusting it.

This port has **not** been performed or verified.
