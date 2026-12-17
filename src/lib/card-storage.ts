/**
 * Customer card persistence on the device.
 *
 * A customer's card is identified only by its opaque 128-bit qr_token. We keep it in
 * localStorage, and ALSO in the card page URL (?t=…) so that:
 *  - iOS "Add to Home Screen" (which gets its own, empty storage) opens the right card;
 *  - the shop can WhatsApp a customer their card link to restore it on a new phone.
 */

const TOKEN_KEY = (slug: string) => `walaa_card_token_${slug}`;
const CACHE_KEY = (slug: string) => `walaa_card_cache_${slug}`;
const LAST_CARD_KEY = "walaa_last_card";

export const CARD_TOKEN_RE = /^[0-9a-f]{32}$/i;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode / quota: the URL still carries the token
  }
}

function safeRemove(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function getSavedCardToken(slug: string): string | null {
  const v = safeGet(TOKEN_KEY(slug));
  return v && CARD_TOKEN_RE.test(v) ? v : null;
}

export function saveCardToken(slug: string, token: string) {
  if (!SLUG_RE.test(slug) || !CARD_TOKEN_RE.test(token)) return;
  safeSet(TOKEN_KEY(slug), token);
  safeSet(LAST_CARD_KEY, JSON.stringify({ slug, token }));
}

/** Only call when the server confirmed the card no longer exists. */
export function forgetCard(slug: string) {
  safeRemove(TOKEN_KEY(slug));
  safeRemove(CACHE_KEY(slug));
  const last = getLastCard();
  if (last?.slug === slug) safeRemove(LAST_CARD_KEY);
}

export function getLastCard(): { slug: string; token: string } | null {
  const raw = safeGet(LAST_CARD_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { slug?: string; token?: string };
    if (parsed.slug && parsed.token && SLUG_RE.test(parsed.slug) && CARD_TOKEN_RE.test(parsed.token)) {
      return { slug: parsed.slug, token: parsed.token };
    }
  } catch {
    // ignore
  }
  return null;
}

export function cardPath(slug: string, token: string) {
  return `/card/${slug}?t=${token}`;
}

export interface CachedCard {
  business: Record<string, unknown>;
  card: Record<string, unknown>;
  savedAt: string;
}

export function getCachedCard(slug: string): CachedCard | null {
  const raw = safeGet(CACHE_KEY(slug));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CachedCard;
    return parsed && parsed.business && parsed.card ? parsed : null;
  } catch {
    return null;
  }
}

export function cacheCard(slug: string, business: Record<string, unknown>, card: Record<string, unknown>) {
  safeSet(CACHE_KEY(slug), JSON.stringify({ business, card, savedAt: new Date().toISOString() }));
}

/**
 * Point the page's <link rel="manifest"> at a manifest whose start_url is this card,
 * so "Add to Home Screen" / "Install app" opens straight into it.
 */
export function applyCardManifest(slug: string, token: string | null, shopName: string | null) {
  if (typeof document === "undefined") return;
  const params = new URLSearchParams({ slug });
  if (token) params.set("t", token);
  if (shopName) params.set("n", shopName.slice(0, 40));
  const href = `/api/manifest?${params.toString()}`;
  // Next.js may render the manifest link more than once (head + streamed body): update every copy
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="manifest"]'));
  if (links.length === 0) {
    const link = document.createElement("link");
    link.rel = "manifest";
    document.head.appendChild(link);
    links.push(link);
  }
  for (const link of links) {
    if (link.getAttribute("href") !== href) link.setAttribute("href", href);
  }

  let appleTitle = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (shopName) {
    if (!appleTitle) {
      appleTitle = document.createElement("meta");
      appleTitle.name = "apple-mobile-web-app-title";
      document.head.appendChild(appleTitle);
    }
    appleTitle.content = shopName.slice(0, 30);
  }
}
