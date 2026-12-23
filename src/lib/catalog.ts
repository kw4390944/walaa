import { stampWord } from "./counter-text";
import type { Branch, Business, FeatureFlags, FeatureKey, ShopGift, ShopService } from "./types";

export const FEATURE_KEYS: FeatureKey[] = ["menu", "service_stamps", "staff", "reminders"];

/** Everything on: demo mode and the safe default before the server answers */
export const ALL_FEATURES: FeatureFlags = { menu: true, service_stamps: false, staff: true, reminders: true };

export const FEATURE_LABELS: Record<FeatureKey, { ar: string; en: string; hintAr: string; hintEn: string }> = {
  menu: {
    ar: "المنيو",
    en: "Menu",
    hintAr: "قائمة خدماتك وأسعارك تظهر للزباين على صفحة المحل وكارتهم",
    hintEn: "Your services and prices show on the shop page and the customer's card",
  },
  service_stamps: {
    ar: "أختام حسب الخدمة",
    en: "Stamps per service",
    hintAr: "كل خدمة ليها عدد أختام، والزبون يختار هديته من قائمة هدايا بالأختام",
    hintEn: "Each service earns its own stamps; customers pick a gift priced in stamps",
  },
  staff: {
    ar: "حسابات الموظفين",
    en: "Staff accounts",
    hintAr: "كل موظف يدخل بإيميله وكلمة مرور وصلاحياته",
    hintEn: "Each staff member signs in with their own email and permissions",
  },
  reminders: {
    ar: "التنبيهات",
    en: "Reminders",
    hintAr: "تذكير الزباين اللي غابوا بإشعار أو واتساب",
    hintEn: "Remind customers who stopped coming, by notification or WhatsApp",
  },
};

export function parseFeatures(raw: unknown, fallback: FeatureFlags = ALL_FEATURES): FeatureFlags {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...fallback };
  for (const k of FEATURE_KEYS) if (k in src) out[k] = Boolean(src[k]);
  return out;
}

export function parseServices(raw: unknown): ShopService[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r: Record<string, unknown>) => ({
    id: String(r.id),
    name: String(r.name ?? ""),
    section: r.section ? String(r.section) : null,
    description: r.description ? String(r.description) : null,
    price: r.price === null || r.price === undefined || r.price === "" ? null : Number(r.price),
    stamps: Number(r.stamps ?? 1),
    showInMenu: r.showInMenu === undefined ? true : Boolean(r.showInMenu),
  }));
}

export function parseGifts(raw: unknown): ShopGift[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r: Record<string, unknown>) => ({ id: String(r.id), title: String(r.title ?? ""), cost: Number(r.cost ?? 1) }))
    .sort((a, b) => a.cost - b.cost);
}

/** Gifts the balance already covers, cheapest first */
export function affordableGifts(gifts: ShopGift[] | undefined, balance: number): ShopGift[] {
  return (gifts ?? []).filter((g) => g.cost <= balance).sort((a, b) => a.cost - b.cost);
}

/** The cheapest gift still out of reach */
export function nextGift(gifts: ShopGift[] | undefined, balance: number): ShopGift | null {
  return (gifts ?? []).filter((g) => g.cost > balance).sort((a, b) => a.cost - b.cost)[0] ?? null;
}

/** Menu grouped by section, keeping the owner's order */
export function groupBySection(items: ShopService[]): { section: string | null; items: ShopService[] }[] {
  const groups: { section: string | null; items: ShopService[] }[] = [];
  for (const it of items) {
    const key = it.section?.trim() || null;
    let g = groups.find((x) => x.section === key);
    if (!g) {
      g = { section: key, items: [] };
      groups.push(g);
    }
    g.items.push(it);
  }
  return groups;
}

export function formatPrice(price: number | null, locale: "ar" | "en"): string | null {
  if (price === null || Number.isNaN(price)) return null;
  const n = new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-US", { maximumFractionDigits: 2 }).format(price);
  return locale === "ar" ? `${n} ج.م` : `EGP ${n}`;
}

/** The menu/gift fields the public shop payload carries (walaa_public_extras) */
/** Only a picture the app made itself is ever shown as a logo */
export function logoFrom(v: unknown): string | null {
  return typeof v === "string" && /^data:image\/(webp|png|jpeg);base64,/.test(v) ? v : null;
}

export function parsePublicExtras(b: Record<string, unknown>): {
  stampMode: "visit" | "service";
  menu: ShopService[];
  gifts: ShopGift[];
  oldSlugs: string[];
  takesCards: boolean;
  phone: string | null;
  mapUrl: string | null;
  openingHours: string | null;
  openingHoursAr: string | null;
  googleReviewUrl: string | null;
  referralEnabled: boolean;
  logoUrl: string | null;
  doubleStampDay: number | null;
  branches: Branch[];
} {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  // These become links on the customer's page: web addresses only
  const link = (v: unknown) => (/^https?:\/\//i.test(text(v) ?? "") ? text(v) : null);
  return {
    phone: text(b.phone),
    mapUrl: link(b.mapUrl),
    openingHours: text(b.openingHours),
    openingHoursAr: text(b.openingHoursAr),
    googleReviewUrl: link(b.googleReviewUrl),
    logoUrl: logoFrom(b.logoUrl),
    doubleStampDay: typeof b.doubleStampDay === "number" ? b.doubleStampDay : null,
    branches: (Array.isArray(b.branches) ? (b.branches as Record<string, unknown>[]) : []).map((x) => ({
      id: String(x.id),
      name: String(x.name ?? ""),
      main: x.main === true,
      phone: text(x.phone),
      mapUrl: link(x.mapUrl),
    })),
    // A stopped shop takes no friends
    referralEnabled: b.referralEnabled === true && b.active !== false,
    oldSlugs: Array.isArray(b.oldSlugs) ? b.oldSlugs.map(String) : [],
    takesCards: b.takesCards !== false && b.active !== false,
    stampMode: b.stampMode === "service" ? "service" : "visit",
    menu: parseServices(b.menu),
    gifts: parseGifts(b.gifts),
  };
}

/** What is left before the gift: "باقي زيارة واحدة", "باقي زيارتين", "باقي 5 زيارات", "باقي 11 زيارة" */
export function visitsLeft(n: number, locale: "ar" | "en"): string {
  if (locale !== "ar") return `${n} visit${n === 1 ? "" : "s"} left`;
  if (n === 1) return "باقي زيارة واحدة";
  if (n === 2) return "باقي زيارتين";
  return n >= 3 && n <= 10 ? `باقي ${n} زيارات` : `باقي ${n} زيارة`;
}

export function stampsLeft(n: number, locale: "ar" | "en"): string {
  return locale === "ar" ? `باقي ${n === 1 ? "ختم واحد" : stampWord(n, locale)}` : `${stampWord(n, locale)} left`;
}

/** "3 / 6" in visit mode, "14 stamps" in stamps-per-service mode */
export function progressLabel(business: Business, stamps: number, locale: "ar" | "en"): string {
  if (business.stampMode === "service") return locale === "ar" ? `${stamps} ختم` : `${stamps} stamp${stamps === 1 ? "" : "s"}`;
  return locale === "ar" ? `${stamps} من ${business.stampsRequired}` : `${stamps} / ${business.stampsRequired}`;
}

/** One-line summary of the program: "6 visits = Free haircut" or "Gifts from 10 stamps" */
export function programSummary(business: Business, locale: "ar" | "en", visitsWord: string): string {
  if (business.stampMode === "service") {
    const g = (business.gifts ?? [])[0];
    if (!g) return locale === "ar" ? "أختام حسب الخدمة" : "Stamps per service";
    return locale === "ar" ? `هدايا من ${g.cost} ختم · ${g.title}` : `Gifts from ${g.cost} stamps · ${g.title}`;
  }
  const reward = locale === "ar" ? business.rewardTitleAr : business.rewardTitle;
  return `${business.stampsRequired} ${visitsWord} = ${reward}`;
}
