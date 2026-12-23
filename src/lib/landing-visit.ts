import { isRunningStandalone } from "./use-install";

/** The landing page's sections from the top. The database keeps their place in this list: only add at the end of both. */
export const SECTIONS = ["top", "how", "shop", "rhythm", "price", "fit", "faq", "end"] as const;

export type Source = "facebook" | "instagram" | "tiktok" | "whatsapp" | "google" | "youtube" | "telegram" | "x" | "direct" | "other";

/** What stands after ?p= in the link of a post or an ad */
export const LINK_PARAM = "p";

// Names on the visitor's device. The last visit, and a mark on devices that are not visitors.
const VISIT_KEY = "walaa_visit";
const SKIP_KEY = "walaa_visit_skip";
/** Away for this long makes the next one a new visit */
const NEW_VISIT_MS = 30 * 60_000;
/** An open page says so this often; the database calls it gone after 50 seconds */
const BEAT_MS = 20_000;
/** A page left open and untouched stops counting as "here now" */
const IDLE_MS = 5 * 60_000;

const HOSTS: [RegExp, Source][] = [
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$|^com\.facebook\./, "facebook"],
  [/(^|\.)instagram\.com$|^com\.instagram\./, "instagram"],
  [/(^|\.)tiktok\.com$|^com\.(zhiliaoapp|ss\.android)\./, "tiktok"],
  [/(^|\.)(whatsapp\.com|wa\.me)$|^com\.whatsapp/, "whatsapp"],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$|^com\.google\.android\.youtube$/, "youtube"],
  [/(^|\.)(telegram\.org|t\.me)$|^org\.telegram\./, "telegram"],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$|^com\.twitter\./, "x"],
  [/(^|\.)google\.[a-z.]+$|^com\.google\./, "google"],
];
const NAMES: Record<string, Source> = {
  facebook: "facebook", fb: "facebook", instagram: "instagram", ig: "instagram", tiktok: "tiktok", whatsapp: "whatsapp",
  google: "google", youtube: "youtube", telegram: "telegram", twitter: "x", x: "x",
};

/** Where a visitor came from: the app they are inside, then the page before, then marks on the address. */
export function sourceOf({ referrer, userAgent, search, host }: { referrer: string; userAgent: string; search: string; host: string }): Source {
  if (/Instagram/i.test(userAgent)) return "instagram";
  if (/FBAN|FBAV|FB_IAB|MessengerForiOS/i.test(userAgent)) return "facebook";
  if (/musical_ly|BytedanceWebview|TikTok/i.test(userAgent)) return "tiktok";

  let from = "";
  try {
    from = new URL(referrer).hostname.toLowerCase();
  } catch {
    // No page before this one
  }
  if (from === host) from = "";
  for (const [test, source] of HOSTS) if (from && test.test(from)) return source;

  const q = new URLSearchParams(search);
  const named = NAMES[(q.get("utm_source") ?? "").toLowerCase()];
  if (named) return named;
  if (q.has("fbclid")) return "facebook";
  if (q.has("ttclid")) return "tiktok";
  if (q.has("gclid")) return "google";
  return from ? "other" : "direct";
}

interface Saved {
  visitor: string;
  visit: string;
  source: Source;
  link: string | null;
  at: number;
}

/** The same visit goes on unless they were away for long, or came again by another post's link. */
export function nextVisit(saved: Saved | null, arrival: { source: Source; link: string | null }, now: number, newId: () => string): Saved {
  const goesOn = saved && now - saved.at < NEW_VISIT_MS && (!arrival.link || arrival.link === saved.link);
  if (goesOn) return { ...saved, at: now };
  return { visitor: saved?.visitor ?? newId(), visit: newId(), ...arrival, at: now };
}

function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function read(): Saved | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(VISIT_KEY) ?? "null") as Saved | null;
    return v && v.visitor && v.visit ? v : null;
  } catch {
    return null;
  }
}

function keep(v: Saved) {
  try {
    window.localStorage.setItem(VISIT_KEY, JSON.stringify(v));
  } catch {
    // Storage is closed: this page load still counts as one visit
  }
}

/** This device belongs to the admin or a shop: its visits are not counted any more. */
export function skipThisDevice() {
  try {
    window.localStorage.setItem(SKIP_KEY, "1");
  } catch {
    // Nothing to do
  }
}

/** The visit that a sign-up on this device came from */
export function lastVisitId(): string | null {
  const v = read();
  return v && Date.now() - v.at < 24 * 3_600_000 ? v.visit : null;
}

function notAVisitor(url: string): boolean {
  if (navigator.webdriver || /bot|crawl|spider|slurp|preview|facebookexternalhit|lighthouse|headless/i.test(navigator.userAgent)) return true;
  if (isRunningStandalone()) return true;
  try {
    if (window.localStorage.getItem(`sb-${new URL(url).hostname.split(".")[0]}-auth-token`)) skipThisDevice();
    return window.localStorage.getItem(SKIP_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Count one visit to the landing page: how far they read (elements with data-section) and what
 * they press (elements with data-press). Never slows the page and never throws. Returns a stop function.
 */
export function watchVisit(root: HTMLElement): () => void {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || url.includes("YOUR_WALAA_PROJECT_REF") || notAVisitor(url)) return () => {};

  const arrival = {
    source: sourceOf({ referrer: document.referrer, userAgent: navigator.userAgent, search: window.location.search, host: window.location.hostname }),
    link: new URLSearchParams(window.location.search).get(LINK_PARAM)?.toLowerCase().slice(0, 12) || null,
  };
  let visit = nextVisit(read(), arrival, Date.now(), newId);
  let at = 0;
  let reached = 0;
  let clicks = new Set<string>();
  let here = false;
  let touched = Date.now();
  let soon = 0;

  const look = () => {
    at = 0;
    for (const el of root.querySelectorAll<HTMLElement>("[data-section]")) {
      const i = SECTIONS.indexOf(el.dataset.section as (typeof SECTIONS)[number]);
      // A section counts once its top passes the middle of the screen
      if (el.getBoundingClientRect().top < window.innerHeight / 2) at = Math.max(at, i);
    }
    reached = Math.max(reached, at);
  };

  const send = (gone = false) => {
    window.clearTimeout(soon);
    soon = 0;
    const now = Date.now();
    if (now - visit.at >= NEW_VISIT_MS) {
      // The page stayed open in the background for long: this is a new visit
      visit = nextVisit(visit, { source: visit.source, link: visit.link }, now, newId);
      clicks = new Set();
      reached = at;
    }
    visit.at = now;
    keep(visit);
    here = !gone;
    void fetch(`${url}/rest/v1/rpc/public_start_ping`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: key, authorization: `Bearer ${key}` },
      body: JSON.stringify({
        p_visit: visit.visit, p_visitor: visit.visitor, p_source: visit.source, p_link: visit.link,
        p_reached: reached, p_at: at, p_clicks: [...clicks], p_gone: gone,
      }),
      // Goes out even while the page is closing
      keepalive: true,
    }).catch(() => {});
  };

  const onScroll = () => {
    touched = Date.now();
    if (!soon) {
      soon = window.setTimeout(() => {
        soon = 0;
        const before = at;
        look();
        if (at !== before || !here) send();
      }, 800);
    }
  };
  const onPress = (e: MouseEvent) => {
    touched = Date.now();
    const name = (e.target as Element | null)?.closest?.<HTMLElement>("[data-press]")?.dataset.press;
    if (name) {
      clicks.add(name);
      send();
    }
  };
  const onShow = () => {
    if (document.visibilityState === "visible") {
      touched = Date.now();
      look();
      send();
    } else if (here) send(true);
  };
  // Opening another page doesn't always hide this one first
  const onLeave = () => {
    if (here) send(true);
  };
  const beat = window.setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - touched < IDLE_MS) send();
  }, BEAT_MS);

  if (document.visibilityState === "visible") onShow();
  window.addEventListener("scroll", onScroll, { passive: true });
  root.addEventListener("click", onPress, true);
  document.addEventListener("visibilitychange", onShow);
  window.addEventListener("pagehide", onLeave);
  return () => {
    window.clearInterval(beat);
    window.clearTimeout(soon);
    window.removeEventListener("scroll", onScroll);
    root.removeEventListener("click", onPress, true);
    document.removeEventListener("visibilitychange", onShow);
    window.removeEventListener("pagehide", onLeave);
    onLeave();
  };
}
