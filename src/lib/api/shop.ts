import type { Business } from "@/lib/types";
import { callRpc, type RpcResult } from "./client";

export interface ShopInfoAnswer {
  /** Only the owner gets it */
  accessExpiresAt?: string | null;
  phone?: string | null;
  logoUrl?: string | null;
  doubleStampDay?: number | null;
  /** Customers in the middle of a card */
  openCards?: number;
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

export type ShopPatch = Partial<Business> & { firstStampGift?: boolean };

const REMINDER_OPTIONS = { smartReminders: "p_smart", missYouEnabled: "p_miss_you", missYouMessage: "p_miss_you_message", missYouMessageAr: "p_miss_you_message_ar" } as const;

// An empty text clears phone, hours and links; an empty name, gift or message is left as it was
const SETTINGS = {
  name: "p_name",
  nameAr: "p_name_ar",
  neighborhood: "p_address",
  neighborhoodAr: "p_address_ar",
  stampsRequired: "p_stamps_required",
  rewardTitle: "p_reward_title",
  rewardTitleAr: "p_reward_title_ar",
  remindersEnabled: "p_reminders_enabled",
  inactivityDays: "p_inactivity_days",
  reminderMessage: "p_reminder_message",
  reminderMessageAr: "p_reminder_message_ar",
  phone: "p_phone",
  openingHours: "p_opening_hours",
  openingHoursAr: "p_opening_hours_ar",
  mapUrl: "p_map_url",
  googleReviewUrl: "p_google_review_url",
  firstStampGift: "p_first_stamp_gift",
  referralEnabled: "p_referral_enabled",
} as const;

function pick(patch: ShopPatch, names: Record<string, string>) {
  const args: Record<string, unknown> = {};
  for (const [key, arg] of Object.entries(names)) {
    const v = patch[key as keyof ShopPatch];
    if (v !== undefined) args[arg] = v ?? "";
  }
  return args;
}

/** Saves what changed in the shop's settings, and stops at the first thing refused. */
export async function saveShop(patch: ShopPatch): Promise<RpcResult<unknown>> {
  const settings = pick(patch, SETTINGS);
  // -1 switches the day off
  if (patch.doubleStampDay !== undefined) settings.p_double_stamp_day = patch.doubleStampDay ?? -1;
  const calls: [string, Record<string, unknown>][] = [
    ["owner_set_reminder_options", pick(patch, REMINDER_OPTIONS)],
    ["owner_set_reminder_hour", patch.reminderHour === undefined ? {} : { p_hour: patch.reminderHour }],
    ["owner_update_settings", settings],
    ["owner_set_logo", patch.logoUrl === undefined ? {} : { p_logo: patch.logoUrl ?? "" }],
  ];
  for (const [name, args] of calls) {
    if (Object.keys(args).length === 0) continue;
    const res = await callRpc(name, args);
    // The sample shop lives in this browser only
    if (!res.ok && res.code !== "DEMO") return res;
  }
  return { ok: true, data: null };
}

export interface SetupAnswer {
  done: boolean;
  gift: boolean;
  poster: boolean;
  /** null when the shop can't have helpers */
  staff: boolean | null;
  stamp: boolean;
}

export function getSetup() {
  return callRpc<SetupAnswer>("owner_get_setup");
}

export function markSetup(step: "gift" | "poster" | "done") {
  return callRpc("owner_mark_setup", { p_step: step });
}

export interface SlugAnswer {
  slug: string;
  /** Made from the shop's name; null when it already is the address */
  suggestion: string | null;
  changesLeft: number;
}

export function getSlug() {
  return callRpc<SlugAnswer>("owner_get_slug");
}

export function setSlug(slug: string) {
  return callRpc<{ slug: string }>("owner_set_slug", { p_slug: slug });
}
