import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Ledgerly schema.
 *
 * Conventions
 * - IDs are application-generated UUIDv4 strings.
 * - Money is stored as INTEGER minor units (e.g. paisa/cents). Never floats.
 * - `occurred_on` / `due_date` are calendar dates in `YYYY-MM-DD` form, which
 *   avoids timezone drift for financial periods. "Today" is derived in the
 *   user's timezone by the application layer.
 * - Timestamps are Unix epoch milliseconds.
 * - Every user-owned row carries `user_id` so ownership can be enforced in
 *   every query and tested at the data layer.
 */

const ts = (name: string) => integer(name, { mode: "number" });

/* -------------------------------------------------------------------------- */
/* Identity                                                                    */
/* -------------------------------------------------------------------------- */

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: text("display_name").notNull(),
    emailVerifiedAt: ts("email_verified_at"),
    role: text("role").notNull().default("user"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [
    uniqueIndex("users_email_uq").on(t.email),
    index("users_created_idx").on(t.createdAt),
  ],
);

export const profiles = sqliteTable(
  "profiles",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    primaryCurrency: text("primary_currency").notNull().default("NPR"),
    timezone: text("timezone").notNull().default("Asia/Kathmandu"),
    locale: text("locale").notNull().default("en-US"),
    dateFormat: text("date_format").notNull().default("MMM d, yyyy"),
    onboardingCompletedAt: ts("onboarding_completed_at"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [index("profiles_currency_idx").on(t.primaryCurrency)],
);

export const userPreferences = sqliteTable("user_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  theme: text("theme").notNull().default("system"),
  weekStartsOn: integer("week_starts_on").notNull().default(0),
  notifyBills: integer("notify_bills", { mode: "boolean" }).notNull().default(true),
  notifyBudgets: integer("notify_budgets", { mode: "boolean" }).notNull().default(true),
  notifyGoals: integer("notify_goals", { mode: "boolean" }).notNull().default(true),
  notifySecurity: integer("notify_security", { mode: "boolean" }).notNull().default(true),
  dashboardWidgets: text("dashboard_widgets"), // JSON array of widget keys
  updatedAt: ts("updated_at").notNull(),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    userAgent: text("user_agent"),
    ipHash: text("ip_hash"),
    createdAt: ts("created_at").notNull(),
    lastSeenAt: ts("last_seen_at").notNull(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
  },
  (t) => [
    uniqueIndex("sessions_token_uq").on(t.tokenHash),
    index("sessions_user_idx").on(t.userId, t.expiresAt),
  ],
);

export const authTokens = sqliteTable(
  "auth_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // verify_email | reset_password
    tokenHash: text("token_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("auth_tokens_hash_uq").on(t.tokenHash),
    index("auth_tokens_user_idx").on(t.userId, t.type),
  ],
);

export const loginAttempts = sqliteTable(
  "login_attempts",
  {
    id: text("id").primaryKey(),
    emailLower: text("email_lower").notNull(),
    ipHash: text("ip_hash"),
    success: integer("success", { mode: "boolean" }).notNull(),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("login_attempts_lookup_idx").on(t.emailLower, t.createdAt)],
);

/* -------------------------------------------------------------------------- */
/* Reference data                                                              */
/* -------------------------------------------------------------------------- */

export const currencies = sqliteTable("currencies", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  symbol: text("symbol").notNull(),
  exponent: integer("exponent").notNull().default(2),
  locale: text("locale").notNull().default("en-US"),
});

export const exchangeRates = sqliteTable(
  "exchange_rates",
  {
    id: text("id").primaryKey(),
    base: text("base").notNull(),
    quote: text("quote").notNull(),
    rateMicro: integer("rate_micro").notNull(), // 1 base = rateMicro / 1e6 quote
    asOf: text("as_of").notNull(),
    source: text("source").notNull().default("manual"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("exchange_rates_pair_date_uq").on(t.base, t.quote, t.asOf),
    index("exchange_rates_lookup_idx").on(t.quote, t.asOf),
    check("exchange_rates_rate_positive", sql`${t.rateMicro} > 0`),
    check("exchange_rates_distinct_pair", sql`${t.base} <> ${t.quote}`),
  ],
);

export const accountTypes = sqliteTable("account_types", {
  code: text("code").primaryKey(),
  label: text("label").notNull(),
  classification: text("classification").notNull(), // asset | liability
  icon: text("icon").notNull().default("wallet"),
  sortOrder: integer("sort_order").notNull().default(0),
});

/* -------------------------------------------------------------------------- */
/* Accounts and categories                                                     */
/* -------------------------------------------------------------------------- */

export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    typeCode: text("type_code")
      .notNull()
      .references(() => accountTypes.code, { onDelete: "restrict" }),
    currency: text("currency")
      .notNull()
      .references(() => currencies.code, { onDelete: "restrict" }),
    institution: text("institution"),
    notes: text("notes"),
    color: text("color"),
    openingBalanceMinor: integer("opening_balance_minor").notNull().default(0),
    archivedAt: ts("archived_at"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [
    index("accounts_user_idx").on(t.userId, t.archivedAt),
    uniqueIndex("accounts_user_name_uq").on(t.userId, t.name),
  ],
);

export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // income | expense
    icon: text("icon").notNull().default("circle"),
    color: text("color").notNull().default("#399ED8"),
    parentId: text("parent_id"),
    ledgerAccountId: text("ledger_account_id"),
    archivedAt: ts("archived_at"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("categories_user_idx").on(t.userId, t.kind),
    uniqueIndex("categories_user_kind_name_uq").on(t.userId, t.kind, t.name),
  ],
);

export const ledgerAccounts = sqliteTable(
  "ledger_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // asset | liability | equity | income | expense
    normalBalance: text("normal_balance").notNull(), // debit | credit
    currency: text("currency").notNull(),
    accountId: text("account_id").references(() => accounts.id, {
      onDelete: "restrict",
    }),
    categoryId: text("category_id").references(() => categories.id, {
      onDelete: "restrict",
    }),
    isSystem: integer("is_system", { mode: "boolean" }).notNull().default(false),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("ledger_accounts_user_code_uq").on(t.userId, t.code),
    index("ledger_accounts_user_kind_idx").on(t.userId, t.kind),
    index("ledger_accounts_account_idx").on(t.accountId),
    index("ledger_accounts_category_idx").on(t.categoryId),
    check(
      "ledger_accounts_normal_balance_chk",
      sql`${t.normalBalance} in ('debit','credit')`,
    ),
    check(
      "ledger_accounts_kind_chk",
      sql`${t.kind} in ('asset','liability','equity','income','expense')`,
    ),
  ],
);

/* -------------------------------------------------------------------------- */
/* Double-entry journal                                                        */
/* -------------------------------------------------------------------------- */

export const journalEntries = sqliteTable(
  "journal_entries",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    entryNumber: integer("entry_number").notNull(),
    occurredOn: text("occurred_on").notNull(),
    description: text("description").notNull(),
    kind: text("kind").notNull(), // income|expense|transfer|refund|adjustment|opening|reversal
    status: text("status").notNull().default("posted"), // posted | reversed
    sourceType: text("source_type"),
    sourceId: text("source_id"),
    idempotencyKey: text("idempotency_key"),
    reversesEntryId: text("reverses_entry_id"),
    fxRateMicro: integer("fx_rate_micro"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("journal_entries_user_number_uq").on(t.userId, t.entryNumber),
    uniqueIndex("journal_entries_user_idem_uq").on(t.userId, t.idempotencyKey),
    index("journal_entries_user_date_idx").on(t.userId, t.occurredOn),
    check(
      "journal_entries_kind_chk",
      sql`${t.kind} in ('income','expense','transfer','refund','adjustment','opening','reversal')`,
    ),
    check("journal_entries_status_chk", sql`${t.status} in ('posted','reversed')`),
  ],
);

export const journalLines = sqliteTable(
  "journal_lines",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id")
      .notNull()
      .references(() => journalEntries.id, { onDelete: "cascade" }),
    ledgerAccountId: text("ledger_account_id")
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: "restrict" }),
    currency: text("currency").notNull(),
    debitMinor: integer("debit_minor").notNull().default(0),
    creditMinor: integer("credit_minor").notNull().default(0),
    memo: text("memo"),
  },
  (t) => [
    index("journal_lines_entry_idx").on(t.entryId),
    index("journal_lines_ledger_idx").on(t.ledgerAccountId),
    check(
      "journal_lines_one_side_chk",
      sql`(${t.debitMinor} > 0 and ${t.creditMinor} = 0) or (${t.creditMinor} > 0 and ${t.debitMinor} = 0)`,
    ),
    check("journal_lines_non_negative_chk", sql`${t.debitMinor} >= 0 and ${t.creditMinor} >= 0`),
  ],
);

/* -------------------------------------------------------------------------- */
/* Transactions (user-facing projection over the journal)                      */
/* -------------------------------------------------------------------------- */

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // income|expense|transfer|refund|adjustment|reversal
    occurredOn: text("occurred_on").notNull(),
    description: text("description").notNull(),
    merchant: text("merchant"),
    notes: text("notes"),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    baseAmountMinor: integer("base_amount_minor").notNull(),
    baseCurrency: text("base_currency").notNull(),
    fxRateMicro: integer("fx_rate_micro").notNull().default(1_000_000),
    accountId: text("account_id").references(() => accounts.id, {
      onDelete: "restrict",
    }),
    counterAccountId: text("counter_account_id").references(() => accounts.id, {
      onDelete: "restrict",
    }),
    categoryId: text("category_id").references(() => categories.id, {
      onDelete: "restrict",
    }),
    transferGroupId: text("transfer_group_id"),
    journalEntryId: text("journal_entry_id").references(() => journalEntries.id, {
      onDelete: "restrict",
    }),
    status: text("status").notNull().default("posted"), // posted | voided
    idempotencyKey: text("idempotency_key"),
    tags: text("tags"), // JSON array
    reversesTransactionId: text("reverses_transaction_id"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("transactions_user_idem_uq").on(t.userId, t.idempotencyKey),
    index("transactions_user_date_idx").on(t.userId, t.occurredOn),
    index("transactions_user_account_idx").on(t.userId, t.accountId),
    index("transactions_user_category_idx").on(t.userId, t.categoryId),
    index("transactions_user_status_idx").on(t.userId, t.status),
    check("transactions_amount_positive", sql`${t.amountMinor} > 0`),
    check(
      "transactions_type_chk",
      sql`${t.type} in ('income','expense','transfer','refund','adjustment','reversal')`,
    ),
    check("transactions_status_chk", sql`${t.status} in ('posted','voided')`),
  ],
);

export const transactionSplits = sqliteTable(
  "transaction_splits",
  {
    id: text("id").primaryKey(),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    amountMinor: integer("amount_minor").notNull(),
    note: text("note"),
  },
  (t) => [
    index("transaction_splits_txn_idx").on(t.transactionId),
    check("transaction_splits_amount_positive", sql`${t.amountMinor} > 0`),
  ],
);

export const transfers = sqliteTable(
  "transfers",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fromAccountId: text("from_account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    toAccountId: text("to_account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    amountMinor: integer("amount_minor").notNull(),
    fromCurrency: text("from_currency").notNull(),
    toAmountMinor: integer("to_amount_minor").notNull(),
    toCurrency: text("to_currency").notNull(),
    fxRateMicro: integer("fx_rate_micro").notNull().default(1_000_000),
    feeMinor: integer("fee_minor").notNull().default(0),
    occurredOn: text("occurred_on").notNull(),
    journalEntryId: text("journal_entry_id").references(() => journalEntries.id, {
      onDelete: "restrict",
    }),
    note: text("note"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("transfers_user_idx").on(t.userId, t.occurredOn),
    check("transfers_amount_positive", sql`${t.amountMinor} > 0`),
    check("transfers_fee_non_negative", sql`${t.feeMinor} >= 0`),
    check("transfers_distinct_accounts", sql`${t.fromAccountId} <> ${t.toAccountId}`),
  ],
);

/* -------------------------------------------------------------------------- */
/* Budgets, goals, bills, subscriptions, debts                                 */
/* -------------------------------------------------------------------------- */

export const budgets = sqliteTable(
  "budgets",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    period: text("period").notNull(), // weekly | monthly | yearly | custom
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    currency: text("currency").notNull(),
    rollover: integer("rollover", { mode: "boolean" }).notNull().default(false),
    totalLimitMinor: integer("total_limit_minor"),
    archivedAt: ts("archived_at"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [
    index("budgets_user_idx").on(t.userId, t.startDate),
    check(
      "budgets_period_chk",
      sql`${t.period} in ('weekly','monthly','yearly','custom')`,
    ),
    check("budgets_date_order_chk", sql`${t.endDate} >= ${t.startDate}`),
  ],
);

export const budgetAllocations = sqliteTable(
  "budget_allocations",
  {
    id: text("id").primaryKey(),
    budgetId: text("budget_id")
      .notNull()
      .references(() => budgets.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    allocatedMinor: integer("allocated_minor").notNull(),
    rolloverMinor: integer("rollover_minor").notNull().default(0),
  },
  (t) => [
    uniqueIndex("budget_allocations_budget_category_uq").on(t.budgetId, t.categoryId),
    check("budget_allocations_amount_non_negative", sql`${t.allocatedMinor} >= 0`),
  ],
);

export const savingsGoals = sqliteTable(
  "savings_goals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    note: text("note"),
    targetMinor: integer("target_minor").notNull(),
    currency: text("currency").notNull(),
    targetDate: text("target_date"),
    linkedAccountId: text("linked_account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("active"), // active | achieved | archived
    color: text("color").notNull().default("#399ED8"),
    achievedAt: ts("achieved_at"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [
    index("savings_goals_user_idx").on(t.userId, t.status),
    check("savings_goals_target_positive", sql`${t.targetMinor} > 0`),
    check(
      "savings_goals_status_chk",
      sql`${t.status} in ('active','achieved','archived')`,
    ),
  ],
);

export const goalContributions = sqliteTable(
  "goal_contributions",
  {
    id: text("id").primaryKey(),
    goalId: text("goal_id")
      .notNull()
      .references(() => savingsGoals.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    amountMinor: integer("amount_minor").notNull(),
    direction: text("direction").notNull().default("contribute"), // contribute | withdraw
    occurredOn: text("occurred_on").notNull(),
    accountId: text("account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    transactionId: text("transaction_id").references(() => transactions.id, {
      onDelete: "set null",
    }),
    note: text("note"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("goal_contributions_goal_idx").on(t.goalId, t.occurredOn),
    check("goal_contributions_amount_positive", sql`${t.amountMinor} > 0`),
    check(
      "goal_contributions_direction_chk",
      sql`${t.direction} in ('contribute','withdraw')`,
    ),
  ],
);

export const bills = sqliteTable(
  "bills",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    payee: text("payee"),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    dueDate: text("due_date").notNull(),
    recurrence: text("recurrence").notNull().default("none"),
    accountId: text("account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    categoryId: text("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("upcoming"), // upcoming | paid
    paidAt: ts("paid_at"),
    paidTransactionId: text("paid_transaction_id").references(() => transactions.id, {
      onDelete: "set null",
    }),
    reminderDaysBefore: integer("reminder_days_before").notNull().default(3),
    notes: text("notes"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [
    index("bills_user_due_idx").on(t.userId, t.dueDate),
    check("bills_amount_positive", sql`${t.amountMinor} > 0`),
    check(
      "bills_recurrence_chk",
      sql`${t.recurrence} in ('none','weekly','monthly','quarterly','yearly')`,
    ),
    check("bills_status_chk", sql`${t.status} in ('upcoming','paid')`),
  ],
);

export const subscriptions = sqliteTable(
  "subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    provider: text("provider"),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    interval: text("interval").notNull().default("monthly"), // weekly|monthly|quarterly|yearly
    nextPaymentDate: text("next_payment_date").notNull(),
    categoryId: text("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    accountId: text("account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("active"), // active | paused | cancelled
    startedOn: text("started_on"),
    cancelledOn: text("cancelled_on"),
    notes: text("notes"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [
    index("subscriptions_user_idx").on(t.userId, t.status),
    check("subscriptions_amount_positive", sql`${t.amountMinor} > 0`),
    check(
      "subscriptions_interval_chk",
      sql`${t.interval} in ('weekly','monthly','quarterly','yearly')`,
    ),
    check(
      "subscriptions_status_chk",
      sql`${t.status} in ('active','paused','cancelled')`,
    ),
  ],
);

export const debts = sqliteTable(
  "debts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    lender: text("lender"),
    kind: text("kind").notNull().default("loan"), // loan | credit_card | other
    principalMinor: integer("principal_minor").notNull(),
    outstandingMinor: integer("outstanding_minor").notNull(),
    interestRateBps: integer("interest_rate_bps").notNull().default(0),
    currency: text("currency").notNull(),
    startDate: text("start_date").notNull(),
    termMonths: integer("term_months"),
    minimumPaymentMinor: integer("minimum_payment_minor").notNull().default(0),
    paymentDay: integer("payment_day").notNull().default(1),
    linkedAccountId: text("linked_account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    createdAt: ts("created_at").notNull(),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [
    index("debts_user_idx").on(t.userId),
    check("debts_principal_positive", sql`${t.principalMinor} > 0`),
    check("debts_outstanding_non_negative", sql`${t.outstandingMinor} >= 0`),
    check(
      "debts_rate_range",
      sql`${t.interestRateBps} >= 0 and ${t.interestRateBps} <= 10000`,
    ),
    check("debts_kind_chk", sql`${t.kind} in ('loan','credit_card','other')`),
    check(
      "debts_payment_day_chk",
      sql`${t.paymentDay} >= 1 and ${t.paymentDay} <= 28`,
    ),
  ],
);

export const loanPayments = sqliteTable(
  "loan_payments",
  {
    id: text("id").primaryKey(),
    debtId: text("debt_id")
      .notNull()
      .references(() => debts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    paidOn: text("paid_on").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    principalMinor: integer("principal_minor").notNull(),
    interestMinor: integer("interest_minor").notNull(),
    transactionId: text("transaction_id").references(() => transactions.id, {
      onDelete: "set null",
    }),
    note: text("note"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("loan_payments_debt_idx").on(t.debtId, t.paidOn),
    check("loan_payments_amount_positive", sql`${t.amountMinor} > 0`),
    check(
      "loan_payments_split_chk",
      sql`${t.principalMinor} >= 0 and ${t.interestMinor} >= 0 and ${t.principalMinor} + ${t.interestMinor} = ${t.amountMinor}`,
    ),
  ],
);

/* -------------------------------------------------------------------------- */
/* Documents, notifications, jobs, audit                                       */
/* -------------------------------------------------------------------------- */

export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: text("transaction_id").references(() => transactions.id, {
      onDelete: "cascade",
    }),
    originalName: text("original_name").notNull(),
    storedName: text("stored_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("attachments_txn_idx").on(t.transactionId),
    index("attachments_user_idx").on(t.userId),
    uniqueIndex("attachments_stored_name_uq").on(t.storedName),
    check("attachments_size_positive", sql`${t.sizeBytes} > 0`),
  ],
);

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // bill_due | budget_warning | goal_milestone | security
    title: text("title").notNull(),
    body: text("body").notNull(),
    href: text("href"),
    dedupeKey: text("dedupe_key").notNull(),
    readAt: ts("read_at"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("notifications_user_dedupe_uq").on(t.userId, t.dedupeKey),
    index("notifications_user_read_idx").on(t.userId, t.readAt),
  ],
);

export const importJobs = sqliteTable(
  "import_jobs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    accountId: text("account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull(), // previewed | committed | failed
    totalRows: integer("total_rows").notNull().default(0),
    importedRows: integer("imported_rows").notNull().default(0),
    skippedRows: integer("skipped_rows").notNull().default(0),
    errorReport: text("error_report"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("import_jobs_user_idx").on(t.userId, t.createdAt),
    check(
      "import_jobs_status_chk",
      sql`${t.status} in ('previewed','committed','failed')`,
    ),
  ],
);

export const exportJobs = sqliteTable(
  "export_jobs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    format: text("format").notNull().default("csv"),
    scope: text("scope").notNull().default("transactions"),
    rowCount: integer("row_count").notNull().default(0),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("export_jobs_user_idx").on(t.userId, t.createdAt)],
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    metadata: text("metadata"),
    ipHash: text("ip_hash"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("audit_logs_user_idx").on(t.userId, t.createdAt),
    index("audit_logs_entity_idx").on(t.entityType, t.entityId),
  ],
);
