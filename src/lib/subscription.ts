import type { Locale } from "./types";

const cairoDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

/** Calendar days in Cairo between now and the end of the subscription; 0 = ends today */
export function daysLeft(endIso: string, now: Date = new Date()) {
  return Math.round((Date.parse(cairoDate(new Date(endIso))) - Date.parse(cairoDate(now))) / 86_400_000);
}

export function endDateLabel(endIso: string, locale: Locale) {
  return new Date(endIso).toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Africa/Cairo",
  });
}

export function daysLeftLabel(days: number, locale: Locale) {
  if (locale !== "ar") return days <= 0 ? "ends today" : days === 1 ? "1 day left" : `${days} days left`;
  if (days <= 0) return "بيخلص النهارده";
  if (days === 1) return "باقي يوم واحد";
  if (days === 2) return "باقي يومين";
  return `باقي ${days} ${days <= 10 ? "أيام" : "يوم"}`;
}
