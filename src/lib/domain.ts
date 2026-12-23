import type { BusinessCategory } from "./types";

export interface CategoryPreset {
  category: BusinessCategory;
  labelEn: string;
  labelAr: string;
  stampsRequired: number;
  inactivityDays: number;
  rewardTitleEn: string;
  rewardTitleAr: string;
  reminderEn: string;
  reminderAr: string;
}

export const CATEGORY_PRESETS: Record<BusinessCategory, CategoryPreset> = {
  barbershop: {
    category: "barbershop",
    labelEn: "Barbershop",
    labelAr: "صالون حلاقة",
    stampsRequired: 5,
    inactivityDays: 20,
    rewardTitleEn: "Free Haircut",
    rewardTitleAr: "حلاقة مجانية",
    reminderEn: "It's been a while since your last haircut at {shop}. Time for a fresh look?",
    reminderAr: "عدى وقت من آخر حلاقة ليك في {shop}. جاهز لتجديد اللوك الأسبوع ده؟",
  },
  salon: {
    category: "salon",
    labelEn: "Beauty Salon",
    labelAr: "صالون تجميل",
    stampsRequired: 6,
    inactivityDays: 25,
    rewardTitleEn: "Complimentary Treatment",
    rewardTitleAr: "جلسة عناية مجانية",
    reminderEn: "We miss you at {shop}. Book your next visit and earn your next stamp.",
    reminderAr: "وحشتينا في {shop}. احجزي زيارتك الجاية واجمعي الختم الجديد.",
  },
  cafe: {
    category: "cafe",
    labelEn: "Coffee Shop",
    labelAr: "كافيه وقهوة",
    stampsRequired: 8,
    inactivityDays: 7,
    rewardTitleEn: "Free Signature Coffee",
    rewardTitleAr: "قهوة مختصة مجانية",
    reminderEn: "Your morning cup at {shop} is waiting. Stop by today for your next stamp.",
    reminderAr: "قهوتك مستنياك في {shop}. عدّي علينا النهارده وخد ختمك الجاي.",
  },
  restaurant: {
    category: "restaurant",
    labelEn: "Restaurant",
    labelAr: "مطعم",
    stampsRequired: 6,
    inactivityDays: 14,
    rewardTitleEn: "Free Main Dish",
    rewardTitleAr: "وجبة رئيسية مجانية",
    reminderEn: "Craving your favorite meal at {shop}? Come back soon for your next stamp.",
    reminderAr: "وحشك أكلك المفضل في {shop}؟ شرفنا قريب وخد ختمك الجاي.",
  },
  car_wash: {
    category: "car_wash",
    labelEn: "Car Wash & Detailing",
    labelAr: "مغسلة سيارات",
    stampsRequired: 4,
    inactivityDays: 14,
    rewardTitleEn: "Free Full Wash",
    rewardTitleAr: "غسلة كاملة مجانية",
    reminderEn: "Ready for a clean ride? Visit {shop} this week to collect your next stamp.",
    reminderAr: "عربيتك محتاجة غسلة؟ شرفنا في {shop} الأسبوع ده وكمل أختامك.",
  },
  other: {
    category: "other",
    labelEn: "Local Business",
    labelAr: "نشاط محلي",
    stampsRequired: 5,
    inactivityDays: 14,
    rewardTitleEn: "Free Reward",
    rewardTitleAr: "مكافأة مجانية",
    reminderEn: "It's been a while since your last visit to {shop}. We'd love to see you again.",
    reminderAr: "عدى وقت من آخر زيارة ليك في {shop}. يسعدنا نشوفك تاني قريب.",
  },
};

/**
 * Normalizes Egyptian mobile numbers (and international +20 numbers) to E.164 (+201XXXXXXXXX).
 * Accepts: "01012345678", "010 1234 5678", "1012345678", "+201012345678", "00201012345678",
 * as well as Arabic-Indic digits ("٠١٠١٢٣٤٥٦٧٨").
 */
export function normalizeEgyptPhone(raw: string): string | null {
  const ascii = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s\-().]/g, "");

  if (!ascii) return null;

  if (/^01[0125]\d{8}$/.test(ascii)) {
    return `+20${ascii.slice(1)}`;
  }
  if (/^1[0125]\d{8}$/.test(ascii)) {
    return `+20${ascii}`;
  }
  if (/^\+201[0125]\d{8}$/.test(ascii)) {
    return ascii;
  }
  if (/^00201[0125]\d{8}$/.test(ascii)) {
    return `+${ascii.slice(2)}`;
  }
  if (/^201[0125]\d{8}$/.test(ascii)) {
    return `+${ascii}`;
  }
  return null;
}

export function formatPhoneLocal(e164: string): string {
  if (e164.startsWith("+20") && e164.length === 13) {
    const local = `0${e164.slice(3)}`;
    return `${local.slice(0, 3)} ${local.slice(3, 7)} ${local.slice(7)}`;
  }
  return e164;
}

export function maskPhone(e164: string): string {
  if (e164.startsWith("+20") && e164.length === 13) {
    const local = `0${e164.slice(3)}`;
    return `${local.slice(0, 3)}••••${local.slice(7)}`;
  }
  return `••••${e164.slice(-4)}`;
}

/**
 * Validates that a customer QR token is a non-guessable 32-char hex string (128 bits)
 * and never contains raw phone numbers or sequential integers.
 */
export function isValidOpaqueQrToken(token: string): boolean {
  return /^[a-f0-9]{32}$/.test(token);
}

/**
 * Generates an opaque 128-bit hex token using Web Crypto (safe in browser & Node 20+).
 */
export function generateOpaqueQrToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Formats reminder message template with business name.
 */
export function renderReminderTemplate(template: string, shopName: string): string {
  return template.replaceAll("{shop}", shopName);
}

export interface ReminderEligibilityInput {
  now: Date;
  businessRemindersEnabled: boolean;
  inactivityDays: number;
  minDaysBetweenReminders: number;
  customerGlobalPushEnabled: boolean;
  membershipNotificationsEnabled: boolean;
  lastVisitAt: Date | null;
  lastReminderSentAt: Date | null;
  inactivityReminderSentForVisitAt: Date | null;
}

export interface ReminderEligibilityResult {
  eligible: boolean;
  reason:
    | "eligible"
    | "business_disabled"
    | "customer_opted_out"
    | "no_visit_recorded"
    | "not_yet_due"
    | "already_sent_for_visit"
    | "frequency_capped";
  nextReminderAt: Date | null;
}

/**
 * Core deterministic reminder eligibility check shared by tests, UI previews, and cron runner.
 */
export function evaluateInactivityReminder(
  input: ReminderEligibilityInput,
): ReminderEligibilityResult {
  if (!input.businessRemindersEnabled) {
    return { eligible: false, reason: "business_disabled", nextReminderAt: null };
  }
  if (!input.customerGlobalPushEnabled || !input.membershipNotificationsEnabled) {
    return { eligible: false, reason: "customer_opted_out", nextReminderAt: null };
  }
  if (!input.lastVisitAt) {
    return { eligible: false, reason: "no_visit_recorded", nextReminderAt: null };
  }

  const msPerDay = 86_400_000;
  const nextReminderAt = new Date(input.lastVisitAt.getTime() + input.inactivityDays * msPerDay);

  if (input.now.getTime() < nextReminderAt.getTime()) {
    return { eligible: false, reason: "not_yet_due", nextReminderAt };
  }

  if (
    input.inactivityReminderSentForVisitAt &&
    input.inactivityReminderSentForVisitAt.getTime() === input.lastVisitAt.getTime()
  ) {
    return { eligible: false, reason: "already_sent_for_visit", nextReminderAt };
  }

  if (input.lastReminderSentAt) {
    const earliestNext = input.lastReminderSentAt.getTime() + input.minDaysBetweenReminders * msPerDay;
    if (input.now.getTime() < earliestNext) {
      return { eligible: false, reason: "frequency_capped", nextReminderAt };
    }
  }

  return { eligible: true, reason: "eligible", nextReminderAt };
}

/**
 * Applies atomic stamp roll-over logic (mirrors PostgreSQL issue_stamp RPC).
 */
export function applyStampTransition(
  currentStamps: number,
  rewardsAvailable: number,
  stampsRequired: number,
): { currentStamps: number; rewardsAvailable: number; rewardUnlocked: boolean } {
  const incremented = currentStamps + 1;
  if (incremented >= stampsRequired) {
    return {
      currentStamps: 0,
      rewardsAvailable: rewardsAvailable + 1,
      rewardUnlocked: true,
    };
  }
  return {
    currentStamps: incremented,
    rewardsAvailable,
    rewardUnlocked: false,
  };
}

/** The web address inside a pasted text ("My shop https://maps…"), with https in front when it was left out. */
export function linkFrom(text: string): string {
  const t = text.trim();
  if (!t) return "";
  const found = /https?:\/\/\S+/i.exec(t)?.[0] ?? t;
  return found.replace(/^http:\/\//i, "https://").replace(/^(?!https:\/\/)(?=[a-z0-9-]+(\.[a-z0-9-]+)+)/i, "https://");
}
