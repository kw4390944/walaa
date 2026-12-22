import type { Metadata } from "next";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Adding the sign-up page to the home screen opens this shop (the card once
 * there is one, else sign-up), never the owner sign-in.
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if (!SLUG_RE.test(slug)) return {};
  return {
    manifest: `/api/manifest?slug=${slug}`,
    // The default share image speaks to shop owners; customers get the plain icon
    openGraph: { title: "تاني — Tany", images: [{ url: "/icons/tany-icon-512.png", width: 512, height: 512 }] },
    robots: { index: false, follow: false },
  };
}

export default function JoinLayout({ children }: { children: React.ReactNode }) {
  return children;
}
