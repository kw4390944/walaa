import type { Metadata } from "next";
import { StartClient } from "./start-client";

const title = "تاني: زبونك يرجعلك تاني";
const description = "كارت أختام على موبايل زبونك باسم محلك. كل زيارة بختم، ولما يكمّل ياخد هدية. ولو اتأخر، هتعرف وتفكّره.";

/** Landing page for shop owners arriving from social media. */
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/start" },
  // Added to a home screen from here, it should open the shop app
  manifest: "/dashboard.webmanifest",
  appleWebApp: { capable: true, title: "تاني للمحل", statusBarStyle: "black-translucent" },
  openGraph: {
    title,
    description,
    url: "/start",
    siteName: "Tany",
    locale: "ar_EG",
    type: "website",
    images: [{ url: "/tany-link-preview.png", width: 1200, height: 630 }],
  },
  twitter: { card: "summary_large_image", title, description, images: ["/tany-link-preview.png"] },
};

export default function StartPage() {
  return <StartClient />;
}
