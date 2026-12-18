import type { Metadata, Viewport } from "next";
import { Cairo, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { AppStateProvider } from "@/lib/design-context";
import { StudioBar } from "@/components/studio-bar";
import { PwaRegistrar } from "@/components/pwa-registrar";

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-cairo",
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ولاء — Walaa",
  description: "بطاقات ولاء رقمية وتنبيهات عودة تلقائية للمحلات والأنشطة المحلية.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/walaa-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/walaa-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "ولاء",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#141416",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ar"
      dir="rtl"
      data-direction="daylight"
      className={[cairo.variable, plusJakarta.variable].join(" ")}
    >
      <body>
        <div aria-hidden className="safe-top-scrim no-print" />
        <AppStateProvider>
          <PwaRegistrar />
          <StudioBar />
          {children}
        </AppStateProvider>
      </body>
    </html>
  );
}
