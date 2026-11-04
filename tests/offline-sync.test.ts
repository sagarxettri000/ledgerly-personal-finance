import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getDb: vi.fn(),
  assertAccountOwned: vi.fn(),
  createTransaction: vi.fn(),
}));

vi.mock("@/server/auth/guards", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/server/db/client", () => ({ getDb: mocks.getDb }));
vi.mock("@/server/services/accounts", () => ({ assertAccountOwned: mocks.assertAccountOwned }));
vi.mock("@/server/services/transactions", () => ({ createTransaction: mocks.createTransaction }));

import { POST } from "@/app/api/offline/sync/route";

const origin = "https://ledgerly-personal-finance.vercel.app";
const requestBody = {
  userId: "user-1",
  idempotencyKey: "06dc0d6b-0b59-45f1-b925-761ed4b701ea",
  type: "expense",
  occurredOn: "2026-06-02",
  description: "Offline groceries",
  accountId: "account-1",
  categoryId: "category-1",
  amountMinor: 1250,
  currency: "NPR",
};

function request(body: unknown = requestBody, requestOrigin = origin): Request {
  return new Request(`${origin}/api/offline/sync`, {
    method: "POST",
    headers: { origin: requestOrigin, host: new URL(origin).host, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("offline transaction sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentUser.mockResolvedValue({ userId: "user-1", baseCurrency: "NPR" });
    mocks.getDb.mockResolvedValue({});
    mocks.assertAccountOwned.mockResolvedValue({ id: "account-1", currency: "NPR" });
    mocks.createTransaction.mockResolvedValue({ transactionId: "transaction-1", duplicate: false });
  });

  it("rejects cross-origin requests before touching authentication", async () => {
    const response = await POST(request(requestBody, "https://attacker.example"));
    expect(response.status).toBe(403);
    expect(mocks.getCurrentUser).not.toHaveBeenCalled();
  });

  it("keeps a queue tied to the account that prepared it", async () => {
    mocks.getCurrentUser.mockResolvedValue({ userId: "user-2", baseCurrency: "NPR" });
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(mocks.createTransaction).not.toHaveBeenCalled();
  });

  it("posts validated base-currency entries with their stable idempotency key", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.createTransaction).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        userId: "user-1",
        type: "expense",
        amountMinor: 1250,
        idempotencyKey: requestBody.idempotencyKey,
      }),
    );
    await expect(response.json()).resolves.toMatchObject({ ok: true, transactionId: "transaction-1" });
  });

  it("does not post entries for accounts with changed or unsupported currencies", async () => {
    mocks.assertAccountOwned.mockResolvedValue({ id: "account-1", currency: "USD" });
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(mocks.createTransaction).not.toHaveBeenCalled();

    mocks.assertAccountOwned.mockResolvedValue({ id: "account-1", currency: "USD" });
    const responseUnsupported = await POST(request({ ...requestBody, currency: "USD" }));
    expect(responseUnsupported.status).toBe(422);
    expect(mocks.createTransaction).not.toHaveBeenCalled();
  });

  it("rejects malformed entries without posting them", async () => {
    const response = await POST(request({ ...requestBody, amountMinor: 0 }));
    expect(response.status).toBe(400);
    expect(mocks.createTransaction).not.toHaveBeenCalled();
  });
});
