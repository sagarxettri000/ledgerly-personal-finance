import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { queryOne } from "@/server/db/client";
import {
  categories,
  ledgerAccounts,
  profiles,
  userPreferences,
  users,
} from "@/server/db/schema";
import { MoneyError, isCurrencyCode } from "@/lib/money";
import { DEFAULT_TIMEZONE } from "@/lib/dates";
import { ensureCoreAccounts, getBaseCurrency } from "./accounts";

export interface UserContext {
  userId: string;
  email: string;
  displayName: string;
  baseCurrency: string;
  timezone: string;
  locale: string;
  emailVerifiedAt: number | null;
  onboardingCompletedAt: number | null;
  weekStartsOn: number;
}

const DEFAULT_CATEGORIES: Array<{
  name: string;
  kind: "income" | "expense";
  icon: string;
  color: string;
}> = [
  { name: "Food & Dining", kind: "expense", icon: "utensils", color: "#399ED8" },
  { name: "Housing & Utilities", kind: "expense", icon: "home", color: "#30568A" },
  { name: "Transport", kind: "expense", icon: "car", color: "#4F7FB8" },
  { name: "Shopping", kind: "expense", icon: "shopping-bag", color: "#7B61A8" },
  { name: "Health", kind: "expense", icon: "heart-pulse", color: "#C05A5A" },
  { name: "Education", kind: "expense", icon: "graduation-cap", color: "#2F8F7A" },
  { name: "Entertainment", kind: "expense", icon: "clapperboard", color: "#C98A3C" },
  { name: "Bills & Subscriptions", kind: "expense", icon: "receipt", color: "#5C6BC0" },
  { name: "Family & Gifts", kind: "expense", icon: "gift", color: "#B0578D" },
  { name: "Other Expenses", kind: "expense", icon: "circle-ellipsis", color: "#777777" },
  { name: "Salary", kind: "income", icon: "briefcase", color: "#2F8F5B" },
  { name: "Freelance", kind: "income", icon: "laptop", color: "#399ED8" },
  { name: "Business", kind: "income", icon: "store", color: "#30568A" },
  { name: "Investments", kind: "income", icon: "trending-up", color: "#2F8F7A" },
  { name: "Other Income", kind: "income", icon: "circle-plus", color: "#777777" },
];

export async function createDefaultCategories(
  db: AppDatabase,
  userId: string,
): Promise<void> {
  const base = await getBaseCurrency(db, userId);
  const now = Date.now();
  for (const category of DEFAULT_CATEGORIES) {
    const categoryId = randomUUID();
    const ledgerAccountId = randomUUID();
    // The two rows reference each other, so the category is created first and
    // its ledger account id is filled in immediately afterwards.
    await db.insert(categories).values({
      id: categoryId,
      userId,
      name: category.name,
      kind: category.kind,
      icon: category.icon,
      color: category.color,
      ledgerAccountId: null,
      createdAt: now,
    });
    await db.insert(ledgerAccounts).values({
      id: ledgerAccountId,
      userId,
      code: `CAT-${categoryId}`,
      name: category.name,
      kind: category.kind,
      normalBalance: category.kind === "income" ? "credit" : "debit",
      currency: base,
      categoryId,
      isSystem: false,
      createdAt: now,
    });
    await db
      .update(categories)
      .set({ ledgerAccountId })
      .where(eq(categories.id, categoryId));
  }
}

export interface CreateUserInput {
  email: string;
  displayName: string;
  passwordHash: string;
  primaryCurrency: string;
  timezone?: string;
  locale?: string;
}

export async function createUser(
  db: AppDatabase,
  input: CreateUserInput,
): Promise<string> {
  const email = input.email.trim().toLowerCase();
  if (!isCurrencyCode(input.primaryCurrency)) throw new MoneyError("Unsupported currency");

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing) throw new MoneyError("An account with that email already exists");

  return db.transaction(async (tx) => {
    const dbx = tx as unknown as AppDatabase;
    const userId = randomUUID();
    const now = Date.now();

    await dbx.insert(users).values({
      id: userId,
      email,
      passwordHash: input.passwordHash,
      displayName: input.displayName.trim() || email.split("@")[0] || "Friend",
      createdAt: now,
      updatedAt: now,
    });

    await dbx.insert(profiles).values({
      userId,
      fullName: input.displayName.trim() || "Friend",
      primaryCurrency: input.primaryCurrency,
      timezone: input.timezone || DEFAULT_TIMEZONE,
      locale: input.locale || "en-US",
      createdAt: now,
      updatedAt: now,
    });

    await dbx.insert(userPreferences).values({
      userId,
      theme: "system",
      weekStartsOn: 0,
      dashboardWidgets: null,
      updatedAt: now,
    });

    await ensureCoreAccounts(dbx, userId);
    await createDefaultCategories(dbx, userId);

    return userId;
  });
}

export async function getUserContext(
  db: AppDatabase,
  userId: string,
): Promise<UserContext | null> {
  const [row] = await db
    .select({
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      emailVerifiedAt: users.emailVerifiedAt,
      deletedAt: users.deletedAt,
      baseCurrency: profiles.primaryCurrency,
      timezone: profiles.timezone,
      locale: profiles.locale,
      onboardingCompletedAt: profiles.onboardingCompletedAt,
      weekStartsOn: userPreferences.weekStartsOn,
    })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .leftJoin(userPreferences, eq(userPreferences.userId, users.id))
    .where(and(eq(users.id, userId), sql`${users.deletedAt} is null`))
    .limit(1);

  if (!row) return null;
  return {
    userId: row.userId,
    email: row.email,
    displayName: row.displayName,
    baseCurrency: row.baseCurrency,
    timezone: row.timezone,
    locale: row.locale,
    emailVerifiedAt: row.emailVerifiedAt,
    onboardingCompletedAt: row.onboardingCompletedAt,
    weekStartsOn: row.weekStartsOn ?? 0,
  };
}

export async function getProfile(db: AppDatabase, userId: string) {
  const [row] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function updateProfile(
  db: AppDatabase,
  input: {
    userId: string;
    fullName: string;
    baseCurrency: string;
    timezone: string;
    locale: string;
    dateFormat: string;
  },
): Promise<void> {
  if (!isCurrencyCode(input.baseCurrency)) throw new MoneyError("Unsupported currency");

  const current = await getProfile(db, input.userId);
  if (!current) throw new MoneyError("Profile not found");

  if (current.primaryCurrency !== input.baseCurrency) {
    const hasHistory = await queryOne<{ n: number }>(
      db,
      sql`select count(*)::int as n from journal_entries where user_id = ${input.userId}`,
    );
    if ((hasHistory?.n ?? 0) > 0) {
      throw new MoneyError(
        "Your base currency can't change after you record transactions, because historical reports are denominated in it.",
      );
    }
  }

  const fullName = input.fullName.trim();
  if (!fullName) throw new MoneyError("Name is required");

  await db
    .update(profiles)
    .set({
      fullName,
      primaryCurrency: input.baseCurrency,
      timezone: input.timezone,
      locale: input.locale,
      dateFormat: input.dateFormat,
      updatedAt: Date.now(),
    })
    .where(eq(profiles.userId, input.userId));
  await db
    .update(users)
    .set({ displayName: fullName, updatedAt: Date.now() })
    .where(eq(users.id, input.userId));
}

export async function listCategories(db: AppDatabase, userId: string) {
  const rows = await db
    .select({
      id: categories.id,
      name: categories.name,
      kind: categories.kind,
      icon: categories.icon,
      color: categories.color,
      archivedAt: categories.archivedAt,
    })
    .from(categories)
    .where(eq(categories.userId, userId));

  return rows.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "expense" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export async function createCategory(
  db: AppDatabase,
  input: {
    userId: string;
    name: string;
    kind: "income" | "expense";
    icon?: string;
    color?: string;
  },
): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new MoneyError("Category name is required");
  const base = await getBaseCurrency(db, input.userId);
  const [existing] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.userId, input.userId),
        eq(categories.kind, input.kind),
        sql`lower(${categories.name}) = ${name.toLowerCase()}`,
      ),
    )
    .limit(1);
  if (existing) throw new MoneyError("That category already exists");

  return db.transaction(async (tx) => {
    const dbx = tx as unknown as AppDatabase;
    const categoryId = randomUUID();
    const ledgerAccountId = randomUUID();
    const now = Date.now();
    await dbx.insert(categories).values({
      id: categoryId,
      userId: input.userId,
      name,
      kind: input.kind,
      icon: input.icon || "circle",
      color: input.color || "#399ED8",
      ledgerAccountId: null,
      createdAt: now,
    });
    await dbx.insert(ledgerAccounts).values({
      id: ledgerAccountId,
      userId: input.userId,
      code: `CAT-${categoryId}`,
      name,
      kind: input.kind,
      normalBalance: input.kind === "income" ? "credit" : "debit",
      currency: base,
      categoryId,
      isSystem: false,
      createdAt: now,
    });
    await dbx
      .update(categories)
      .set({ ledgerAccountId })
      .where(eq(categories.id, categoryId));
    return categoryId;
  });
}
