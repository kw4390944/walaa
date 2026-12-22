import type { StaffPermission } from "./types";

/** Lower-cased and trimmed, the way logins are stored */
export function normalizeEmail(raw: string) {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(email);
}

/**
 * Staff now sign in with their own email. Staff made before that have a username, stored
 * as a login with this made-up address; they keep it until the owner gives them an email.
 */
export const STAFF_EMAIL_DOMAIN = "staff.walaa.app";

export function normalizeStaffUsername(raw: string) {
  return raw.trim().toLowerCase().replace(/\s+/g, "");
}

/** Old usernames. 3–30 characters: English letters, numbers, dot, dash, underscore; starts with a letter or number */
export function isValidStaffUsername(username: string) {
  return /^[a-z0-9][a-z0-9._-]{2,29}$/.test(username);
}

export function staffEmail(username: string) {
  return `${normalizeStaffUsername(username)}@${STAFF_EMAIL_DOMAIN}`;
}

export const STAFF_PERMISSIONS: StaffPermission[] = [
  "stamp",
  "redeem",
  "add_customers",
  "view_customers",
  "send_reminders",
  "view_reports",
  "edit_settings",
  "delete_customers",
];

export const PERMISSION_LABELS: Record<StaffPermission, { ar: string; en: string; hintAr: string; hintEn: string }> = {
  stamp: { ar: "يضيف أختام", en: "Add stamps", hintAr: "شاشة الختم، سكان الكارت، البحث بالرقم", hintEn: "Stamp screen, scan a card, search by phone" },
  redeem: { ar: "يسلّم الهدايا", en: "Hand out gifts", hintAr: "يصرف الهدية لما تكمل", hintEn: "Redeem a completed card" },
  add_customers: { ar: "يسجّل عملاء جداد", en: "Add new customers", hintAr: "", hintEn: "" },
  view_customers: { ar: "يشوف قايمة العملاء", en: "See the customer list", hintAr: "صفحة العملاء", hintEn: "The Customers page" },
  send_reminders: { ar: "يبعت تذكير واتساب", en: "Send WhatsApp reminders", hintAr: "قوايم «محتاجين تذكير» و«متأخرين»", hintEn: "The ‘to remind’ and ‘late’ lists" },
  view_reports: { ar: "يشوف الأرقام وسجل النشاط", en: "See numbers & activity log", hintAr: "الصفحة الرئيسية", hintEn: "The home page" },
  edit_settings: { ar: "يعدّل البرنامج والتنبيهات", en: "Edit program & alerts", hintAr: "عدد الأختام، الهدية، رسائل التذكير", hintEn: "Stamps, gift, reminder messages" },
  delete_customers: { ar: "يمسح عملاء", en: "Delete customers", hintAr: "", hintEn: "" },
};

export const ALL_PERMISSIONS: Record<StaffPermission, boolean> = Object.fromEntries(
  STAFF_PERMISSIONS.map((p) => [p, true]),
) as Record<StaffPermission, boolean>;
