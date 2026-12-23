import { parsePublicExtras } from "./catalog";
import type { Business, BusinessCategory, LoyaltyCardRecord } from "./types";

/** The shop, as a customer's phone gets it */
export function mapRemoteBusiness(b: Record<string, unknown>): Business {
  const name = String(b.name ?? "Shop");
  return {
    id: String(b.id),
    slug: String(b.slug),
    name,
    nameAr: String(b.nameAr ?? b.name_ar ?? name),
    monogram: name.slice(0, 2).toUpperCase(),
    category: String(b.category ?? "barbershop") as BusinessCategory,
    cardTheme: "obsidian",
    neighborhood: String(b.neighborhood ?? ""),
    neighborhoodAr: String(b.neighborhoodAr ?? b.neighborhood ?? ""),
    stampsRequired: Number(b.stampsRequired ?? b.stamps_required ?? 5),
    rewardTitle: String(b.rewardTitle ?? b.reward_title ?? "Free Service"),
    rewardTitleAr: String(b.rewardTitleAr ?? b.reward_title_ar ?? "خدمة مجانية"),
    stampCooldownMinutes: 10,
    remindersEnabled: true,
    inactivityDays: 20,
    minDaysBetweenReminders: 14,
    reminderMessage: "",
    reminderMessageAr: "",
    birthdayRemindersEnabled: false,
    birthdayMessage: "",
    birthdayMessageAr: "",
    ...parsePublicExtras(b),
  };
}

function mapLastGift(raw: unknown): LoyaltyCardRecord["lastGift"] {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  return { id: String(g.id), at: String(g.at), title: String(g.title ?? ""), titleAr: String(g.titleAr ?? g.title ?? "") };
}

export function mapRemoteCard(c: Record<string, unknown>): LoyaltyCardRecord {
  return {
    id: String(c.id),
    businessId: String(c.businessId ?? c.business_id),
    customerId: String(c.customerId ?? c.customer_id),
    qrToken: String(c.qrToken ?? c.qr_token),
    stampCode: c.stampCode ? String(c.stampCode) : undefined,
    currentStamps: Number(c.currentStamps ?? c.current_stamps ?? 0),
    rewardsAvailable: Number(c.rewardsAvailable ?? c.rewards_available ?? 0),
    totalRewardsRedeemed: Number(c.totalRewardsRedeemed ?? c.total_rewards_redeemed ?? 0),
    totalVisits: Number(c.totalVisits ?? c.total_visits ?? 0),
    lastVisitAt: c.lastVisitAt ? String(c.lastVisitAt) : new Date().toISOString(),
    notificationsEnabled: Boolean(c.notificationsEnabled ?? c.notifications_enabled ?? true),
    reminderStatus: "scheduled",
    daysSinceLastVisit: 0,
    pending: Boolean(c.pending),
    stampsRequired: c.stampsRequired ? Number(c.stampsRequired) : undefined,
    rewards: Array.isArray(c.rewards)
      ? c.rewards.map((r: Record<string, unknown>) => ({
          id: String(r.id),
          title: String(r.title ?? ""),
          titleAr: String(r.titleAr ?? r.title ?? ""),
        }))
      : undefined,
    lastGift: mapLastGift(c.lastGift),
    customerName: typeof c.customerName === "string" && c.customerName.trim() ? c.customerName.trim() : null,
    hasPush: Boolean(c.hasPush),
  };
}
