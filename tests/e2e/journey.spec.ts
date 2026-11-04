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

async function submitAndWaitForReload(
  page: import("@playwright/test").Page,
  submit: () => Promise<void>,
) {
  await Promise.all([page.waitForNavigation({ waitUntil: "load" }), submit()]);
}

test("two-user ledger journey, persistence, isolation and accessibility", async ({
  page,
  browser,
}) => {
  const pageErrors: string[] = [];
  const failedResponses: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 500) {
      failedResponses.push(`${response.status()} ${response.url()}`);
    }
  });

  const stamp = Date.now();
  const emailA = `e2e-a-${stamp}@example.com`;
  const emailB = `e2e-b-${stamp}@example.com`;
  const baseURL = new URL("http://127.0.0.1:3100").origin;

  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Install/ }).first()).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  const manifest = await page.request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBeTruthy();
  const manifestContent = await manifest.json();
  expect(manifestContent.display).toBe("standalone");
  expect(manifestContent.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ src: "/icons/ledgerly-192.png", sizes: "192x192" }),
      expect.objectContaining({ src: "/icons/ledgerly-512.png", sizes: "512x512" }),
    ]),
  );
  await page.goto("/offline");
  await page.context().setOffline(true);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Your private offline ledger" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Unlock offline data" })).toBeVisible();
  await page.context().setOffline(false);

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

  // --- A funded account can be deleted after two explicit confirmations ---
  await page.getByRole("button", { name: "Add account" }).click();
  const disposableDialog = page.getByRole("dialog", { name: "Add an account" });
  await disposableDialog.getByLabel("Account name").fill("E2E Disposable");
  await disposableDialog.getByLabel("Opening balance (optional)").fill("25.00");
  await disposableDialog.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const disposableAccount = page.locator("li").filter({ hasText: "E2E Disposable" });
  await disposableAccount.getByRole("button", { name: "Delete" }).click();
  const deleteDialog = page.getByRole("dialog", { name: "Delete E2E Disposable?" });
  await deleteDialog.getByLabel('Type "DELETE" to continue').fill("DELETE");
  await deleteDialog.getByLabel("Account name").fill("E2E Disposable");
  await deleteDialog.getByRole("button", { name: "Delete account permanently" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("E2E Disposable")).toHaveCount(0);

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

  // --- Encrypted offline entry survives reload and syncs once online -------
  await page.goto("/settings");
  await page.getByLabel("Device passphrase").fill("E2E offline device passphrase");
  await page.getByLabel("Confirm passphrase").fill("E2E offline device passphrase");
  await page.getByRole("button", { name: "Encrypt / refresh offline data" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Encrypted offline data is ready" })).toBeVisible();
  await page.context().setOffline(true);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Your private offline ledger" })).toBeVisible();
  await page.getByLabel("Device passphrase").fill("E2E offline device passphrase");
  await page.getByRole("button", { name: "Unlock offline data" }).click();
  await page.getByLabel("Type").selectOption("expense");
  await page.getByLabel("Account").selectOption({ label: "E2E Cash · NPR" });
  await page.getByLabel("Category").selectOption({ label: "Food & Dining" });
  await page.getByLabel("Description").fill("E2E offline expense");
  await page.getByLabel("Amount").fill("12.34");
  await page.getByRole("button", { name: "Save on this device" }).click();
  await expect(page.getByText("E2E offline expense").first()).toBeVisible();
  await page.reload();
  await page.getByLabel("Device passphrase").fill("E2E offline device passphrase");
  await page.getByRole("button", { name: "Unlock offline data" }).click();
  await expect(page.getByText("E2E offline expense").first()).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText("Nothing waiting to sync.")).toBeVisible({ timeout: 15_000 });
  await page.goto("/transactions");
  await expect(page.getByText("E2E offline expense").first()).toBeVisible();

  // --- Analytics is reachable from navigation and renders expense reports --
  await page.getByRole("navigation", { name: "Primary" }).getByText("More").click();
  await page.getByRole("link", { name: "Analytics" }).click();
  await expect(page.getByRole("heading", { name: "Analytics & reports" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Income vs spending" })).toBeVisible();
  await expect(page.getByText("Unspecified", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Search transactions/ }).click();
  const searchDialog = page.getByRole("dialog", { name: "Search" });
  await searchDialog.getByLabel("Search query").fill("E2E coffee");
  await expect(searchDialog.getByRole("link", { name: /E2E coffee/ })).toBeVisible();
  await searchDialog.getByRole("link", { name: /E2E coffee/ }).click();
  await expect(page.getByRole("heading", { name: "Journal entry" })).toBeVisible();

  // --- Smoke every authenticated app section with real account data -------
  for (const route of [
    "/dashboard",
    "/transactions",
    "/accounts",
    "/budgets",
    "/goals",
    "/bills",
    "/subscriptions",
    "/debts",
    "/analytics",
    "/import",
    "/settings",
    "/notifications",
  ]) {
    await page.goto(route);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.getByText("We hit an unexpected error")).toHaveCount(0);
  }

  // --- Exercise planning creation and the primary record actions ----------
  await page.goto("/budgets");
  await page.getByRole("button", { name: "New budget" }).first().click();
  const budgetDialog = page.getByRole("dialog", { name: "Create a budget" });
  await budgetDialog.getByLabel("Budget name").fill("E2E food budget");
  await budgetDialog.getByRole("checkbox", { name: /Food & Dining/ }).check();
  await budgetDialog.getByRole("textbox", { name: "Limit for Food & Dining" }).fill("500.00");
  await submitAndWaitForReload(page, () =>
    budgetDialog.getByRole("button", { name: "Create budget" }).click(),
  );
  await expect(page.getByText("E2E food budget").first()).toBeVisible();

  await page.goto("/goals");
  await page.getByRole("button", { name: "New goal" }).first().click();
  const goalDialog = page.getByRole("dialog", { name: "Create a savings goal" });
  await goalDialog.getByLabel("Goal name").fill("E2E travel fund");
  await goalDialog.getByLabel("Target (NPR)").fill("2000.00");
  await submitAndWaitForReload(page, () =>
    goalDialog.getByRole("button", { name: "Create goal" }).click(),
  );
  await expect(page.getByText("E2E travel fund").first()).toBeVisible();
  await page.getByRole("button", { name: "Contribute" }).click();
  const contributionDialog = page.getByRole("dialog", { name: "Add to E2E travel fund" });
  await contributionDialog.getByLabel("Amount (NPR)").fill("100.00");
  await submitAndWaitForReload(page, () =>
    contributionDialog.getByRole("button", { name: "Save contribution" }).click(),
  );
  await expect(page.getByText("E2E travel fund").first()).toBeVisible();

  await page.goto("/bills");
  await page.getByRole("button", { name: "Add bill" }).first().click();
  const billDialog = page.getByRole("dialog", { name: "Add a bill" });
  await billDialog.getByLabel("Bill name").fill("E2E utility");
  await billDialog.getByLabel("Amount (NPR)").fill("250.00");
  await submitAndWaitForReload(page, () =>
    billDialog.getByRole("button", { name: "Add bill" }).click(),
  );
  await expect(page.getByText("E2E utility").first()).toBeVisible();
  await page.getByRole("button", { name: "Mark paid" }).click();
  const paymentDialog = page.getByRole("dialog", { name: "Pay E2E utility" });
  await paymentDialog.getByLabel("Paid from").selectOption({ label: "E2E Cash (NPR)" });
  await submitAndWaitForReload(page, () =>
    paymentDialog.getByRole("button", { name: "Record payment" }).click(),
  );
  await expect(page.getByText("E2E utility").first()).toBeVisible();
  await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();

  await page.goto("/subscriptions");
  await page.getByRole("button", { name: "Add subscription" }).click();
  const subscriptionDialog = page.getByRole("dialog", { name: "Add a subscription" });
  await subscriptionDialog.getByLabel("Name").fill("E2E streaming");
  await subscriptionDialog.getByLabel("Amount (NPR)").fill("125.00");
  await submitAndWaitForReload(page, () =>
    subscriptionDialog.getByRole("button", { name: "Add subscription" }).click(),
  );
  await expect(page.getByText("E2E streaming").first()).toBeVisible();
  await page.getByRole("button", { name: "Pause" }).click();
  await submitAndWaitForReload(page, () =>
    page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click(),
  );
  await expect(page.getByText("paused", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await submitAndWaitForReload(page, () =>
    page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click(),
  );
  await expect(page.getByText("active", { exact: true }).first()).toBeVisible();

  await page.goto("/debts");
  await page.getByRole("button", { name: "Add debt" }).click();
  const debtDialog = page.getByRole("dialog", { name: "Add a debt or loan" });
  await debtDialog.getByLabel("Name").fill("E2E small loan");
  await debtDialog.getByLabel("Original principal (NPR)").fill("1000.00");
  await debtDialog.getByLabel("Annual interest rate (%)").fill("0");
  await debtDialog.getByLabel("Monthly payment").fill("100.00");
  await submitAndWaitForReload(page, () =>
    debtDialog.getByRole("button", { name: "Add debt" }).click(),
  );
  await expect(page.getByText("E2E small loan").first()).toBeVisible();
  await page.getByRole("button", { name: "Record payment" }).click();
  const debtPaymentDialog = page.getByRole("dialog", { name: "Record payment — E2E small loan" });
  await debtPaymentDialog.getByLabel("Amount (NPR)").fill("100.00");
  await submitAndWaitForReload(page, () =>
    debtPaymentDialog.getByRole("button", { name: "Record payment" }).click(),
  );
  await expect(page.getByText("1 recorded payment")).toBeVisible();

  await page.goto("/import");
  await page.getByLabel("…or paste CSV contents").fill(
    "date,description,amount,type,category\n2026-11-02,E2E CSV income,50.00,income,Salary",
  );
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByText("Import preview")).toBeVisible();
  await submitAndWaitForReload(page, () =>
    page.getByRole("button", { name: "Import 1 transaction" }).click(),
  );
  await page.goto("/transactions");
  await expect(page.getByText("E2E CSV income").first()).toBeVisible();

  await page.goto("/settings");
  await page.getByLabel("Full name").fill("E2E User A Updated");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Profile updated." })).toBeVisible();
  await page.getByLabel("Bill reminders and overdue warnings").uncheck();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Notification preferences saved." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Install/ }).first()).toBeVisible();

  await page.goto("/notifications");
  const markRead = page.getByRole("button", { name: "Mark all read" });
  if (await markRead.count()) {
    await markRead.click();
    await expect(markRead).toHaveCount(0);
  }

  // --- Journal is balanced and transaction detail is reachable ------------
  await page.goto("/dashboard");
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
  const mobileNav = page.getByRole("navigation", { name: "Mobile" });
  await expect(mobileNav.getByRole("link", { name: "Bills" })).toBeVisible();
  await mobileNav.getByText("More", { exact: true }).click();
  await expect(mobileNav.getByRole("link", { name: "Upcoming bills" })).toBeVisible();
  await expect(mobileNav.getByRole("link", { name: "Notifications" })).toBeVisible();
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

  // --- Reset removes finance data without signing the user out ------------
  await page.goto("/settings");
  await page.getByText("Reset all financial data", { exact: true }).click();
  await page.locator("#reset-data-password").fill(PASSWORD);
  await page.locator("#reset-data-confirmation").fill("RESET");
  await page.getByRole("button", { name: "Start fresh" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Your financial data was reset" }),
  ).toBeVisible();
  await page.goto("/accounts");
  await expect(page.getByRole("heading", { name: "No accounts yet" })).toBeVisible();
  await page.goto("/transactions");
  await expect(page.getByText("E2E coffee")).toHaveCount(0);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  expect(pageErrors).toEqual([]);
  expect(failedResponses).toEqual([]);

  await contextB.close();
});
