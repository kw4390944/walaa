import type { Locale } from "./types";

const TZ = "Africa/Cairo";

/** "3:14 م" / "3:14 PM" in Cairo time */
export function formatTime(iso: string, locale: Locale) {
  return new Date(iso).toLocaleTimeString(locale === "ar" ? "ar-EG" : "en-GB", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: TZ,
  });
}

/** Minutes after midnight → "3:00 م" */
export function formatMinuteOfDay(minute: number, locale: Locale) {
  const d = new Date(Date.UTC(2020, 0, 1, Math.floor(minute / 60), minute % 60));
  return d.toLocaleTimeString(locale === "ar" ? "ar-EG" : "en-GB", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  });
}

/** YYYY-MM-DD of a moment in Cairo */
export function cairoDay(date: Date | string) {
  return new Date(date).toLocaleDateString("en-CA", { timeZone: TZ });
}

/** "النهارده" / "امبارح" / "الإثنين ١٥ ديسمبر" */
export function formatDayLabel(iso: string, locale: Locale) {
  const day = cairoDay(iso);
  const today = cairoDay(new Date());
  const yesterday = cairoDay(new Date(Date.now() - 86_400_000));
  if (day === today) return locale === "ar" ? "النهارده" : "Today";
  if (day === yesterday) return locale === "ar" ? "امبارح" : "Yesterday";
  return new Date(iso).toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: TZ,
  });
}

/** "النهارده 3:14 م" */
export function formatDayTime(iso: string, locale: Locale) {
  return `${formatDayLabel(iso, locale)} ${formatTime(iso, locale)}`;
}

/** "كل يوم" / "كل أسبوع" / "كل 3 أيام" */
export function describeGap(days: number | null, locale: Locale) {
  if (days == null) return "";
  const ar = locale === "ar";
  const n = Math.max(1, Math.round(days));
  if (n === 1) return ar ? "كل يوم" : "every day";
  if (n === 7) return ar ? "كل أسبوع" : "every week";
  if (n === 14) return ar ? "كل أسبوعين" : "every 2 weeks";
  if (n >= 28 && n <= 31) return ar ? "كل شهر" : "every month";
  if (n === 2) return ar ? "كل يومين" : "every 2 days";
  return ar ? `كل ${n} أيام` : `every ${n} days`;
}

/** "متأخر ساعتين" / "متأخر 3 أيام" since an expected moment */
export function describeLateness(expectedIso: string, locale: Locale) {
  const ar = locale === "ar";
  const mins = Math.max(0, Math.round((Date.now() - new Date(expectedIso).getTime()) / 60_000));
  if (mins < 60) return ar ? `متأخر ${mins} دقيقة` : `${mins} min late`;
  const hours = Math.round(mins / 60);
  if (hours < 24) {
    if (ar) return hours === 1 ? "متأخر ساعة" : hours === 2 ? "متأخر ساعتين" : `متأخر ${hours} ساعات`;
    return `${hours} h late`;
  }
  const days = Math.round(hours / 24);
  if (ar) return days === 1 ? "متأخر يوم" : days === 2 ? "متأخر يومين" : `متأخر ${days} أيام`;
  return `${days} days late`;
}
