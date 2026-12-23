import { CATEGORY_PRESETS } from "./domain";
import type { Business, Locale } from "./types";

/**
 * The owner writes a name or a gift in the language they use. The other language follows,
 * unless they wrote something of their own there: otherwise some customers would still
 * read the old gift.
 */
export function inBothLanguages(
  typed: string,
  locale: Locale,
  before: { ar: string; en: string },
  presets: string[] = [],
): { ar: string; en: string } {
  const text = typed.trim();
  const mine = locale === "ar" ? before.ar : before.en;
  const other = (locale === "ar" ? before.en : before.ar).trim();
  const follows = !other || other === mine.trim() || presets.includes(other);
  const kept = follows ? text : other;
  return locale === "ar" ? { ar: text, en: kept } : { ar: kept, en: text };
}

/** Gifts a shop was given when it signed up, not written by its owner */
export function presetGifts(): string[] {
  return [
    ...Object.values(CATEGORY_PRESETS).flatMap((p) => [p.rewardTitleEn, p.rewardTitleAr]),
    // The database's own list
    "Free Coffee", "Free Full Wash", "Free Main Dish", "Free Treatment", "Free Haircut",
    "قهوة مختصة مجانية", "غسلة كاملة مجانية", "وجبة رئيسية مجانية", "جلسة عناية مجانية", "حلاقة مجانية",
  ];
}

export function giftPatch(typed: string, locale: Locale, b: Business): Pick<Business, "rewardTitle" | "rewardTitleAr"> {
  const both = inBothLanguages(typed, locale, { ar: b.rewardTitleAr, en: b.rewardTitle }, presetGifts());
  return { rewardTitle: both.en, rewardTitleAr: both.ar };
}

export const WEEKDAYS: Record<Locale, string[]> = {
  ar: ["الحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

/** What customers read about the two-stamp day */
export function doubleDayText(day: number, locale: Locale, now: Date = new Date()): string {
  const today = new Date(now.toLocaleString("en-US", { timeZone: "Africa/Cairo" })).getDay();
  if (today === day) return locale === "ar" ? "النهارده الزيارة بختمين" : "Two stamps per visit today";
  return locale === "ar" ? `يوم ${WEEKDAYS.ar[day]} الزيارة بختمين` : `Two stamps per visit on ${WEEKDAYS.en[day]}`;
}
