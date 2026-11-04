type EmailConfiguration = {
  apiKey: string;
  from: string;
  appUrl: URL;
};

function getEmailConfiguration(): EmailConfiguration | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  const configuredAppUrl =
    process.env.APP_URL?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.NODE_ENV === "production"
        ? ""
        : "http://localhost:3000");

  if (!apiKey || !from || !configuredAppUrl) return null;

  try {
    const appUrl = new URL(configuredAppUrl);
    if (
      !["http:", "https:"].includes(appUrl.protocol) ||
      (process.env.NODE_ENV === "production" && appUrl.protocol !== "https:")
    ) {
      return null;
    }
    return { apiKey, from, appUrl };
  } catch {
    return null;
  }
}

export function isEmailDeliveryConfigured(): boolean {
  return getEmailConfiguration() !== null;
}

export async function sendPasswordResetEmail(input: {
  email: string;
  token: string;
}): Promise<void> {
  const config = getEmailConfiguration();
  if (!config) throw new Error("Password reset email delivery is not configured.");

  const resetUrl = new URL("/reset-password", config.appUrl);
  resetUrl.searchParams.set("token", input.token);

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: config.from,
      to: [input.email],
      subject: "Reset your Ledgerly password",
      text: [
        "We received a request to reset your Ledgerly password.",
        "",
        `Use this link within one hour: ${resetUrl.toString()}`,
        "",
        "If you did not request this, you can ignore this email.",
      ].join("\n"),
    }),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Email provider returned HTTP ${response.status}.`);
  }
}
