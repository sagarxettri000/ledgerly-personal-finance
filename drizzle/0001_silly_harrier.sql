ALTER TABLE "accounts" ALTER COLUMN "opening_balance_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "bills" ALTER COLUMN "amount_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "budget_allocations" ALTER COLUMN "allocated_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "budget_allocations" ALTER COLUMN "rollover_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "budgets" ALTER COLUMN "total_limit_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "debts" ALTER COLUMN "principal_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "debts" ALTER COLUMN "outstanding_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "debts" ALTER COLUMN "minimum_payment_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "exchange_rates" ALTER COLUMN "rate_micro" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "goal_contributions" ALTER COLUMN "amount_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "journal_entries" ALTER COLUMN "fx_rate_micro" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "journal_lines" ALTER COLUMN "debit_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "journal_lines" ALTER COLUMN "credit_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "loan_payments" ALTER COLUMN "amount_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "loan_payments" ALTER COLUMN "principal_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "loan_payments" ALTER COLUMN "interest_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "savings_goals" ALTER COLUMN "target_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "subscriptions" ALTER COLUMN "amount_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "transaction_splits" ALTER COLUMN "amount_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "amount_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "base_amount_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "fx_rate_micro" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "fx_rate_micro" SET DEFAULT 1000000;--> statement-breakpoint
ALTER TABLE "transfers" ALTER COLUMN "amount_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "transfers" ALTER COLUMN "to_amount_minor" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "transfers" ALTER COLUMN "fx_rate_micro" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "transfers" ALTER COLUMN "fx_rate_micro" SET DEFAULT 1000000;--> statement-breakpoint
ALTER TABLE "transfers" ALTER COLUMN "fee_minor" SET DATA TYPE bigint;