# Testing

## Automated

```bash
npm test              # Vitest, 44 tests across 3 suites
npm run test:e2e      # Playwright, 1 two-user browser journey
npm run typecheck     # strict TypeScript across the whole app
npm run lint          # ESLint, Next core-web-vitals + TypeScript
npm run build         # production compile
```

The suite runs against a **real migrated PostgreSQL database** (in-memory PGlite).
`tests/helpers.ts` applies `drizzle/` migrations, seeds currencies and account types, and creates
two independent users. No service is mocked, so constraints, transactions and SQL are exercised
for real.

### What is covered (`tests/ledger.test.ts`)

**Opening balances**
- recorded once, balances and trial balance agree
- credit-card opening balance is a positive liability

**Income and expenses**
- income increases cash, expense decreases it
- a split expense posts per-category lines and loses no paisa
- a split whose parts do not equal the total is rejected
- a refund reduces category spending rather than creating income

**Transfers**
- move money without creating income or expense
- cross-currency transfer balances both currencies through clearing accounts, including a fee
- transferring to the same account is rejected

**Idempotency**
- the same key twice yields one transaction, one entry, one balance change

**Corrections**
- void reverses the entry and restores the balance
- edit reverses and reposts while preserving history
- a reversed entry nets to zero in the trial balance

**Safety**
- an unbalanced entry is rejected and writes nothing
- a user cannot post against another user's account
- each user's books stay independent
- zero-amount transactions are rejected

**Integrity**
- a 14-transaction sequence leaves the trial balance and structural checks clean

### Test database

Every suite uses the real migrations and reference seed in an in-memory PGlite database. Services
are not mocked, so SQL, constraints, foreign keys and transactions are exercised for real.

### Money primitives (`tests/money.test.ts`)

- parsing formatted, negative and over-precise amounts; malformed input is rejected
- exact BigInt currency conversion, half-up rounding, negative rounding and overflow guards
- micro-rate parsing, display formatting and unsafe-integer addition guards

### Planning, reports and isolation (`tests/finance.test.ts`)

- foreign-currency opening balances post without a fabricated exchange rate
- net worth translates foreign balances only when reporting
- budgets derive spend from the ledger and refunds reduce it
- goals track contributions/withdrawals without touching bank balances, including over-withdrawal
- bills post a real expense, schedule the next occurrence, and reject foreign ids/income categories
- subscriptions calculate exact monthly/yearly equivalents and reject foreign categories
- debt payments split interest and principal exactly; unpayable projections are labelled
- dashboard income/expense/net/transfer totals reconcile with net worth and reversals
- a second user cannot read, void or list the first user's records
- CSV import is atomic, detects duplicates and exports formula-safe cells

### Browser end-to-end (`tests/e2e/journey.spec.ts`)

`npm run test:e2e` starts a production build on port 3100 with a dedicated `data/e2e.db`. It:

- registers two independent users through the real UI;
- creates an account with an opening balance and posts an expense through the server action;
- opens the transaction detail and asserts the journal is balanced;
- downloads the CSV export;
- signs out through the real POST route, signs back in and asserts persistence;
- attempts to open User A's transaction and accounts as User B and asserts no data leaks;
- checks 320px for horizontal overflow;
- runs axe-core with WCAG A/AA tags and fails on serious or critical violations.

Local runs use installed Chrome (`channel: "chrome"`). CI installs Playwright Chromium and sets
`CI=1`.

## Manual browser verification

Performed against `npm run dev` on this machine with a real browser:

1. Landing page renders, navigation and CTAs work.
2. Register a user → redirected to onboarding.
3. Create a cash account with an opening balance; balance appears on Accounts and Dashboard.
4. Record an expense → dashboard totals, category card, recent list and ledger entry update.
5. Record income; transfer between two accounts; confirm transfer is excluded from income/spending.
6. Create a budget; confirm spent/allocated and progress derive from the expense.
7. Create a savings goal and a contribution; progress updates, balances do not move.
8. Create a bill; pay it; confirm an expense is posted and the bill shows Paid.
9. Open transaction detail; confirm journal lines are balanced; attach a receipt; open it.
10. Export CSV; confirm the download and that cells are formula-safe.
11. Sign out, sign back in; confirm persistence.
12. Second user cannot see the first user's accounts or transactions.

Screenshots and console output from these runs are the evidence used in the delivery report.

### Re-verified after the 1.0.1 correctness pass

- Signed in with the seeded demo account through the browser.
- Created an expense from the dashboard; totals, budget spend and recent activity updated.
- Inspected the database: the transaction has a two-line balanced entry and no journal imbalance.
- Opened Accounts; balances reconcile with the ledger and net-worth figures.
- A 320px viewport was checked for horizontal overflow. The first pass exposed a 15px header
  overflow; the wordmark is now hidden below 380px and the check passes with no horizontal scroll.

## Not run

- **Full browser matrix:** the Playwright journey runs in Chromium only. Firefox, Safari, iOS Safari,
  Edge and Android Chrome were **not** tested.
- **React Testing Library component tests:** configured as a dependency but no component suite exists.
- **Cross-browser matrix:** verified in the bundled Chromium only. Firefox, Safari, iOS Safari, Edge
  and Android Chrome were **not** tested.
- **Load / performance:** no k6/Artillery run. No Lighthouse or INP/CLS measurement was taken, so no
  Core Web Vitals claim is made.
- **Accessibility audit:** axe-core runs inside the Playwright journey against the dashboard and
  reports no serious/critical violations. This is not a manual screen-reader session or a full-route
  audit; WCAG conformance is **not** claimed.
- **Backup restore drill:** documented, not executed.
- **Managed PostgreSQL:** not provisioned in this environment; the PostgreSQL schema and behavior
  are exercised with PGlite.

## Adding tests

```ts
import { createTestContext } from "./helpers";

it("does the thing", async () => {
  const ctx = await createTestContext();
  try {
    // ... create accounts/transactions through services
  } finally {
    await ctx.close();
  }
});
```

Prefer asserting invariants (balanced trial balance, unchanged totals, single row) over
implementation details. A financial regression deserves a test before a fix.
