import { callRpc } from "./client";

export interface ShopInfoAnswer {
  phone?: string | null;
  openingHours?: string | null;
  openingHoursAr?: string | null;
  mapUrl?: string | null;
  googleReviewUrl?: string | null;
  firstStampGift?: boolean;
  referralEnabled?: boolean;
}

/** The shop's contact details and what it switched on for its cards */
export function getShopInfo() {
  return callRpc<ShopInfoAnswer>("owner_get_shop_info");
}

export function setFirstStampGift(on: boolean) {
  return callRpc("owner_update_settings", { p_first_stamp_gift: on });
}

export function setReferral(on: boolean) {
  return callRpc("owner_update_settings", { p_referral_enabled: on });
}

/** An empty text clears a field. Hours are written in the language the owner is using. */
export function saveShopContact(
  c: { phone: string; hours: string; mapUrl: string; googleReviewUrl: string },
  locale: "ar" | "en",
) {
  return callRpc("owner_update_settings", {
    p_phone: c.phone,
    p_map_url: c.mapUrl,
    p_google_review_url: c.googleReviewUrl,
    ...(locale === "ar" ? { p_opening_hours_ar: c.hours } : { p_opening_hours: c.hours }),
  });
}
