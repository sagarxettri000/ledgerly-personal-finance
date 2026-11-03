CREATE TABLE `account_types` (
	`code` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`classification` text NOT NULL,
	`icon` text DEFAULT 'wallet' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`type_code` text NOT NULL,
	`currency` text NOT NULL,
	`institution` text,
	`notes` text,
	`color` text,
	`opening_balance_minor` integer DEFAULT 0 NOT NULL,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`type_code`) REFERENCES `account_types`(`code`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`currency`) REFERENCES `currencies`(`code`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `accounts_user_idx` ON `accounts` (`user_id`,`archived_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_user_name_uq` ON `accounts` (`user_id`,`name`);--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`transaction_id` text,
	`original_name` text NOT NULL,
	`stored_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "attachments_size_positive" CHECK("attachments"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE INDEX `attachments_txn_idx` ON `attachments` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `attachments_user_idx` ON `attachments` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `attachments_stored_name_uq` ON `attachments` (`stored_name`);--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text,
	`metadata` text,
	`ip_hash` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `audit_logs_user_idx` ON `audit_logs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_entity_idx` ON `audit_logs` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `auth_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_tokens_hash_uq` ON `auth_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `auth_tokens_user_idx` ON `auth_tokens` (`user_id`,`type`);--> statement-breakpoint
CREATE TABLE `bills` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`payee` text,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`due_date` text NOT NULL,
	`recurrence` text DEFAULT 'none' NOT NULL,
	`account_id` text,
	`category_id` text,
	`status` text DEFAULT 'upcoming' NOT NULL,
	`paid_at` integer,
	`paid_transaction_id` text,
	`reminder_days_before` integer DEFAULT 3 NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`paid_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "bills_amount_positive" CHECK("bills"."amount_minor" > 0),
	CONSTRAINT "bills_recurrence_chk" CHECK("bills"."recurrence" in ('none','weekly','monthly','quarterly','yearly')),
	CONSTRAINT "bills_status_chk" CHECK("bills"."status" in ('upcoming','paid'))
);
--> statement-breakpoint
CREATE INDEX `bills_user_due_idx` ON `bills` (`user_id`,`due_date`);--> statement-breakpoint
CREATE TABLE `budget_allocations` (
	`id` text PRIMARY KEY NOT NULL,
	`budget_id` text NOT NULL,
	`category_id` text NOT NULL,
	`allocated_minor` integer NOT NULL,
	`rollover_minor` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`budget_id`) REFERENCES `budgets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "budget_allocations_amount_non_negative" CHECK("budget_allocations"."allocated_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_allocations_budget_category_uq` ON `budget_allocations` (`budget_id`,`category_id`);--> statement-breakpoint
CREATE TABLE `budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`period` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`currency` text NOT NULL,
	`rollover` integer DEFAULT false NOT NULL,
	`total_limit_minor` integer,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "budgets_period_chk" CHECK("budgets"."period" in ('weekly','monthly','yearly','custom')),
	CONSTRAINT "budgets_date_order_chk" CHECK("budgets"."end_date" >= "budgets"."start_date")
);
--> statement-breakpoint
CREATE INDEX `budgets_user_idx` ON `budgets` (`user_id`,`start_date`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`icon` text DEFAULT 'circle' NOT NULL,
	`color` text DEFAULT '#399ED8' NOT NULL,
	`parent_id` text,
	`ledger_account_id` text,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `categories_user_idx` ON `categories` (`user_id`,`kind`);--> statement-breakpoint
CREATE UNIQUE INDEX `categories_user_kind_name_uq` ON `categories` (`user_id`,`kind`,`name`);--> statement-breakpoint
CREATE TABLE `currencies` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`symbol` text NOT NULL,
	`exponent` integer DEFAULT 2 NOT NULL,
	`locale` text DEFAULT 'en-US' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `debts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`lender` text,
	`kind` text DEFAULT 'loan' NOT NULL,
	`principal_minor` integer NOT NULL,
	`outstanding_minor` integer NOT NULL,
	`interest_rate_bps` integer DEFAULT 0 NOT NULL,
	`currency` text NOT NULL,
	`start_date` text NOT NULL,
	`term_months` integer,
	`minimum_payment_minor` integer DEFAULT 0 NOT NULL,
	`payment_day` integer DEFAULT 1 NOT NULL,
	`linked_account_id` text,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "debts_principal_positive" CHECK("debts"."principal_minor" > 0),
	CONSTRAINT "debts_outstanding_non_negative" CHECK("debts"."outstanding_minor" >= 0),
	CONSTRAINT "debts_rate_range" CHECK("debts"."interest_rate_bps" >= 0 and "debts"."interest_rate_bps" <= 10000),
	CONSTRAINT "debts_kind_chk" CHECK("debts"."kind" in ('loan','credit_card','other')),
	CONSTRAINT "debts_payment_day_chk" CHECK("debts"."payment_day" >= 1 and "debts"."payment_day" <= 28)
);
--> statement-breakpoint
CREATE INDEX `debts_user_idx` ON `debts` (`user_id`);--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`base` text NOT NULL,
	`quote` text NOT NULL,
	`rate_micro` integer NOT NULL,
	`as_of` text NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "exchange_rates_rate_positive" CHECK("exchange_rates"."rate_micro" > 0),
	CONSTRAINT "exchange_rates_distinct_pair" CHECK("exchange_rates"."base" <> "exchange_rates"."quote")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exchange_rates_pair_date_uq` ON `exchange_rates` (`base`,`quote`,`as_of`);--> statement-breakpoint
CREATE INDEX `exchange_rates_lookup_idx` ON `exchange_rates` (`quote`,`as_of`);--> statement-breakpoint
CREATE TABLE `export_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`format` text DEFAULT 'csv' NOT NULL,
	`scope` text DEFAULT 'transactions' NOT NULL,
	`row_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `export_jobs_user_idx` ON `export_jobs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `goal_contributions` (
	`id` text PRIMARY KEY NOT NULL,
	`goal_id` text NOT NULL,
	`user_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`direction` text DEFAULT 'contribute' NOT NULL,
	`occurred_on` text NOT NULL,
	`account_id` text,
	`transaction_id` text,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`goal_id`) REFERENCES `savings_goals`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "goal_contributions_amount_positive" CHECK("goal_contributions"."amount_minor" > 0),
	CONSTRAINT "goal_contributions_direction_chk" CHECK("goal_contributions"."direction" in ('contribute','withdraw'))
);
--> statement-breakpoint
CREATE INDEX `goal_contributions_goal_idx` ON `goal_contributions` (`goal_id`,`occurred_on`);--> statement-breakpoint
CREATE TABLE `import_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`filename` text NOT NULL,
	`account_id` text,
	`status` text NOT NULL,
	`total_rows` integer DEFAULT 0 NOT NULL,
	`imported_rows` integer DEFAULT 0 NOT NULL,
	`skipped_rows` integer DEFAULT 0 NOT NULL,
	`error_report` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "import_jobs_status_chk" CHECK("import_jobs"."status" in ('previewed','committed','failed'))
);
--> statement-breakpoint
CREATE INDEX `import_jobs_user_idx` ON `import_jobs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `journal_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`entry_number` integer NOT NULL,
	`occurred_on` text NOT NULL,
	`description` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'posted' NOT NULL,
	`source_type` text,
	`source_id` text,
	`idempotency_key` text,
	`reverses_entry_id` text,
	`fx_rate_micro` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "journal_entries_kind_chk" CHECK("journal_entries"."kind" in ('income','expense','transfer','refund','adjustment','opening','reversal')),
	CONSTRAINT "journal_entries_status_chk" CHECK("journal_entries"."status" in ('posted','reversed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_user_number_uq` ON `journal_entries` (`user_id`,`entry_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_user_idem_uq` ON `journal_entries` (`user_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `journal_entries_user_date_idx` ON `journal_entries` (`user_id`,`occurred_on`);--> statement-breakpoint
CREATE TABLE `journal_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`entry_id` text NOT NULL,
	`ledger_account_id` text NOT NULL,
	`currency` text NOT NULL,
	`debit_minor` integer DEFAULT 0 NOT NULL,
	`credit_minor` integer DEFAULT 0 NOT NULL,
	`memo` text,
	FOREIGN KEY (`entry_id`) REFERENCES `journal_entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ledger_account_id`) REFERENCES `ledger_accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "journal_lines_one_side_chk" CHECK(("journal_lines"."debit_minor" > 0 and "journal_lines"."credit_minor" = 0) or ("journal_lines"."credit_minor" > 0 and "journal_lines"."debit_minor" = 0)),
	CONSTRAINT "journal_lines_non_negative_chk" CHECK("journal_lines"."debit_minor" >= 0 and "journal_lines"."credit_minor" >= 0)
);
--> statement-breakpoint
CREATE INDEX `journal_lines_entry_idx` ON `journal_lines` (`entry_id`);--> statement-breakpoint
CREATE INDEX `journal_lines_ledger_idx` ON `journal_lines` (`ledger_account_id`);--> statement-breakpoint
CREATE TABLE `ledger_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`normal_balance` text NOT NULL,
	`currency` text NOT NULL,
	`account_id` text,
	`category_id` text,
	`is_system` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ledger_accounts_normal_balance_chk" CHECK("ledger_accounts"."normal_balance" in ('debit','credit')),
	CONSTRAINT "ledger_accounts_kind_chk" CHECK("ledger_accounts"."kind" in ('asset','liability','equity','income','expense'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_accounts_user_code_uq` ON `ledger_accounts` (`user_id`,`code`);--> statement-breakpoint
CREATE INDEX `ledger_accounts_user_kind_idx` ON `ledger_accounts` (`user_id`,`kind`);--> statement-breakpoint
CREATE INDEX `ledger_accounts_account_idx` ON `ledger_accounts` (`account_id`);--> statement-breakpoint
CREATE INDEX `ledger_accounts_category_idx` ON `ledger_accounts` (`category_id`);--> statement-breakpoint
CREATE TABLE `loan_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`debt_id` text NOT NULL,
	`user_id` text NOT NULL,
	`paid_on` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`principal_minor` integer NOT NULL,
	`interest_minor` integer NOT NULL,
	`transaction_id` text,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "loan_payments_amount_positive" CHECK("loan_payments"."amount_minor" > 0),
	CONSTRAINT "loan_payments_split_chk" CHECK("loan_payments"."principal_minor" >= 0 and "loan_payments"."interest_minor" >= 0 and "loan_payments"."principal_minor" + "loan_payments"."interest_minor" = "loan_payments"."amount_minor")
);
--> statement-breakpoint
CREATE INDEX `loan_payments_debt_idx` ON `loan_payments` (`debt_id`,`paid_on`);--> statement-breakpoint
CREATE TABLE `login_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`email_lower` text NOT NULL,
	`ip_hash` text,
	`success` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `login_attempts_lookup_idx` ON `login_attempts` (`email_lower`,`created_at`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`href` text,
	`dedupe_key` text NOT NULL,
	`read_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_user_dedupe_uq` ON `notifications` (`user_id`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX `notifications_user_read_idx` ON `notifications` (`user_id`,`read_at`);--> statement-breakpoint
CREATE TABLE `profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`full_name` text NOT NULL,
	`primary_currency` text DEFAULT 'NPR' NOT NULL,
	`timezone` text DEFAULT 'Asia/Kathmandu' NOT NULL,
	`locale` text DEFAULT 'en-US' NOT NULL,
	`date_format` text DEFAULT 'MMM d, yyyy' NOT NULL,
	`onboarding_completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `profiles_currency_idx` ON `profiles` (`primary_currency`);--> statement-breakpoint
CREATE TABLE `savings_goals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`note` text,
	`target_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`target_date` text,
	`linked_account_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`color` text DEFAULT '#399ED8' NOT NULL,
	`achieved_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "savings_goals_target_positive" CHECK("savings_goals"."target_minor" > 0),
	CONSTRAINT "savings_goals_status_chk" CHECK("savings_goals"."status" in ('active','achieved','archived'))
);
--> statement-breakpoint
CREATE INDEX `savings_goals_user_idx` ON `savings_goals` (`user_id`,`status`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`user_agent` text,
	`ip_hash` text,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_uq` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`,`expires_at`);--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`provider` text,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`interval` text DEFAULT 'monthly' NOT NULL,
	`next_payment_date` text NOT NULL,
	`category_id` text,
	`account_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`started_on` text,
	`cancelled_on` text,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "subscriptions_amount_positive" CHECK("subscriptions"."amount_minor" > 0),
	CONSTRAINT "subscriptions_interval_chk" CHECK("subscriptions"."interval" in ('weekly','monthly','quarterly','yearly')),
	CONSTRAINT "subscriptions_status_chk" CHECK("subscriptions"."status" in ('active','paused','cancelled'))
);
--> statement-breakpoint
CREATE INDEX `subscriptions_user_idx` ON `subscriptions` (`user_id`,`status`);--> statement-breakpoint
CREATE TABLE `transaction_splits` (
	`id` text PRIMARY KEY NOT NULL,
	`transaction_id` text NOT NULL,
	`category_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`note` text,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "transaction_splits_amount_positive" CHECK("transaction_splits"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE INDEX `transaction_splits_txn_idx` ON `transaction_splits` (`transaction_id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`occurred_on` text NOT NULL,
	`description` text NOT NULL,
	`merchant` text,
	`notes` text,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`base_amount_minor` integer NOT NULL,
	`base_currency` text NOT NULL,
	`fx_rate_micro` integer DEFAULT 1000000 NOT NULL,
	`account_id` text,
	`counter_account_id` text,
	`category_id` text,
	`transfer_group_id` text,
	`journal_entry_id` text,
	`status` text DEFAULT 'posted' NOT NULL,
	`idempotency_key` text,
	`tags` text,
	`reverses_transaction_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`counter_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`journal_entry_id`) REFERENCES `journal_entries`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "transactions_amount_positive" CHECK("transactions"."amount_minor" > 0),
	CONSTRAINT "transactions_type_chk" CHECK("transactions"."type" in ('income','expense','transfer','refund','adjustment','reversal')),
	CONSTRAINT "transactions_status_chk" CHECK("transactions"."status" in ('posted','voided'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_user_idem_uq` ON `transactions` (`user_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `transactions_user_date_idx` ON `transactions` (`user_id`,`occurred_on`);--> statement-breakpoint
CREATE INDEX `transactions_user_account_idx` ON `transactions` (`user_id`,`account_id`);--> statement-breakpoint
CREATE INDEX `transactions_user_category_idx` ON `transactions` (`user_id`,`category_id`);--> statement-breakpoint
CREATE INDEX `transactions_user_status_idx` ON `transactions` (`user_id`,`status`);--> statement-breakpoint
CREATE TABLE `transfers` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`from_account_id` text NOT NULL,
	`to_account_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`from_currency` text NOT NULL,
	`to_amount_minor` integer NOT NULL,
	`to_currency` text NOT NULL,
	`fx_rate_micro` integer DEFAULT 1000000 NOT NULL,
	`fee_minor` integer DEFAULT 0 NOT NULL,
	`occurred_on` text NOT NULL,
	`journal_entry_id` text,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`to_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`journal_entry_id`) REFERENCES `journal_entries`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "transfers_amount_positive" CHECK("transfers"."amount_minor" > 0),
	CONSTRAINT "transfers_fee_non_negative" CHECK("transfers"."fee_minor" >= 0),
	CONSTRAINT "transfers_distinct_accounts" CHECK("transfers"."from_account_id" <> "transfers"."to_account_id")
);
--> statement-breakpoint
CREATE INDEX `transfers_user_idx` ON `transfers` (`user_id`,`occurred_on`);--> statement-breakpoint
CREATE TABLE `user_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`theme` text DEFAULT 'system' NOT NULL,
	`week_starts_on` integer DEFAULT 0 NOT NULL,
	`notify_bills` integer DEFAULT true NOT NULL,
	`notify_budgets` integer DEFAULT true NOT NULL,
	`notify_goals` integer DEFAULT true NOT NULL,
	`notify_security` integer DEFAULT true NOT NULL,
	`dashboard_widgets` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`display_name` text NOT NULL,
	`email_verified_at` integer,
	`role` text DEFAULT 'user' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_uq` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_created_idx` ON `users` (`created_at`);