export type DesignDirection = "daylight" | "nocturne";
export type Locale = "en" | "ar";

export type BusinessCategory =
  | "barbershop"
  | "salon"
  | "cafe"
  | "restaurant"
  | "car_wash"
  | "other";

export type CardTheme = "obsidian" | "espresso" | "slate" | "emerald" | "ivory";

export interface Business {
  id: string;
  slug: string;
  category: BusinessCategory;
  name: string;
  nameAr: string;
  monogram: string;
  cardTheme: CardTheme;
  neighborhood: string;
  neighborhoodAr: string;
  stampsRequired: number;
  rewardTitle: string;
  rewardTitleAr: string;
  stampCooldownMinutes: number;
  remindersEnabled: boolean;
  inactivityDays: number;
  minDaysBetweenReminders: number;
  reminderMessage: string;
  reminderMessageAr: string;
  birthdayRemindersEnabled: boolean;
  birthdayMessage: string;
  birthdayMessageAr: string;
  /** Hour of the day (Cairo, 0-23) when automatic reminders go out */
  reminderHour?: number;
  /** Prepared for future v2 geofencing / Wallet pass locations — not active in MVP */
  latitude?: number | null;
  longitude?: number | null;
  geofenceRadiusM?: number | null;
}

export interface StaffMember {
  id: string;
  businessId: string;
  role: "owner" | "staff";
  displayName: string;
  displayNameAr: string;
  /** Demo-only plain PIN in Milestone 1 preview; Milestone 2 uses scrypt hash in Supabase */
  demoPin: string;
  isActive: boolean;
  stampsIssuedCount: number;
  lastActiveLabel: string;
  lastActiveLabelAr: string;
}

export interface CustomerProfile {
  id: string;
  phoneE164: string;
  phoneDisplay: string;
  fullName: string | null;
  fullNameAr?: string | null;
  birthMonth?: number | null;
  birthDay?: number | null;
  globalPushEnabled: boolean;
}

export interface LoyaltyCardRecord {
  id: string;
  businessId: string;
  customerId: string;
  /** Non-guessable 128-bit random opaque QR token (never phone or sequential ID) */
  qrToken: string;
  currentStamps: number;
  rewardsAvailable: number;
  totalRewardsRedeemed: number;
  totalVisits: number;
  lastVisitAt: string;
  notificationsEnabled: boolean;
  reminderStatus: "scheduled" | "due" | "sent" | "muted";
  daysSinceLastVisit: number;
  /** Short code the staff can scan or type (live shops) */
  stampCode?: string;
  /** Customer allowed notifications on at least one device */
  hasPush?: boolean;
}

export interface ActivityTransaction {
  id: string;
  businessId: string;
  cardId: string;
  customerName: string;
  customerNameAr: string;
  customerPhoneMasked: string;
  staffName: string;
  staffNameAr: string;
  type: "stamp_add" | "reward_redeem";
  stampsAfter: number;
  stampsRequired: number;
  rewardTitle?: string;
  rewardTitleAr?: string;
  createdAtLabel: string;
  createdAtLabelAr: string;
}

export interface NotificationDeliveryLog {
  id: string;
  businessId: string;
  customerName: string;
  customerNameAr: string;
  kind: "inactivity_reminder" | "reward_unlocked" | "birthday" | "stamp_added";
  channel: "web_push" | "whatsapp";
  status: "sent" | "expired" | "failed" | "skipped" | "queued" | "sending";
  preview: string;
  previewAr: string;
  sentAtLabel: string;
  sentAtLabelAr: string;
}

export type PaymentMethod = "vodafone_cash" | "instapay" | "cash" | "free" | "other";

export interface OwnerAccount {
  id: string;
  businessId: string;
  ownerName: string;
  email: string;
  phoneWa: string;
  /** ISO timestamp when subscription expires; null = pending activation (never granted) */
  accessExpiresAt: string | null;
  createdAt: string;
}

export interface AccessGrantRecord {
  id: string;
  ownerId: string;
  businessId: string;
  ownerEmail: string;
  paymentMethod: PaymentMethod;
  paymentRef: string;
  amountEgp: number;
  durationDays: number;
  grantedAt: string;
  expiresAt: string;
}
