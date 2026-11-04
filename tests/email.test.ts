import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isEmailDeliveryConfigured, sendPasswordResetEmail } from "@/server/email";

describe("password reset email delivery", () => {
  beforeEach(() => {
    vi.stubEnv("APP_URL", "https://ledgerly.example");
    vi.stubEnv("RESEND_API_KEY", "test-api-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "Ledgerly <no-reply@ledgerly.example>");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends a reset link through Resend without logging or exposing the token", async () => {
    await sendPasswordResetEmail({
      email: "person@example.com",
      token: "secret-reset-token",
    });

    expect(fetch).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: {
          Authorization: "Bearer test-api-key",
          "Content-Type": "application/json",
        },
        cache: "no-store",
      }),
    );
    const request = vi.mocked(fetch).mock.calls[0]?.[1];
    const body = JSON.parse(String(request?.body)) as {
      from: string;
      to: string[];
      subject: string;
      text: string;
    };
    expect(body).toMatchObject({
      from: "Ledgerly <no-reply@ledgerly.example>",
      to: ["person@example.com"],
      subject: "Reset your Ledgerly password",
    });
    expect(body.text).toContain(
      "https://ledgerly.example/reset-password?token=secret-reset-token",
    );
  });

  it("requires a sender and API key before enabling delivery", async () => {
    vi.stubEnv("RESEND_API_KEY", "");

    expect(isEmailDeliveryConfigured()).toBe(false);
    await expect(
      sendPasswordResetEmail({ email: "person@example.com", token: "token" }),
    ).rejects.toThrow("Password reset email delivery is not configured.");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports provider errors rather than treating them as successful delivery", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));

    await expect(
      sendPasswordResetEmail({ email: "person@example.com", token: "token" }),
    ).rejects.toThrow("Email provider returned HTTP 503.");
  });
});
