/**
 * Development-only demo seed.
 *
 * Creates a clearly-labelled demo account with sample data in an isolated user.
 * It must never be run against production, and it never touches existing users.
 *
 *   npm run db:seed
 */
import { hashPassword } from "../src/server/auth/password";
import { getDbHandle } from "../src/server/db/client";
import { eq } from "drizzle-orm";
import { users } from "../src/server/db/schema";
import { createAccount } from "../src/server/services/accounts";
import { createUser, listCategories } from "../src/server/services/users";
import { createTransaction } from "../src/server/services/transactions";
import { createBudget } from "../src/server/services/budgets";
import { createGoal, recordGoalContribution } from "../src/server/services/goals";
import { createBill } from "../src/server/services/bills";
import { createSubscription } from "../src/server/services/subscriptions";
import { createDebt } from "../src/server/services/debts";
import { todayIn, addDays } from "../src/lib/dates";
import { loadEnvConfig } from "@next/env";

const DEMO_EMAIL = "demo@ledgerly.local";
const DEMO_PASSWORD = "LedgerlyDemo123";

async function main(): Promise<void> {
  loadEnvConfig(process.cwd());
  if (process.env.NODE_ENV === "production") {
    console.error("Refusing to seed demo data with NODE_ENV=production.");
    process.exit(1);
  }

  const handle = await getDbHandle();
  const { db } = handle;

  try {
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, DEMO_EMAIL))
      .limit(1);
    if (existing) {
      console.log(`Demo user already exists: ${DEMO_EMAIL}`);
      return;
    }

    const passwordHash = await hashPassword(DEMO_PASSWORD);
    const userId = await createUser(db, {
      email: DEMO_EMAIL,
      displayName: "Demo User",
      passwordHash,
      primaryCurrency: "NPR",
      timezone: "Asia/Kathmandu",
      locale: "en-US",
    });

    const today = todayIn("Asia/Kathmandu");
    const categories = await listCategories(db, userId);
    const find = (name: string): string => {
      const category = categories.find((row) => row.name === name);
      if (!category) throw new Error(`Missing seeded category ${name}`);
      return category.id;
    };

    const cash = await createAccount(db, {
      userId,
      name: "Wallet cash",
      typeCode: "cash",
      currency: "NPR",
      openingBalanceMinor: 1_800_000,
    });
    const bank = await createAccount(db, {
      userId,
      name: "Salary account",
      typeCode: "bank",
      currency: "NPR",
      institution: "Demo Bank",
      openingBalanceMinor: 12_500_000,
    });
    await createAccount(db, {
      userId,
      name: "Emergency savings",
      typeCode: "savings",
      currency: "NPR",
      openingBalanceMinor: 6_800_000,
    });
    await createAccount(db, {
      userId,
      name: "Travel card",
      typeCode: "credit_card",
      currency: "NPR",
      openingBalanceMinor: 425_000,
    });

    await createTransaction(db, {
      userId,
      type: "income",
      occurredOn: today,
      description: "Monthly salary",
      merchant: "Demo Employer",
      accountId: bank,
      categoryId: find("Salary"),
      amountMinor: 8_500_000,
      idempotencyKey: "demo-salary",
    });

    const expenses: Array<[string, number, string, string]> = [
      ["Groceries", 245_050, "Food & Dining", "Bhatbhateni"],
      ["Apartment rent", 1_500_000, "Housing & Utilities", "Landlord"],
      ["Electricity", 210_000, "Housing & Utilities", "NEA"],
      ["Bus fares", 45_000, "Transport", "Sajha"],
      ["Dinner out", 128_000, "Food & Dining", "Thamel kitchen"],
      ["Pharmacy", 62_500, "Health", "Clinic"],
    ];

    for (const [description, amountMinor, categoryName, merchant] of expenses) {
      await createTransaction(db, {
        userId,
        type: "expense",
        occurredOn: addDays(today, -Math.floor(Math.random() * 20)),
        description,
        merchant,
        accountId: Math.random() > 0.4 ? bank : cash,
        categoryId: find(categoryName),
        amountMinor,
        idempotencyKey: `demo-expense-${description}`,
      });
    }

    await createTransaction(db, {
      userId,
      type: "transfer",
      occurredOn: today,
      description: "Monthly savings transfer",
      fromAccountId: bank,
      toAccountId: cash,
      amountMinor: 150_000,
      idempotencyKey: "demo-transfer",
    });

    await createBudget(db, {
      userId,
      name: "Household budget",
      period: "monthly",
      anchorDate: today,
      allocations: [
        { categoryId: find("Food & Dining"), allocatedMinor: 900_000 },
        { categoryId: find("Housing & Utilities"), allocatedMinor: 2_100_000 },
        { categoryId: find("Transport"), allocatedMinor: 300_000 },
        { categoryId: find("Health"), allocatedMinor: 250_000 },
      ],
    });

    const goalId = await createGoal(db, {
      userId,
      name: "Emergency fund",
      targetMinor: 10_000_000,
      targetDate: addDays(today, 240),
      color: "#399ED8",
    });
    await recordGoalContribution(db, {
      userId,
      goalId,
      amountMinor: 6_800_000,
      direction: "contribute",
      occurredOn: today,
      note: "Opening progress",
    });

    await createBill(db, {
      userId,
      name: "Apartment rent",
      payee: "Landlord",
      amountMinor: 1_500_000,
      currency: "NPR",
      dueDate: addDays(today, 5),
      recurrence: "monthly",
      accountId: bank,
      categoryId: find("Housing & Utilities"),
    });
    await createBill(db, {
      userId,
      name: "Internet",
      payee: "WorldLink",
      amountMinor: 135_000,
      currency: "NPR",
      dueDate: addDays(today, 12),
      recurrence: "monthly",
      accountId: bank,
      categoryId: find("Bills & Subscriptions"),
    });

    await createSubscription(db, {
      userId,
      name: "Streaming plan",
      provider: "Demo Stream",
      amountMinor: 149_900,
      currency: "NPR",
      interval: "monthly",
      nextPaymentDate: addDays(today, 8),
      categoryId: find("Bills & Subscriptions"),
    });

    await createDebt(db, {
      userId,
      name: "Student loan",
      lender: "Demo Bank",
      kind: "loan",
      principalMinor: 400_000_00,
      outstandingMinor: 265_000_00,
      interestRateBps: 950,
      startDate: addDays(today, -420),
      termMonths: 60,
      minimumPaymentMinor: 8_500_00,
      paymentDay: 5,
    });

    console.log("Demo data created.");
    console.log(`  email:    ${DEMO_EMAIL}`);
    console.log(`  password: ${DEMO_PASSWORD}`);
    console.log("This account contains sample data only.");
  } finally {
    await handle.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
