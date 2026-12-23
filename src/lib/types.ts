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
  /** Earlier addresses of the shop: a phone may have its card saved under one */
  oldSlugs?: string[];
  /** False: the shop is stopped or not ready, so nobody can join */
  takesCards?: boolean;
  /** Contact details the owner filled in, shown on the customer's card */
  phone?: string | null;
  mapUrl?: string | null;
  openingHours?: string | null;
  openingHoursAr?: string | null;
  googleReviewUrl?: string | null;
  /** The shop's own logo as a small picture (data:image/…), shown in place of the trade icon */
  logoUrl?: string | null;
  /** Every branch, the first on top; empty for a shop with one place */
  branches?: Branch[];
  /** Weekday (0 = Sunday, Cairo) when a visit counts as two stamps */
  doubleStampDay?: number | null;
  /** A customer whose friend joins gets a stamp too */
  referralEnabled?: boolean;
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
  /** Learn each client's rhythm (usual gap and time of day) for reminders */
  smartReminders?: boolean;
  /** One "we miss you" after the reminder, then nothing until they come back */
  missYouEnabled?: boolean;
  missYouMessage?: string;
  missYouMessageAr?: string;
  /** Prepared for future v2 geofencing / Wallet pass locations — not active in MVP */
  latitude?: number | null;
  longitude?: number | null;
  geofenceRadiusM?: number | null;
  /** "visit": one stamp per visit, N stamps = the reward. "service": each service earns its own stamps, gifts cost stamps */
  stampMode?: StampMode;
  /** Services / menu items (public pages get only the ones shown in the menu) */
  menu?: ShopService[];
  /** Gift list priced in stamps (service mode) */
  gifts?: ShopGift[];
}

export type StampMode = "visit" | "service";

export interface ShopService {
  id: string;
  name: string;
  section: string | null;
  description: string | null;
  price: number | null;
  stamps: number;
  showInMenu: boolean;
}

export interface ShopGift {
  id: string;
  title: string;
  cost: number;
}

export type FeatureKey = "menu" | "service_stamps" | "staff" | "reminders";
export type FeatureFlags = Record<FeatureKey, boolean>;

export interface PlanInfo {
  id: string;
  name: string;
  nameAr: string;
  /** What the plan allows */
  features: FeatureFlags;
}

export interface AdminPlan {
  id: string;
  name: string;
  nameAr: string;
  priceEgp: number | null;
  features: FeatureFlags;
  shops: number;
}

/** A service picked at the counter */
export interface ServicePick {
  id: string;
  qty: number;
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
  /** Stamps this card needs. Cards already started keep the number they began with */
  stampsRequired?: number;
  /** Gifts earned and not taken yet, with the name they had when earned */
  rewards?: { id: string; title: string; titleAr: string; earnedAt?: string }[];
  /** Customer page only: the name this shop knows them by */
  customerName?: string | null;
  /** Customer page only: the last gift taken, for a few days */
  lastGift?: { id: string; at: string; title: string; titleAr: string } | null;
  membershipId?: string;
  createdAt?: string;
  /** Joined from the poster and not stamped yet */
  pending?: boolean;
  /** Removed from the lists by the owner; visits still count in reports */
  hidden?: boolean;
  note?: string | null;
  usualGapDays?: number | null;
  nextExpectedAt?: string | null;
  /** Short code the staff can scan or type (live shops) */
  stampCode?: string;
  /** Customer allowed notifications on at least one device */
  hasPush?: boolean;
  /** Due list only: 1 = reminder, 2 = "we miss you" */
  reminderStage?: 1 | 2;
  /** Due list only: days away that made this client due */
  reminderDays?: number;
  /** Due list only: the days come from the client's own visit pattern */
  reminderLearned?: boolean;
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
  kind: "inactivity_reminder" | "miss_you" | "reward_unlocked" | "birthday" | "stamp_added";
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

/** How a stamp was given (live shops). */
export type StampSource = "counter_qr" | "staff_scan" | "phone" | "staff" | "join_self" | "join_staff";

export interface DayNumbers {
  visits: number;
  stamps: number;
  gifts: number;
  newClients: number;
}

export interface LateRegular {
  cardId: string;
  /** When we expected them (ISO) */
  expectedAt: string;
  /** Usual time of day, minutes after midnight (Cairo) */
  usualMinute: number | null;
  usualGapDays: number | null;
}

export interface OverviewData {
  today: DayNumbers;
  /** Same weekday last week, up to the same time of day */
  lastWeek: DayNumbers;
  late: LateRegular[];
  /** Card ids one stamp away from a gift */
  almost: string[];
  /** Card ids with a gift waiting to be collected */
  gifts: string[];
  totals: { late: number; almost: number; gifts: number };
  /** Clients with a steady visit pattern */
  regulars: number;
}

export interface ActivityMember {
  id: string;
  name: string;
  role: "owner" | "staff";
  active: boolean;
}

export interface ActivityEvent {
  id: string;
  at: string;
  kind: "stamp" | "redeem" | "join" | "notification";
  cardId?: string | null;
  customerName: string | null;
  phone: string;
  memberId?: string | null;
  memberName?: string | null;
  memberRole?: "owner" | "staff" | null;
  /** stamp: StampSource · join: "self" | "staff" */
  source?: string | null;
  delta?: number;
  stampsAfter?: number;
  rewardsAfter?: number;
  /** Stamps per service: what was stamped, or which gift was given */
  details?: {
    services?: { id: string; name: string; qty: number; stamps: number; price?: number | null }[];
    gift?: { id: string; title: string; cost: number };
  } | null;
  /** The gift taken, with the name it had when it was earned */
  giftTitle?: string | null;
  giftTitleAr?: string | null;
  /** Undone: when and by whom */
  reversedAt?: string | null;
  reversedByName?: string | null;
  /** Notification sent because of this stamp */
  notification?: {
    kind: string;
    status: string;
    title: string;
    body: string;
    sentAt: string | null;
  } | null;
  /** kind = notification */
  channel?: "web_push" | "whatsapp";
  notificationKind?: string;
  status?: string;
  title?: string;
  body?: string;
  sentAt?: string | null;
}

export interface ActivityPage {
  events: ActivityEvent[];
  members: ActivityMember[];
  hasMore: boolean;
}

// ---------------- Staff accounts (0008) ----------------
export type StaffPermission =
  | "stamp"
  | "redeem"
  | "add_customers"
  | "view_customers"
  | "delete_customers"
  | "send_reminders"
  | "view_reports"
  | "edit_settings";

export type StaffRole = "cashier" | "manager";

/** One of the shop's places. Cards work in all of them. */
export interface Branch {
  id: string;
  name: string;
  /** The one the shop started with; it can't be closed */
  main: boolean;
  phone: string | null;
  mapUrl: string | null;
}

export interface TeamMember {
  id: string;
  name: string;
  /** What staff sign in with; null for older staff who still use a username */
  email: string | null;
  username: string | null;
  role: "owner" | "staff";
  staffRole: StaffRole | null;
  permissions: Record<StaffPermission, boolean>;
  active: boolean;
  hasLogin: boolean;
  createdAt: string;
  /** Null for a shop with one place */
  branchId?: string | null;
  lastActionAt: string | null;
  stampsToday: number;
}

export interface TeamList {
  staff: TeamMember[];
  presets: Record<StaffRole, Record<StaffPermission, boolean>>;
}

/** Who is using the dashboard right now */
export interface Viewer {
  kind: "owner" | "staff";
  name: string;
  username?: string | null;
  staffRole?: StaffRole | null;
  permissions: Record<StaffPermission, boolean>;
}
