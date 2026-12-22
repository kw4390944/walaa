import type { Metadata } from "next";
import CustomerCardPage from "./card-client";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOKEN_RE = /^[0-9a-f]{32}$/i;

/** The shop's name for the home-screen icon. Public data; never blocks the page for long. */
async function shopName(slug: string): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !SLUG_RE.test(slug)) return null;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/public_get_shop`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_slug: slug }),
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown> | null;
    const biz = (data?.business ?? data) as Record<string, unknown> | null;
    const name = biz?.nameAr ?? biz?.name_ar ?? biz?.name;
    return typeof name === "string" && name.trim() ? name.trim().slice(0, 40) : null;
  } catch {
    return null;
  }
}

/**
 * The manifest is written into the page the server sends, so iPhone's
 * "Add to Home Screen" (which reads it before any script runs, and gives the
 * new app empty storage) always opens this exact card, never the start page.
 */
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const t = typeof sp.t === "string" && TOKEN_RE.test(sp.t) ? sp.t.toLowerCase() : null;
  if (!SLUG_RE.test(slug)) return {};
  const name = await shopName(slug);
  const q = new URLSearchParams({ slug });
  if (t) q.set("t", t);
  if (name) q.set("n", name);
  return {
    title: name ? `${name} — تاني` : "تاني — Tany",
    manifest: `/api/manifest?${q.toString()}`,
    appleWebApp: { capable: true, title: name ?? "تاني", statusBarStyle: "black-translucent" },
    // The default share image speaks to shop owners; customers get the plain icon
    openGraph: { title: name ? `${name} — تاني` : "تاني — Tany", images: [{ url: "/icons/tany-icon-512.png", width: 512, height: 512 }] },
    robots: { index: false, follow: false },
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <CustomerCardPage slug={slug} />;
}
