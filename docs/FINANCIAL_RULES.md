# Financial rules

This document defines how money behaves in Ledgerly. Every rule below is implemented in
`src/server/services/` and, where marked, asserted by the test suite.

---

## 1. Representation

- Amounts are **integer minor units** (paisa/cents), never floating point.
- Each currency has an exponent (all supported currencies use 2) and a display locale.
- Parsing is string-based: `1,234.50` → `123450`. More decimals than the currency allows is an
  error rather than silent rounding.
- Arithmetic guards against unsafe integers and overflow (`src/lib/money.ts`).
- Exchange rates are stored as integers in millionths (`rateMicro`), so `1 USD = 139.50 NPR`
  is stored as `139_500_000`.

**Rounding.** Currency conversion is performed entirely with `BigInt` integer arithmetic and rounds
half-up, away from zero. No floating-point value ever participates in an authoritative amount, rate
or balance. Amortisation interest and subscription equivalents use the same integer half-up rule.

---

## 2. Double-entry model

Every financial event is a `journal_entry` with two or more `journal_lines`. Each line is either a
debit or a credit, never both and never zero.

**Invariant (P0):** for every entry, total debits = total credits **for each currency separately**.

The check runs before any row is written, and the write is atomic. A failed validation leaves no
partial rows (`postEntry` in `src/server/services/ledger.ts`).

Ledger account kinds and their normal balances:

| Kind | Normal balance | Examples |
| --- | --- | --- |
| asset | debit | cash, bank, wallet, clearing |
| liability | credit | credit card, loan |
| equity | credit | opening balances, adjustments |
| income | credit | salary, freelance |
| expense | debit | food, transport, fees |

`balanceMinor` is signed in the account's normal direction, so a credit card showing `25,000`
means 25,000 owed.

### Reversals

- A reversal posts the mirror image of the original entry and marks the original `reversed`.
- **Both** the original and the reversal remain in the ledger and both are counted in balances, so
  they net to zero. Excluding either side would double-count the correction (this was a real bug
  caught by tests).
- Editing a transaction performs a reversal plus a replacement entry. History is never rewritten.

---

## 3. Posting rules by transaction type

| Type | Debit | Credit | Notes |
| --- | --- | --- | --- |
| Income | Asset account | Income category | Increases net worth |
| Expense | Expense category | Asset account | Reduces net worth |
| Refund | Asset account | Expense category | Reduces expense; never income |
| Transfer | Destination account | Source account | Never income or expense |
| Adjustment | Asset (increase) / Equity | Equity / Asset (decrease) | Corrections only |
| Opening balance | Asset account | Opening-balance equity | Posted once, keyed `opening:<accountId>` |
| Bill payment | Expense category | Asset account | Created through the transaction service |
| Transfer fee | Fees & Charges | Source account | Separate expense line |

Splits post one debit line per category; the sum of split amounts must equal the transaction total,
and the final split absorbs any rounding so the total is exact.

---

## 4. Accounts and opening balances

- Each user account has exactly one ledger account (`ACC-<accountId>`), in the account's currency.
- Classification comes from `account_types` (`asset` or `liability`).
- Opening balances are **not** added separately to computed balances; they are posted as journal
  entries against opening equity. Base-currency accounts use `SYS-OPENING`; a foreign-currency
  account uses `SYS-OPENING-<CUR>` in its own currency. That keeps each entry balanced per currency
  without inventing an exchange rate. Translation happens only when net worth is reported.
- An account with a non-zero balance cannot be archived, so money cannot silently disappear.
- Account currency is immutable once transactions exist (the update path does not expose it).

---

## 5. Multi-currency

Categories, budgets, reports and savings goals are denominated in the user's **base currency**.
Cash accounts may be in any supported currency.

Because every journal entry must balance *per currency*, transactions that cross currencies post
clearing lines:

```
Expense: USD 40 from a USD account, base currency NPR, rate 139.50
  Debit   Food & Dining (NPR)        5,580.00
  Credit  USD account (USD)             40.00
  Debit   USD clearing (USD)            40.00
  Credit  NPR clearing (NPR)         5,580.00
USD: 40 debit = 40 credit ✓        NPR: 5,580 debit = 5,580 credit ✓
```

- Clearing accounts (`SYS-CLEARING-<CUR>`) are internal, excluded from net worth.
- The rate used is stored on the journal entry and the transaction (`fxRateMicro`), preserving
  historical reproducibility.
- If no rate exists, conversion **fails loudly** with an actionable message. Ledgerly never assumes
  1:1.
- Changing the base currency is blocked once any journal entry exists.

---

## 6. Periods and timezones

- Financial dates are calendar dates (`YYYY-MM-DD`), with no time component.
- "Today" is resolved in the user's IANA timezone (default `Asia/Kathmandu`).
- Budget periods are calendar weeks (Sunday start by default), months and years.
- Monthly reports group by the first seven characters of the date.

---

## 7. Budgets

- A budget has a period, a date range and per-category limits.
- Spend = `sum(debit − credit)` on the category's ledger account for entries in range. Refunds
  therefore reduce spend automatically; transfers never appear.
- Rollover adds the previous period's unspent amount per category when enabled.
- Status: `< 80%` on track, `≥ 80%` warning, `≥ 100%` over.
- Budgets are display-only aggregates; they never post entries.

---

## 8. Savings goals

- Progress = contributions − withdrawals, computed from `goal_contributions`.
- A goal is a **plan**, not a bank balance. Contributing does not move money and does not alter
  account balances. A linked account can be shown for context, labelled separately.
- A goal is marked `achieved` when progress reaches the target.

---

## 9. Bills

- A bill is unpaid until a payment is recorded; the payment posts a real expense.
- Effective status is derived: `paid`, `overdue` (due date before today) or `upcoming`.
- Paying a recurring bill closes that occurrence (status `paid`, linked to the transaction) and
  creates the next occurrence with the advanced due date. This keeps payment history without a
  second table.
- Payment requires an account in the bill's currency; Ledgerly refuses to guess a conversion.
- A paid bill is never deleted.

---

## 10. Subscriptions

Monthly equivalent: weekly × 52 ÷ 12; monthly × 1; quarterly ÷ 3; yearly ÷ 12.
Yearly equivalent: weekly × 52; monthly × 12; quarterly × 4; yearly × 1.
All values are integer minor units, divided with integer half-up rounding. Totals include only active subscriptions in the
same currency, and the UI labels that.

---

## 11. Debts and loans

- Outstanding balance is a stored actual, not a projection.
- Projections use standard fixed-rate amortisation: monthly rate = APR ÷ 12, interest is
  `round(balance × APR ÷ 12)` in integer minor units, principal = payment − interest. Recorded
  payments use the same exact formula, so the actual outstanding balance does not drift.
- If the payment does not exceed monthly interest, the projection reports "payment too low" instead
  of pretending the debt amortises.
- Recording a payment splits it into interest and principal, reduces the outstanding balance, and
  never invents a bank transaction.
- Projected payoff dates are labelled estimates.

---

## 12. Net worth

`net worth = Σ asset balances − Σ liability balances`, converted to base currency at the latest
known rate. Accounts with no available rate are excluded and named in the UI rather than guessed.
System accounts (clearing, equity, income, expense) are excluded.

---

## 13. Transaction integrity guarantees

| Guarantee | Test |
| --- | --- |
| Every posted entry balances per currency | `rejects an unbalanced journal entry and writes nothing` |
| Opening balances counted exactly once | `records an opening balance through the ledger exactly once` |
| Transfers are not income or expense | `moves money without creating income or expense` |
| Cross-currency entries balance via clearing | `balances a cross-currency transfer with clearing accounts` |
| Duplicate submissions do not duplicate money | `does not duplicate a transaction submitted twice with the same key` |
| Reversals net to zero | `voids a transaction by reversing its entry` |
| Edits preserve history | `edits by reversing and reposting, preserving history` |
| Refunds reduce expense | `reduces spending when a refund is recorded` |
| Split totals are exact | `splits an expense across categories without losing a paisa` |
| Users cannot post to another user's account | `prevents one user from posting against another user's account` |
| A failed write leaves nothing behind | `rejects an unbalanced journal entry and writes nothing` |

---

## 14. Idempotency

- Every create path accepts an `idempotencyKey`, unique per user.
- A repeat with the same key returns the original transaction instead of posting again.
- Bill payments use `bill-payment:<billId>`; opening balances use `opening:<accountId>`.
- The browser generates a fresh key per form mount.

---

## 15. Deletion policy

- Financial records are voided/reversed, never deleted. `transactions` has no delete path.
- Receipts can be deleted (they are attachments, not ledger data).
- Unpaid bills and debts without payments can be deleted; paid ones cannot.
- Accounts with balances cannot be archived; archived accounts retain full history.
- Account deletion removes personal identifiers and deactivates the login. Ledger rows remain,
  anonymised, so audit integrity survives. This is a deliberate, documented trade-off, not a claim
  of regulatory compliance.
