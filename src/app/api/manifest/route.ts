import { NextResponse, type NextRequest } from "next/server";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOKEN_RE = /^[0-9a-f]{32}$/i;

/**
 * Per-card Web App Manifest. The card page points <link rel="manifest"> here so that
 * installing the app from a card opens that exact card (with its token) every time.
 */
export function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug") ?? "";
  const token = req.nextUrl.searchParams.get("t") ?? "";
  const rawName = (req.nextUrl.searchParams.get("n") ?? "").replace(/[\u0000-\u001f<>]/g, "").trim();

  if (!SLUG_RE.test(slug) || slug.length > 80) {
    return NextResponse.json({ error: "invalid slug" }, { status: 400 });
  }

  const startUrl = TOKEN_RE.test(token) ? `/card/${slug}?t=${token.toLowerCase()}&source=pwa` : `/card/${slug}?source=pwa`;
  const name = rawName ? `${rawName.slice(0, 40)} — ولاء` : "ولاء — Walaa";
  const shortName = rawName ? rawName.slice(0, 12) : "ولاء";

  const manifest = {
    id: `/card/${slug}`,
    name,
    short_name: shortName,
    description: "بطاقة الولاء الخاصة بك",
    start_url: startUrl,
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    dir: "rtl",
    lang: "ar",
    background_color: "#141416",
    theme_color: "#141416",
    icons: [
      { src: "/icons/walaa-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/walaa-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/walaa-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };

  return new NextResponse(JSON.stringify(manifest), {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
      "Referrer-Policy": "no-referrer",
    },
  });
}
