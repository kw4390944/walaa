import type { AdminShop, LogEntry, PayMethod, Payment, PayStatus, ShopStatus, Stage, StoryEvent } from "./api/admin";
import { FEATURE_LABELS } from "./catalog";
import { normalizeEgyptPhone } from "./domain";
import { daysLeft } from "./subscription";
import { cairoDay } from "./time-format";
import type { FeatureKey, Locale } from "./types";

type Pair = { ar: string; en: string };

export const STATUS: Record<ShopStatus, Pair & { ink: string; soft: string }> = {
  active: { ar: "شغّال", en: "Active", ink: "var(--positive)", soft: "var(--positive-soft)" },
  ending: { ar: "قرب يخلص", en: "Ending soon", ink: "var(--warning)", soft: "var(--warning-soft)" },
  expired: { ar: "منتهي", en: "Ended", ink: "var(--danger)", soft: "var(--danger-soft)" },
  suspended: { ar: "موقوف", en: "Stopped", ink: "var(--ink-secondary)", soft: "var(--bg-hover)" },
  new: { ar: "جديد", en: "New", ink: "var(--tile-lavender-ink)", soft: "var(--tile-lavender)" },
};

/** The five steps of following somebody up, in order */
export const STAGES: Record<Stage, Pair> = {
  new: { ar: "جديد", en: "New" },
  contacted: { ar: "كلّمته", en: "Contacted" },
  waiting: { ar: "مستني رد", en: "Waiting" },
  subscribed: { ar: "اشترك", en: "Subscribed" },
  not_interested: { ar: "مش مهتم", en: "Not interested" },
};

export const METHODS: Record<PayMethod, Pair> = {
  instapay: { ar: "InstaPay", en: "InstaPay" },
  vodafone_cash: { ar: "فودافون كاش", en: "Vodafone Cash" },
  cash: { ar: "كاش", en: "Cash" },
  other: { ar: "طريقة تانية", en: "Other" },
};

export const PAY_STATUS: Record<PayStatus, Pair> = {
  paid: { ar: "دفع", en: "Paid" },
  owed: { ar: "لسه عليه", en: "Owes it" },
  free: { ar: "مجاني", en: "Free" },
};

export function methodLabel(p: Pick<Payment, "status" | "method">, ar: boolean): string {
  if (p.status !== "paid") return PAY_STATUS[p.status][ar ? "ar" : "en"];
  const m = p.method && p.method !== "free" ? METHODS[p.method] : null;
  return m ? m[ar ? "ar" : "en"] : "";
}

export const pounds = (n: number, ar: boolean) => `${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${ar ? "جنيه" : "EGP"}`;

/** "25 يناير 2027" in Cairo */
export function day(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleDateString(ar ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Cairo" });
}

export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A day to call somebody: "النهارده", "بكره", "الخميس 25 ديسمبر", or how late it is */
export function followDay(date: string, ar: boolean, today = cairoDay(new Date())): string {
  const n = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  if (n === 0) return ar ? "النهارده" : "Today";
  if (n === 1) return ar ? "بكره" : "Tomorrow";
  if (n === -1) return ar ? "كان امبارح" : "Was yesterday";
  if (n < 0) return ar ? `فات عليه ${dayCount(-n, ar)}` : `${dayCount(-n, ar)} late`;
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(ar ? "ar-EG-u-nu-latn" : "en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

/** "2027-01" → "يناير" */
export const monthName = (month: string, ar: boolean) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString(ar ? "ar-EG" : "en-GB", { month: "long", timeZone: "UTC" });

export function dayCount(n: number, ar: boolean): string {
  if (!ar) return n === 1 ? "1 day" : `${n} days`;
  return n === 1 ? "يوم" : n === 2 ? "يومين" : n % 100 >= 3 && n % 100 <= 10 ? `${n} أيام` : `${n} يوم`;
}

export function shopCount(n: number, ar: boolean): string {
  if (!ar) return n === 1 ? "1 shop" : `${n} shops`;
  return n === 1 ? "محل واحد" : n === 2 ? "محلين" : n % 100 >= 3 && n % 100 <= 10 ? `${n} محلات` : `${n} محل`;
}

export function monthCount(n: number, ar: boolean): string {
  if (n === 12) return ar ? "سنة" : "1 year";
  if (!ar) return n === 1 ? "1 month" : `${n} months`;
  return n === 1 ? "شهر" : n === 2 ? "شهرين" : n <= 10 ? `${n} شهور` : `${n} شهر`;
}

/** A renewal's length the way people say it. Months are kept as days, so 89 to 92 days read as three months. */
export function lengthOf(days: number, ar: boolean): string {
  if (days >= 365 && days <= 366) return monthCount(12, ar);
  const months = Math.round(days / 30.44);
  if (months >= 1 && months < 12 && days >= months * 30 - 2 && days <= months * 31) return monthCount(months, ar);
  return dayCount(days, ar);
}

/** One line about where a shop's subscription stands */
export function standing(s: AdminShop, ar: boolean): string {
  switch (s.status) {
    case "new":
      return ar ? "لسه مابدأش" : "Not started yet";
    case "suspended":
      return s.suspendedDays > 0 ? (ar ? `باقيله ${dayCount(s.suspendedDays, ar)} محفوظين` : `${dayCount(s.suspendedDays, ar)} kept`) : ar ? "موقوف" : "Stopped";
    case "expired":
      return ar ? `خلص يوم ${day(s.accessExpiresAt!, ar)}` : `Ended ${day(s.accessExpiresAt!, ar)}`;
    default: {
      const left = daysLeft(s.accessExpiresAt!);
      return left <= 0 ? (ar ? "بيخلص النهارده" : "Ends today") : ar ? `باقي ${dayCount(left, ar)}` : `${dayCount(left, ar)} left`;
    }
  }
}

/** The day the admin chose to call this shop has come */
export const isDue = (s: Pick<AdminShop, "followUpOn">, today = cairoDay(new Date())) => Boolean(s.followUpOn && s.followUpOn <= today);

/** Who to talk to now: new, ending or ended shops, without the ones already called or not continuing */
export function needsFollowUp(s: AdminShop, today = cairoDay(new Date())): boolean {
  return ["new", "ending", "expired"].includes(s.status) && s.stage !== "not_interested" && !(s.snoozedUntil && s.snoozedUntil > today);
}

/** The new last moment, worked out the way the database does it (months in UTC, the day kept inside the month). */
export function newEnd(s: Pick<AdminShop, "accessExpiresAt" | "suspendedSeconds" | "status">, months: number, days: number, now = new Date()): Date {
  const running = s.accessExpiresAt && new Date(s.accessExpiresAt) > now;
  const base = running ? new Date(s.accessExpiresAt!) : new Date(now.getTime() + (s.status === "suspended" ? s.suspendedSeconds * 1000 : 0));
  const end = new Date(base);
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(base.getUTCDate(), last) + days);
  return end;
}

const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

/** Letters and digits as typed or stored, so "ا" finds "أ" and "٠١٠" finds "010" */
export function searchable(s: string): string {
  return digits(s)
    .toLowerCase()
    .replace(/[\u064b-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchesSearch(s: AdminShop, query: string): boolean {
  const q = searchable(query);
  if (!q) return true;
  if (searchable(`${s.shopName} ${s.ownerName} ${s.email}`).includes(q)) return true;
  const number = q.replace(/\D/g, "").replace(/^(0020|20|0)(?=1)/, "");
  return number.length >= 3 && !/[^\d\s+()-]/.test(q) && digits(s.phoneWa ?? "").replace(/\D/g, "").includes(number);
}

/** The digits of a sign-in code, however they were typed */
export const readCode = (text: string) => digits(text).replace(/\D/g, "").slice(0, 6);

export function readAmount(text: string): number | null {
  const clean = digits(text).replace(/[,\s٬]/g, "").replace("٫", ".");
  const n = Number(clean);
  return clean && /^\d+(\.\d{1,2})?$/.test(clean) && n > 0 && n <= 1_000_000 ? n : null;
}

export function waLink(phone: string, text: string): string {
  const local = normalizeEgyptPhone(phone);
  return `https://wa.me/${(local ?? digits(phone)).replace(/\D/g, "").replace(/^0+/, "")}?text=${encodeURIComponent(text)}`;
}

export const helloText = (ar: boolean) => (ar ? "صباح الخير\nمعاك تاني." : "Good morning\nThis is Tany.");

/** The message after a renewal, for the owner's WhatsApp. Nothing about money when it was free. */
export function receiptText(p: Payment, ar: boolean): string {
  const lines = ar
    ? [
        "صباح الخير",
        p.status === "paid" ? `استلمنا دفعة "${p.shopName}" في تاني.` : `اشتراك "${p.shopName}" في تاني اتجدد.`,
        "",
        p.status === "free" ? "" : `${p.status === "paid" ? "المبلغ" : "المطلوب"}: ${pounds(p.amount ?? 0, ar)}${p.status === "paid" ? ` (${methodLabel(p, ar)})` : ""}`,
        p.status === "paid" && p.ref ? `رقم العملية: ${p.ref}` : "",
        `المدة: ${lengthOf(p.days, ar)}`,
        `الاشتراك لحد: ${day(p.expiresAt, ar)}`,
        "",
        "شكرًا ليك!",
      ]
    : [
        "Good morning",
        p.status === "paid" ? `We received the payment for "${p.shopName}" on Tany.` : `The Tany subscription of "${p.shopName}" is renewed.`,
        "",
        p.status === "free" ? "" : `${p.status === "paid" ? "Amount" : "To pay"}: ${pounds(p.amount ?? 0, ar)}${p.status === "paid" ? ` (${methodLabel(p, ar)})` : ""}`,
        p.status === "paid" && p.ref ? `Reference: ${p.ref}` : "",
        `Length: ${lengthOf(p.days, ar)}`,
        `Active until: ${day(p.expiresAt, ar)}`,
        "",
        "Thank you!",
      ];
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

export function activeText(s: AdminShop, ar: boolean): string {
  return ar
    ? `صباح الخير\nاشتراك "${s.shopName}" في تاني شغّال لحد ${day(s.accessExpiresAt!, ar)}. تقدر تدخل دلوقتي.`
    : `Good morning\nThe Tany subscription of "${s.shopName}" is active until ${day(s.accessExpiresAt!, ar)}. You can sign in now.`;
}

export function adminError(code: string, ar: boolean): string {
  const text: Record<string, Pair> = {
    NETWORK: { ar: "مفيش نت، جرّب تاني", en: "No connection, try again" },
    FORBIDDEN: { ar: "ادخل بحسابك من الأول", en: "Sign in again" },
    NOT_AUTHENTICATED: { ar: "ادخل بحسابك من الأول", en: "Sign in again" },
    AMOUNT_REQUIRED: { ar: "اكتب المبلغ", en: "Enter the amount" },
    METHOD_REQUIRED: { ar: "اختار دفع إزاي", en: "Choose how they paid" },
    STATUS_REQUIRED: { ar: "اختار دفع ولا لأ", en: "Choose if they paid" },
    BAD_IMAGE: { ar: "الصورة دي مش نافعة، جرّب غيرها", en: "This picture doesn't work, try another" },
    DATE_IN_FUTURE: { ar: "التاريخ لسه ماجاش", en: "That date is in the future" },
    INVALID_DATE: { ar: "التاريخ ده مش مظبوط", en: "That date isn't right" },
    NOT_THE_LAST: { ar: "فيه تجديد أحدث منه", en: "There is a newer renewal" },
    SUSPENDED: { ar: "رجّع المحل الأول", en: "Resume the shop first" },
    NOT_ACTIVE: { ar: "المحل مش شغّال أصلًا", en: "The shop isn't active" },
    INVALID_EMAIL: { ar: "الإيميل مش مظبوط", en: "That email isn't right" },
    EMAIL_TAKEN: { ar: "الإيميل ده عليه حساب", en: "This email already has an account" },
    NAME_REQUIRED: { ar: "اكتب اسم المحل", en: "Enter the shop's name" },
    PHONE_EXISTS: { ar: "الرقم ده عندك في القايمة", en: "This number is already on the list" },
    NOTE_REQUIRED: { ar: "اكتب الملاحظة", en: "Write the note" },
    MESSAGE_REQUIRED: { ar: "اكتب الرسالة", en: "Write the message" },
    BAD_CODE: { ar: "الكود غلط، اكتب اللي ظاهر دلوقتي", en: "Wrong code, enter the one showing now" },
    TOO_MANY: { ar: "حاولت كتير، استنى شوية", en: "Too many tries, wait a little" },
    INVALID_PHONE: { ar: "رقم الموبايل مش مظبوط", en: "That number isn't right" },
  };
  return text[code]?.[ar ? "ar" : "en"] ?? (ar ? "ماتمش، جرّب تاني" : "That didn't work, try again");
}

const feature = (key: unknown, ar: boolean) => FEATURE_LABELS[key as FeatureKey]?.[ar ? "ar" : "en"] ?? String(key);

/** What the admin did, in a few words, and a second line when there is more to say */
export function logText(e: LogEntry, ar: boolean): { title: string; more: string } {
  const d = e.detail;
  const until = d.expiresAt ? (ar ? `لحد ${day(String(d.expiresAt), ar)}` : `until ${day(String(d.expiresAt), ar)}`) : "";
  const money = d.status === "free" ? PAY_STATUS.free[ar ? "ar" : "en"] : d.status && d.amount != null ? `${PAY_STATUS[d.status as PayStatus][ar ? "ar" : "en"]} ${pounds(Number(d.amount), ar)}` : "";
  const join = (...x: string[]) => x.filter(Boolean).join(" · ");
  switch (e.action) {
    case "renew":
      return { title: ar ? `جددت ${lengthOf(Number(d.days), ar)}` : `Renewed ${lengthOf(Number(d.days), ar)}`, more: join(money, until) };
    case "owed_paid":
      return { title: ar ? "دفع اللي عليه" : "Paid what they owed", more: money };
    case "payment_fixed":
      return { title: ar ? "صلّحت دفعة" : "Corrected a payment", more: money };
    case "undo_renew":
      return { title: ar ? "رجّعت آخر تجديد" : "Took back the last renewal", more: until };
    case "end_date":
      return { title: ar ? "غيّرت تاريخ الانتهاء" : "Changed the end date", more: until };
    case "suspend":
      return { title: ar ? "وقّفت المحل" : "Stopped the shop", more: ar ? `اتحفظله ${dayCount(Number(d.daysKept), ar)}` : `${dayCount(Number(d.daysKept), ar)} kept` };
    case "resume":
      return { title: ar ? "رجّعت المحل" : "Resumed the shop", more: until };
    case "shop_added":
      return { title: ar ? "ضفت محل جديد" : "Added a shop", more: "" };
    case "password_link":
      return { title: ar ? "عملت رابط كلمة مرور" : "Made a password link", more: "" };
    case "password":
      return { title: ar ? "غيّرت كلمة المرور" : "Changed the password", more: "" };
    case "feature":
      return { title: d.on ? (ar ? `فتحت ${feature(d.key, ar)}` : `Turned on ${feature(d.key, ar)}`) : ar ? `قفلت ${feature(d.key, ar)}` : `Turned off ${feature(d.key, ar)}`, more: "" };
    case "offer_saved":
      return { title: ar ? "عدّلت العرض" : "Changed the offer", more: d.price != null ? pounds(Number(d.price), ar) : "" };
    case "note":
      return d.kind === "note" ? { title: ar ? "كتبت ملاحظة" : "Wrote a note", more: "" } : { title: ar ? "كلّمته" : "Contacted them", more: "" };
    case "contact":
      if (d.created) return { title: ar ? "ضفت حد مهتم" : "Added someone interested", more: "" };
      if (d.followUpOn) return { title: ar ? "هتكلّمه يوم" : "To call on", more: day(String(d.followUpOn), ar) };
      if (d.stage) return { title: d.stage === "not_interested" ? (ar ? "مش هيكمّل" : "Not continuing") : ar ? "غيّرت المرحلة" : "Changed the step", more: STAGES[d.stage as Stage]?.[ar ? "ar" : "en"] ?? "" };
      return { title: ar ? "عدّلت المتابعة" : "Changed the follow-up", more: "" };
    case "contact_deleted":
      return { title: ar ? "مسحت من المتابعة" : "Deleted from follow-up", more: "" };
    case "view":
      return { title: ar ? "فتحت لوحة المحل" : "Looked at the dashboard", more: "" };
    case "announcement":
      return { title: ar ? "بعت رسالة لكل المحلات" : "Sent a message to every shop", more: String(d.body ?? "") };
    case "announcement_ended":
      return { title: ar ? "شلت رسالة المحلات" : "Took down a message", more: "" };
    default:
      return { title: ar ? "تعديل" : "A change", more: "" };
  }
}

/** One line in the story of a shop or a person */
export function eventText(e: StoryEvent, ar: boolean): { title: string; more: string } {
  switch (e.type) {
    case "note":
      return { title: ar ? "ملاحظة" : "Note", more: e.text ?? "" };
    case "call":
      return { title: ar ? "كلّمته" : "Called", more: e.text ?? "" };
    case "whatsapp":
      return { title: ar ? "كلّمته واتساب" : "Wrote on WhatsApp", more: e.text ?? "" };
    case "signup":
      return { title: ar ? "سجّل في تاني" : "Signed up", more: "" };
    default:
      return logText({ id: e.id, at: e.at, action: e.type, ownerId: null, subject: null, detail: e.detail }, ar);
  }
}

/** Which part of the app a fault was in */
export function areaText(area: string | null, ar: boolean): string {
  const text: Record<string, Pair> = {
    admin: { ar: "الإدارة", en: "Admin" },
    owner: { ar: "لوحة المحل", en: "Shop dashboard" },
    staff: { ar: "صفحة الموظف", en: "Staff page" },
    customer: { ar: "صفحة الزبون", en: "Customer page" },
    landing: { ar: "صفحة الإعلان", en: "Landing page" },
  };
  return text[area ?? ""]?.[ar ? "ar" : "en"] ?? (ar ? "السيستم" : "System");
}
