# Testing

## Automated

```bash
npm test          # Vitest, 18 ledger tests
npm run typecheck # strict TypeScript across the whole app
npm run build     # production compile
```

The suite runs against a **real migrated database** (in-memory SQLite). `tests/helpers.ts` applies
`drizzle/` migrations, seeds currencies and account types, and creates two independent users. No
service is mocked, so constraints, transactions and SQL are exercised for real.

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

### Money primitives

Parsing, formatting, conversion rounding and overflow guards live in `src/lib/money.ts`. They are
exercised indirectly throughout the ledger suite; dedicated unit cases are listed as a follow-up.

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

## Not run

- **Playwright / Cypress:** no browser automation suite is installed. Manual journeys above are the
  evidence; this is a gap, not a pass.
- **React Testing Library component tests:** configured as a dependency but no component suite exists.
- **Cross-browser matrix:** verified in the bundled Chromium only. Firefox, Safari, iOS Safari, Edge
  and Android Chrome were **not** tested.
- **Load / performance:** no k6/Artillery run. No Lighthouse or INP/CLS measurement was taken, so no
  Core Web Vitals claim is made.
- **Accessibility audit:** semantic and keyboard considerations were implemented, but no axe/Pa11y
  scan or screen-reader session was run. WCAG conformance is **not** claimed.
- **Backup restore drill:** documented, not executed.
- **PostgreSQL:** not available on this machine, so the port has not been tested.

## Adding tests

```ts
import { createTestContext } from "./helpers";

it("does the thing", () => {
  const ctx = createTestContext();       // isolated DB + two users
  // ... create accounts/transactions through services
  ctx.close();
});
```

Prefer asserting invariants (balanced trial balance, unchanged totals, single row) over
implementation details. A financial regression deserves a test before a fix.
