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

/** 2, 3 to 10, 11 and more: "يومين", "3 أيام", "12 يوم" */
function dayWord(n: number) {
  return n === 1 ? "يوم" : n === 2 ? "يومين" : n <= 10 ? `${n} أيام` : `${n} يوم`;
}

/** How long ago, by Cairo days: "النهارده" / "امبارح" / "من 3 أيام" / "من 4 شهور" */
export function describeAgo(iso: string, locale: Locale) {
  const ar = locale === "ar";
  const days = Math.round((Date.parse(cairoDay(new Date())) - Date.parse(cairoDay(iso))) / 86_400_000);
  if (days <= 0) return ar ? "النهارده" : "Today";
  if (days === 1) return ar ? "امبارح" : "Yesterday";
  if (days < 60) return ar ? `من ${dayWord(days)}` : `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return ar ? (months === 2 ? "من شهرين" : months <= 10 ? `من ${months} شهور` : `من ${months} شهر`) : `${months} months ago`;
  return ar ? "من أكتر من سنة" : "Over a year ago";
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
  return ar ? `كل ${dayWord(n)}` : `every ${n} days`;
}

/** "متأخر ساعتين" / "متأخر 3 أيام" since an expected moment */
export function describeLateness(expectedIso: string, locale: Locale) {
  const ar = locale === "ar";
  const mins = Math.max(0, Math.round((Date.now() - new Date(expectedIso).getTime()) / 60_000));
  if (mins < 60) return ar ? `متأخر ${mins} دقيقة` : `${mins} min late`;
  const hours = Math.round(mins / 60);
  if (hours < 24) {
    if (ar) return hours === 1 ? "متأخر ساعة" : hours === 2 ? "متأخر ساعتين" : hours <= 10 ? `متأخر ${hours} ساعات` : `متأخر ${hours} ساعة`;
    return `${hours} h late`;
  }
  const days = Math.round(hours / 24);
  if (ar) return `متأخر ${dayWord(days)}`;
  return `${days} days late`;
}

/** "6 م" / "6 PM", for a whole hour of the day */
export function formatHour(hour: number, locale: Locale) {
  const h = hour % 12 || 12;
  return locale === "ar" ? `${h} ${hour < 12 ? "ص" : "م"}` : `${h} ${hour < 12 ? "AM" : "PM"}`;
}

/** One, two, few, many: "زيارة", "زيارتين", "3 زيارات", "11 زيارة" */
export function visitWord(n: number, locale: Locale) {
  if (locale !== "ar") return n === 0 ? "no visits" : `${n} visit${n === 1 ? "" : "s"}`;
  if (n === 0) return "مفيش زيارات";
  if (n === 1) return "زيارة واحدة";
  if (n === 2) return "زيارتين";
  return n <= 10 ? `${n} زيارات` : `${n} زيارة`;
}

const dateOf = (day: string, locale: Locale, o: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { timeZone: "UTC", ...o });

/** Two YYYY-MM-DD days: "من ١٩ لـ ٢٥ ديسمبر" / "19 to 25 December" */
export function formatDayRange(from: string, to: string, locale: Locale) {
  const last = dateOf(to, locale, { day: "numeric", month: "long" });
  const first = dateOf(from, locale, from.slice(0, 7) === to.slice(0, 7) ? { day: "numeric" } : { day: "numeric", month: "long" });
  return locale === "ar" ? `من ${first} لـ ${last}` : `${first} to ${last}`;
}

/** "ديسمبر ٢٠٢٦" */
export function formatMonth(day: string, locale: Locale) {
  return dateOf(day, locale, { month: "long", year: "numeric" });
}
