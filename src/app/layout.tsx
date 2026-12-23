import type { Metadata, Viewport } from "next";
import { Baloo_Bhaijaan_2, Cairo, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { AppStateProvider } from "@/lib/design-context";
import { StudioBar } from "@/components/studio-bar";
import { ErrorWatcher } from "@/components/error-watcher";
import { StageBanner } from "@/components/stage-banner";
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

const appUrl = process.env.NEXT_PUBLIC_APP_URL?.startsWith("http")
  ? process.env.NEXT_PUBLIC_APP_URL
  : "https://tany-eg.vercel.app";

/** Brand lettering, used for headings */
const baloo = Baloo_Bhaijaan_2({
  subsets: ["arabic", "latin"],
  weight: ["700", "800"],
  variable: "--font-baloo",
  display: "swap",
});

/** The copy used for trying things out must never show up in search results */
const isStaging = process.env.NEXT_PUBLIC_STAGE === "staging";

export const metadata: Metadata = {
  ...(isStaging ? { robots: { index: false, follow: false } } : {}),
  metadataBase: new URL(appUrl),
  title: "تاني — Tany",
  description: "كارت على موبايل زبونك باسم محلك. كل زيارة بختم، ولما يكمّل ليه هدية.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/tany-favicon.svg", type: "image/svg+xml" },
      { url: "/icons/tany-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/tany-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/tany-apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    title: "تاني — Tany",
    description: "كارت على موبايل زبونك باسم محلك. كل زيارة بختم، ولما يكمّل ليه هدية.",
    siteName: "Tany",
    locale: "ar_EG",
    type: "website",
    images: [{ url: "/tany-link-preview.png", width: 1200, height: 630 }],
  },
  appleWebApp: {
    capable: true,
    title: "تاني",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: "#2a1140",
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
      className={[cairo.variable, plusJakarta.variable, baloo.variable].join(" ")}
    >
      <body>
        <div aria-hidden className="safe-top-scrim no-print" />
        <AppStateProvider>
          <ErrorWatcher />
          <PwaRegistrar />
          <StageBanner />
          <StudioBar auto />
          {children}
        </AppStateProvider>
      </body>
    </html>
  );
}
