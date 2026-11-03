# Architecture

## Shape

A modular monolith on Next.js App Router. Server Components fetch data; typed Server Actions
mutate it; the financial engine sits between the UI and the database and refuses to write
imbalanced entries.

```
UI (server components, client islands)
        │  typed server actions / route handlers
        ▼
Application services  ──  ledger, transactions, accounts, budgets, goals,
        │                 bills, subscriptions, debts, reports, notifications,
        │                 csv, attachments
        ▼
Data access (Drizzle ORM, scoped by user_id)
        ▼
PostgreSQL (PGlite locally; postgres-js when DATABASE_URL is configured)
```

Deliberate rules:

- The UI never constructs SQL, and never computes a balance. It renders what services return.
- No client component is a source of truth for money or permissions.
- Domain validation lives in services, not forms; forms only improve the message.
- Every service function takes `db` explicitly, which keeps tests isolated and honest.

## Layers and files

| Layer | Location |
| --- | --- |
| UI primitives | `src/components/ui.tsx`, `modal.tsx`, `form.tsx`, `charts.tsx` |
| Pages | `src/app/(app)/…`, `src/app/(auth)/…`, `src/app/page.tsx` |
| Actions | `src/server/actions/{auth,finance,planning,settings}.ts` |
| Services | `src/server/services/*.ts` |
| Ledger core | `src/server/services/ledger.ts` |
| Schema/migrations | `src/server/db/`, `drizzle/` |
| Primitives | `src/lib/{money,dates,cn}.ts` |

## Request lifecycle

1. `getCurrentUser()` (React `cache`) resolves the session cookie, joins the user and profile, and
   returns a typed context including timezone and base currency.
2. Pages/layouts call `requireUser()`, which redirects unauthenticated visitors to `/login`.
3. Server Components call services with the resolved `userId`.
4. Mutations go through an action that validates input (Zod + domain rules), calls the service, and
   revalidates affected paths.

Server actions are POST-only and same-origin by framework design; the session cookie is
`httpOnly`, `sameSite=lax`, and `secure` in production.

## Financial engine

`postEntry` is the only way to write journal data:

1. Validate date, description and line count.
2. Return early if the idempotency key already exists.
3. Load every referenced ledger account and verify ownership and currency.
4. Accumulate debits and credits per currency; reject any mismatch.
5. Inside a transaction, allocate the next entry number, insert the entry and lines.

`reverseEntry` mirrors the lines and marks the original reversed. Both sides stay in balances.

`getLedgerBalances` computes signed balances from journal lines; `getTrialBalance` proves debits =
credits per currency; `findLedgerProblems` adds structural checks used by tests and diagnostics.

## Multi-currency strategy

Categories, budgets and reports are in the base currency. Cash accounts can be in another currency.
Cross-currency entries add clearing lines per currency so the per-currency invariant holds. Rates
are looked up by date, user overrides first, then direct, inverse, or one USD hop; a missing rate is
an error, never an assumption.

## Rendering and performance

- Dashboard, reports and lists are server-rendered; no transaction dataset is shipped to the client.
- Charts and forms are small client islands; Recharts renders only the 12 aggregated monthly points.
- Lists are paginated in SQL (`LIMIT/OFFSET`) with a bounded page size.
- Aggregations run in PostgreSQL, not JavaScript, except small in-memory summaries.
- Static assets are cached by the service worker; financial responses are never cached.

## Design system

Tailwind v4 tokens in `globals.css`: sky `#399ED8`, dark blue `#30568A`, black `#171717`, canvas
`#F5F6F7`, border `#E7E9EC`, muted `#777777`, faint `#999999`. Manrope is loaded through
`next/font` and exposed as `--font-sans`. Cards use `rounded-card`, a single border and a soft
shadow; primary buttons are black, secondary are white.

Accessibility choices: semantic landmarks, a skip link, labelled form controls, `aria-current` on
navigation, native `<dialog>` for focus trapping, visible focus rings, progress bars with
`aria-valuenow`, chart alternatives in text, reduced-motion support, and no colour-only status
(semantic labels accompany colour).

## Error handling

- Domain errors carry safe messages and are surfaced to the user.
- Unexpected errors are logged server-side and replaced with a generic message.
- `error.tsx` shows a digest, never internals.
- `not-found.tsx` avoids confirming whether a record exists for another user.

## Testing architecture

`tests/helpers.ts` builds an in-memory PGlite database, runs the real migrations, seeds reference
data, and creates two users. Services receive that `db`, so tests exercise actual PostgreSQL SQL,
constraints and transaction behaviour rather than mocks.
