import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.ledgerly.finance",
  appName: "Ledgerly",
  webDir: "android-shell",
  server: {
    url: process.env.CAPACITOR_SERVER_URL ?? "https://ledgerly-personal-finance-six.vercel.app",
    cleartext: false,
    errorPath: "index.html",
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
