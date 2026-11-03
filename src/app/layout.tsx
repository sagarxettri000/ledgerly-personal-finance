import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: {
    default: "Ledgerly — Personal finance, clearly",
    template: "%s · Ledgerly",
  },
  description:
    "Plan every rupee, stay ahead of bills and reach your goals. Ledgerly is a double-entry personal finance platform with real accounting under the hood.",
  applicationName: "Ledgerly",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Ledgerly", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icon.svg", type: "image/svg+xml" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#30568A",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={manrope.variable}>
      <body>
        <a
          href="#main"
          className="sr-only sr-only-focusable"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
