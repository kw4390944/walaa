import { LINK_PARAM, SECTIONS, type Source } from "./landing-visit";
import { START_COPY } from "../app/start/copy";

type Pair = { ar: string; en: string };
const pick = (p: Pair, ar: boolean) => (ar ? p.ar : p.en);

const SOURCES: Record<Source, Pair> = {
  facebook: { ar: "فيسبوك", en: "Facebook" },
  instagram: { ar: "إنستجرام", en: "Instagram" },
  tiktok: { ar: "تيك توك", en: "TikTok" },
  whatsapp: { ar: "واتساب", en: "WhatsApp" },
  google: { ar: "جوجل", en: "Google" },
  youtube: { ar: "يوتيوب", en: "YouTube" },
  telegram: { ar: "تليجرام", en: "Telegram" },
  x: { ar: "إكس (تويتر)", en: "X (Twitter)" },
  direct: { ar: "فتح الرابط على طول", en: "Opened the link directly" },
  other: { ar: "موقع تاني", en: "Another site" },
};
export const sourceText = (s: Source, ar: boolean) => pick(SOURCES[s] ?? SOURCES.other, ar);

const PLACES: Record<(typeof SECTIONS)[number], Pair> = {
  top: { ar: "أول الصفحة", en: "Top of the page" },
  how: { ar: "بيشتغل إزاي؟", en: "How it works" },
  shop: { ar: "في محلك", en: "In your shop" },
  rhythm: { ar: "بنفكّر الزبون في وقته", en: "Reminders on time" },
  price: { ar: "السعر", en: "Price" },
  fit: { ar: "هنقدر نساعدك لو", en: "We can help you if" },
  faq: { ar: "الأسئلة", en: "Questions" },
  end: { ar: "آخر الصفحة", en: "End of the page" },
};
export const placeText = (section: number, ar: boolean) => pick(PLACES[SECTIONS[section] ?? "top"], ar);

const PRESSES: Record<string, Pair> = {
  "whatsapp-top": { ar: "واتساب: الزرار اللي فوق", en: "WhatsApp: top button" },
  "whatsapp-price": { ar: "واتساب: عند السعر", en: "WhatsApp: at the price" },
  "whatsapp-end": { ar: "واتساب: آخر الصفحة", en: "WhatsApp: end of the page" },
  "whatsapp-float": { ar: "واتساب: الزرار الأخضر العايم", en: "WhatsApp: floating green button" },
  signup: { ar: "سجّل محلك بنفسك", en: "Register your shop" },
  signin: { ar: "دخول", en: "Sign in" },
  customer: { ar: "معاك كارت في محل؟", en: "Have a card?" },
  lang: { ar: "غيّر اللغة", en: "Changed the language" },
  "demo-stamp": { ar: "جرّب يختم الكارت", en: "Tried stamping the card" },
};
/** What a press on the landing page was; null for a name this page doesn't know. */
export function pressText(key: string, ar: boolean): string | null {
  if (PRESSES[key]) return pick(PRESSES[key], ar);
  const copy = START_COPY[ar ? "ar" : "en"];
  const [kind, name] = [key.slice(0, key.indexOf("-")), key.slice(key.indexOf("-") + 1)];
  if (kind === "demo" && name in copy.demo.types) {
    const type = copy.demo.types[name as keyof typeof copy.demo.types];
    return ar ? `اختار "${type}"` : `Picked "${type}"`;
  }
  if (kind === "faq") return copy.faq.items[Number(name) - 1]?.q ?? null;
  return null;
}

/** 1, 2, 3 to 10, 11 and more: "واحد", "اتنين", "3 أشخاص", "12 شخص" */
export function personWord(n: number, ar: boolean): string {
  if (!ar) return n === 1 ? "1 person" : `${n} people`;
  if (n === 0) return "محدش";
  if (n === 1) return "واحد";
  if (n === 2) return "اتنين";
  return n <= 10 ? `${n} أشخاص` : `${n} شخص`;
}

/** How long someone has been on the page: "لسه داخل" / "من دقيقتين" */
export function sinceText(iso: string, ar: boolean, now = Date.now()): string {
  const n = Math.floor((now - Date.parse(iso)) / 60_000);
  if (n < 1) return ar ? "لسه داخل" : "Just arrived";
  if (!ar) return `${n} min`;
  return n === 1 ? "من دقيقة" : n === 2 ? "من دقيقتين" : n <= 10 ? `من ${n} دقايق` : `من ${n} دقيقة`;
}

export const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
/** A few out of many is not 0% */
export const shareText = (n: number, of: number) => (n > 0 && share(n, of) === 0 ? "<1%" : `${share(n, of)}%`);

export const postLink = (origin: string, code: string) => `${origin}/?${LINK_PARAM}=${code}`;
