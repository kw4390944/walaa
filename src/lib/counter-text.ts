import type { Locale } from "./types";

/** "لمصطفى", "للحاج سيد", "لـ Mona" / "Mostafa" */
export function forName(name: string, locale: Locale): string {
  const n = name.trim();
  if (locale !== "ar") return n;
  if (/^ال/.test(n)) return `لل${n.slice(2)}`;
  return /^[\u0621-\u064a]/.test(n) ? `ل${n}` : `لـ ${n}`;
}

/** One, two, few, many: "ختم", "ختمين", "3 أختام", "11 ختم" */
export function stampWord(n: number, locale: Locale): string {
  if (locale !== "ar") return `${n} stamp${n === 1 ? "" : "s"}`;
  if (n === 1) return "ختم";
  if (n === 2) return "ختمين";
  return n >= 3 && n <= 10 ? `${n} أختام` : `${n} ختم`;
}

/** Why the shop's settings weren't saved */
export function saveError(code: string, locale: Locale): string {
  const ar = locale === "ar";
  if (code === "NETWORK") return ar ? "ماتحفظش. شوف النت وجرّب تاني." : "Not saved. Check your connection and try again.";
  if (code === "INVALID_MESSAGE") return ar ? "الرسالة لازم تكون من حرف لـ 500 حرف" : "The message must be 1 to 500 characters";
  return ar ? "ماتحفظش. جرّب تاني." : "Not saved. Try again.";
}

/** What went wrong at the counter, in words the person there can act on. */
export function counterError(code: string, locale: Locale): string {
  const ar = locale === "ar";
  switch (code) {
    case "NOT_FOUND":
    case "CARD_NOT_FOUND":
      return ar ? "مفيش كارت بالكود ده" : "No card with this code";
    case "INVALID_CODE":
      return ar ? "ده مش كارت زبون" : "This isn't a customer card";
    case "OTHER_SHOP":
      return ar ? "الكارت ده تبع محل تاني" : "This card belongs to another shop";
    case "ACCESS_REQUIRED":
    case "BUSINESS_NOT_FOUND":
      return ar ? "المحل مش شغّال دلوقتي. كلّم صاحب المحل." : "The shop isn't active right now. Ask the owner.";
    case "PERMISSION_DENIED":
      return ar ? "مش مسموحلك بالخطوة دي" : "You're not allowed to do this";
    case "NO_GIFT":
    case "GIFT_NOT_FOUND":
      return ar ? "الهدية دي مش متاحة" : "This gift isn't available";
    case "NOT_ENOUGH_STAMPS":
      return ar ? "الأختام مش كفاية" : "Not enough stamps";
    case "GIFT_NOT_SET":
      return ar ? "صاحب المحل لسه ماكتبش الهدية" : "The owner hasn't set the gift yet";
    case "INVALID_PHONE":
      return ar ? "الرقم مش مظبوط. مثال: 01012345678" : "That number isn't right. Example: 01012345678";
    case "GIFT_TAKEN":
      return ar ? "الزبون خد الهدية خلاص، مش هينفع يرجع" : "The gift was already taken, so this can't be undone";
    case "TOO_LATE":
      return ar ? "عدّى وقت الرجوع. كلّم صاحب المحل." : "Too late to undo. Ask the owner.";
    default:
      return ar ? "ماتسجّلش، جرّب تاني" : "Not saved, try again";
  }
}
