import type { Metadata } from "next";

const title = "تاني: زبونك يرجعلك تاني";
const description = "كارت على موبايل زبونك باسم محلك. كل زيارة بختم، ولما يكمّل ليه هدية.";

/** Shared by the bare address and /start, which show the same landing page. */
export const landingMetadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/" },
  // Added to a home screen from here, it should open the shop app
  manifest: "/dashboard.webmanifest",
  appleWebApp: { capable: true, title: "تاني للمحل", statusBarStyle: "black-translucent" },
  openGraph: {
    title,
    description,
    url: "/",
    siteName: "Tany",
    locale: "ar_EG",
    type: "website",
    images: [{ url: "/tany-link-preview.png", width: 1200, height: 630 }],
  },
  twitter: { card: "summary_large_image", title, description, images: ["/tany-link-preview.png"] },
};
