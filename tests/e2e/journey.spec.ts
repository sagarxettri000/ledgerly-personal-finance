import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const PASSWORD = "E2ePassword123";

async function register(page: import("@playwright/test").Page, name: string, email: string) {
  await page.goto("/register");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/onboarding");
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.waitForURL("**/dashboard");
}

async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/dashboard");
}

test("two-user ledger journey, persistence, isolation and accessibility", async ({
  page,
  browser,
}) => {
  const stamp = Date.now();
  const emailA = `e2e-a-${stamp}@example.com`;
  const emailB = `e2e-b-${stamp}@example.com`;
  const baseURL = new URL("http://127.0.0.1:3100").origin;

  await page.goto("/forgot-password");
  await expect(page.getByRole("status")).toContainText(
    "Password reset is temporarily unavailable",
  );
  await page.getByLabel("Email address").fill(emailA);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Password reset email is temporarily unavailable" }),
  ).toBeVisible();

  // --- User A: register and create a real account -------------------------
  await register(page, "E2E User A", emailA);

  await page.goto("/accounts");
  await page.getByRole("button", { name: "Add account" }).click();
  const accountDialog = page.getByRole("dialog", { name: "Add an account" });
  await accountDialog.getByLabel("Account name").fill("E2E Cash");
  await accountDialog.getByLabel("Opening balance (optional)").fill("10000.00");
  await accountDialog.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("E2E Cash").first()).toBeVisible();
  await expect(page.getByText("Rs 10,000.00").first()).toBeVisible();

  // --- Expense posts through the server action ----------------------------
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Add transaction" }).click();
  const txnDialog = page.getByRole("dialog", { name: "Add a transaction" });
  await txnDialog.getByLabel("Account").selectOption({ label: "E2E Cash (NPR)" });
  await txnDialog.getByLabel("Category").selectOption({ label: "Food & Dining" });
  await txnDialog.getByLabel("Amount").fill("125.50");
  await txnDialog.getByLabel("Description").fill("E2E coffee");
  await txnDialog.getByRole("button", { name: "Save transaction" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("E2E coffee").first()).toBeVisible();

  // --- Journal is balanced and transaction detail is reachable ------------
  await page.getByRole("link", { name: /E2E coffee/ }).first().click();
  await page.waitForURL(/\/transactions\/[0-9a-f-]+$/);
  const transactionUrl = page.url();
  await expect(page.getByRole("heading", { name: "Journal entry" })).toBeVisible();
  await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
  await expect(page.getByText("Food & Dining").first()).toBeVisible();
  await expect(page.getByText("E2E Cash").first()).toBeVisible();

  // --- Export is a real download ------------------------------------------
  await page.goto("/transactions");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: /Export CSV/ }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);

  // --- Logout and login again; data persists -------------------------------
  await page.getByLabel(/account menu/i).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login");
  await login(page, emailA);
  await expect(page.getByText("E2E coffee").first()).toBeVisible();

  // --- User B is isolated --------------------------------------------------
  const contextB = await browser.newContext({ baseURL });
  const pageB = await contextB.newPage();
  await register(pageB, "E2E User B", emailB);
  await pageB.goto(transactionUrl);
  await expect(pageB.getByText("E2E coffee")).toHaveCount(0);
  await pageB.goto("/accounts");
  await expect(pageB.getByText("E2E Cash")).toHaveCount(0);

  // --- Responsive: no horizontal scroll at 320px ---------------------------
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/accounts");
  const viewport = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(viewport.scrollWidth).toBe(viewport.clientWidth);

  // --- Accessibility: no serious or critical violations --------------------
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/dashboard");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  expect(
    serious,
    serious.map((violation) => `${violation.id}: ${violation.help}`).join("\n"),
  ).toEqual([]);

  await contextB.close();
});
