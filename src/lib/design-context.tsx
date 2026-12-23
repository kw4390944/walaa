"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getBrowserSupabase, isSupabaseConfigured } from "./supabase-live";
import { ALL_PERMISSIONS } from "./staff";
import { ALL_FEATURES, parseFeatures, parseGifts, parseServices } from "./catalog";
import { flushPushQueue } from "./push-client";
import {
  SAMPLE_ACTIVITY,
  SAMPLE_BUSINESSES,
  SAMPLE_CARDS,
  SAMPLE_CUSTOMERS,
  SAMPLE_NOTIFICATION_LOGS,
  SAMPLE_STAFF,
} from "./sample-data";
import {
  applyStampTransition,
  CATEGORY_PRESETS,
  formatPhoneLocal,
  generateOpaqueQrToken,
  maskPhone,
  normalizeEgyptPhone,
} from "./domain";
import type {
  AccessGrantRecord,
  ActivityEvent,
  ActivityPage,
  ActivityTransaction,
  Business,
  BusinessCategory,
  CustomerProfile,
  DesignDirection,
  Locale,
  LoyaltyCardRecord,
  NotificationDeliveryLog,
  OverviewData,
  OwnerAccount,
  PaymentMethod,
  StaffMember,
  StaffPermission,
  StaffRole,
  TeamList,
  TeamMember,
  Viewer,
  StampSource,
  FeatureFlags,
  FeatureKey,
  PlanInfo,
  ServicePick,
  ShopGift,
  ShopService,
} from "./types";

const DAY_MS = 86_400_000;

const INITIAL_OWNER_ACCOUNTS: OwnerAccount[] = [
  {
    id: "owner-barber-club",
    businessId: "biz-barber-club",
    ownerName: "أحمد عادل",
    email: "owner@barberclub.eg",
    phoneWa: "01012345678",
    accessExpiresAt: new Date(Date.now() + 26 * DAY_MS).toISOString(),
    createdAt: "2026-11-15T10:00:00Z",
  },
  {
    id: "owner-roast-lab",
    businessId: "biz-roast-lab",
    ownerName: "سلمى نصار",
    email: "salma@roastlab.eg",
    phoneWa: "01122334455",
    accessExpiresAt: new Date(Date.now() + 4 * DAY_MS).toISOString(),
    createdAt: "2026-10-01T09:00:00Z",
  },
  {
    id: "owner-shine-auto",
    businessId: "biz-shine-auto",
    ownerName: "رامي فؤاد",
    email: "ramy@shineauto.eg",
    phoneWa: "01288776655",
    accessExpiresAt: null, // Pending WhatsApp activation
    createdAt: "2026-12-16T18:30:00Z",
  },
];

interface AppStateContextValue {
  direction: DesignDirection;
  setDirection: (dir: DesignDirection) => void;
  locale: Locale;
  setLocale: (loc: Locale) => void;
  activeBusinessSlug: string;
  setActiveBusinessSlug: (slug: string) => void;
  businesses: Business[];
  activeBusiness: Business;
  customers: CustomerProfile[];
  activeCustomerId: string;
  cards: LoyaltyCardRecord[];
  staff: StaffMember[];
  activity: ActivityTransaction[];
  notificationLogs: NotificationDeliveryLog[];
  ownerAccounts: OwnerAccount[];
  accessGrants: AccessGrantRecord[];
  activeOwnerId: string | null;
  isLiveSupabase: boolean;
  authReady: boolean;
  isOwnerAuthenticated: boolean;
  hasActiveAccess: boolean;
  isAdminUser: boolean;
  syncFromSupabase: () => Promise<void>;
  signOutOwner: () => Promise<void>;
  /** Last failed save/stamp in live mode, shown by the dashboard shell. */
  actionError: string | null;
  clearActionError: () => void;
  /** Push any pending (debounced) settings edits to the server now. */
  flushBusinessSaves: () => Promise<boolean>;
  /** Patch one card from a server answer (e.g. a customer claimed the live QR). */
  applyCardUpdate: (cardId: string, patch: Partial<LoyaltyCardRecord>) => void;
  /** Big shops (> 300 clients) only hold a page of clients; lists then search the server. */
  cardsPaged: boolean;
  cardsTotal: number;
  /** Server-side totals (live shops). Null in demo mode: count from `cards`. */
  workspaceTotals: WorkspaceTotals | null;
  /** Live shops: card ids due for a reminder, from the server. Null in demo mode. */
  dueCardIds: string[] | null;
  /** Server search (name / phone / stamp code); found cards are merged into `cards`. */
  searchCards: (query: string, offset: number) => Promise<{ ids: string[]; total: number } | null>;
  /** Staff scanned or typed a customer's stamp code. */
  findCardByCode: (code: string) => Promise<FindCardResult>;
  /** Owner sent a WhatsApp reminder by hand. */
  markWhatsappReminded: (cardId: string) => Promise<boolean>;
  /** Count (dryRun) or delete clients who joined in the last `hours` and never got a stamp. */
  deleteRecentCustomers: (hours: number, dryRun: boolean) => Promise<number | null>;
  /** Today vs. last week, late regulars, one stamp away. */
  getOverview: () => Promise<OverviewData | null>;
  /** Activity timeline page (newest first). */
  getActivity: (opts: { before?: string | null; memberId?: string | null; day?: string | null }) => Promise<ActivityPage | null>;
  /** Who is signed in (owner or staff) and what they may do */
  viewer: Viewer;
  can: (permission: StaffPermission) => boolean;
  listTeam: () => Promise<TeamList | null>;
  createStaff: (input: {
    name: string;
    email: string;
    password: string;
    staffRole: StaffRole;
    permissions?: Record<StaffPermission, boolean>;
  }) => Promise<{ ok: true; member: TeamMember } | { ok: false; code: string }>;
  updateStaff: (
    memberId: string,
    patch: { name?: string; staffRole?: StaffRole; permissions?: Record<StaffPermission, boolean>; active?: boolean },
  ) => Promise<{ ok: true; member: TeamMember } | { ok: false; code: string }>;
  resetStaffPassword: (memberId: string, password: string) => Promise<{ ok: boolean; code?: string }>;
  /** Changes the email a staff member signs in with (also moves old username logins to an email) */
  setStaffEmail: (memberId: string, email: string) => Promise<{ ok: boolean; code?: string }>;
  updateBusiness: (businessId: string, patch: Partial<Business>) => void;
  registerBusinessDemo: (input: {
    name: string;
    neighborhood: string;
    category: BusinessCategory;
    stampsRequired: number;
    rewardTitle: string;
  }) => Business;
  signUpOwnerPendingDemo: (input: {
    shopName: string;
    neighborhood?: string;
    category: BusinessCategory;
    ownerName: string;
    email: string;
    phoneWa: string;
  }) => { owner: OwnerAccount; business: Business };
  signInOwnerDemo: (email: string) => OwnerAccount | null;
  grantOwnerAccessDemo: (input: {
    ownerId: string;
    durationDays: number;
    paymentMethod?: PaymentMethod;
    amountEgp?: number;
    paymentRef?: string;
  }) => OwnerAccount | null;
  revokeOwnerAccessDemo: (ownerId: string) => void;
  redeemAccessCodeDemo: (ownerId: string, code: string) => { ok: boolean; expiresAt?: string };
  enrollCustomerDemo: (input: {
    businessId: string;
    rawPhone: string;
    fullName?: string;
  }) =>
    | { ok: true; card: LoyaltyCardRecord; businessSlug: string }
    | { ok: false; code: "INVALID_PHONE" | "EXISTING_NEEDS_RECOVERY" };
  addCustomerManuallyDemo: (input: {
    businessId: string;
    rawPhone: string;
    fullName?: string;
    grantFirstStamp?: boolean;
  }) =>
    | { ok: true; card: LoyaltyCardRecord }
    | { ok: false; code: "INVALID_PHONE" | "ALREADY_EXISTS" };
  deleteCustomerCardDemo: (cardId: string) => void;
  issueStampDemo: (input: {
    cardId: string;
    staffId?: string;
    /** How staff found the card: scanned the customer's code or searched */
    source?: Extract<StampSource, "staff_scan" | "phone">;
    /** Stamps per service: what the customer had */
    services?: ServicePick[];
  }) => { ok: true; rewardUnlocked: boolean; card: LoyaltyCardRecord; delta: number; gift: string | null } | { ok: false };
  redeemRewardDemo: (input: {
    cardId: string;
    staffId?: string;
  }) => { ok: true; card: LoyaltyCardRecord } | { ok: false };
  /** Stamps per service: give a gift from the list */
  redeemGift: (input: { cardId: string; giftId: string }) => Promise<{ ok: boolean; code?: string }>;
  /** Effective features (plan allows AND owner switched on) */
  features: FeatureFlags;
  /** The shop's plan, with what it allows */
  planInfo: PlanInfo | null;
  /** The owner's own switches */
  switches: FeatureFlags;
  setFeature: (key: FeatureKey, on: boolean) => Promise<{ ok: boolean; code?: string }>;
  saveCatalog: (
    services: (Omit<ShopService, "id"> & { id?: string })[],
    gifts: (Omit<ShopGift, "id"> & { id?: string })[] | null,
  ) => Promise<{ ok: boolean; code?: string; row?: number }>;
  toggleCardNotifications: (cardId: string) => void;
  toggleStaffActive: (staffId: string) => void;
  resetStaffPinDemo: (staffId: string, newPin: string) => void;
  addStaffDemo: (businessId: string, displayName: string, pin: string) => void;
}

export interface WorkspaceTotals {
  clients: number;
  visits: number;
  returning: number;
  giftsReady: number;
  giftsRedeemed: number;
}

export type FindCardResult =
  | { ok: true; cardId: string; stampedRecently: boolean }
  | { ok: false; code: "INVALID_CODE" | "NOT_FOUND" | "OTHER_SHOP" | "NETWORK" };

const AppStateContext = createContext<AppStateContextValue | null>(null);

/** Map one card row from the server (walaa_card_json) to the app's records. */
function mapServerCard(row: Record<string, unknown>, inactivityDays: number) {
  const cid = String(row.customerId);
  const phoneE164 = String(row.phoneE164 || "");
  const customer: CustomerProfile = {
    id: cid,
    phoneE164,
    phoneDisplay: formatPhoneLocal(phoneE164),
    fullName: row.customerName ? String(row.customerName) : null,
    fullNameAr: row.customerName ? String(row.customerName) : null,
    globalPushEnabled: true,
  };
  const days = Number(row.daysSinceLastVisit ?? 0);
  const notifOn = Boolean(row.notificationsEnabled ?? true);
  const reminded = Boolean(row.remindedForThisVisit);
  const card: LoyaltyCardRecord = {
    id: String(row.id),
    businessId: String(row.businessId),
    customerId: cid,
    qrToken: String(row.qrToken || ""),
    stampCode: row.stampCode ? String(row.stampCode) : undefined,
    hasPush: Boolean(row.hasPush),
    currentStamps: Number(row.currentStamps ?? 0),
    rewardsAvailable: Number(row.rewardsAvailable ?? 0),
    totalRewardsRedeemed: Number(row.totalRewardsRedeemed ?? 0),
    totalVisits: Number(row.totalVisits ?? 0),
    lastVisitAt: String(row.lastVisitAt || new Date().toISOString()),
    notificationsEnabled: notifOn,
    reminderStatus: !notifOn
      ? "muted"
      : days >= inactivityDays
        ? reminded
          ? "sent"
          : "due"
        : "scheduled",
    daysSinceLastVisit: days,
    stampsRequired: row.stampsRequired == null ? undefined : Number(row.stampsRequired),
    rewards: Array.isArray(row.rewards) ? (row.rewards as LoyaltyCardRecord["rewards"]) : undefined,
    membershipId: row.membershipId ? String(row.membershipId) : undefined,
    createdAt: row.createdAt ? String(row.createdAt) : undefined,
    pending: Boolean(row.pending),
    hidden: Boolean(row.hidden),
    note: row.note ? String(row.note) : null,
    usualGapDays: row.usualGapDays == null ? null : Number(row.usualGapDays),
    nextExpectedAt: row.nextExpectedAt ? String(row.nextExpectedAt) : null,
  };
  const stage = Number(row.reminderStage ?? 0);
  if (stage === 1 || stage === 2) {
    card.reminderStage = stage;
    card.reminderDays = Number(row.reminderDays ?? inactivityDays);
    card.reminderLearned = Boolean(row.reminderLearned);
  }
  return { customer, card };
}

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [direction, setDirection] = useState<DesignDirection>("daylight");
  const [locale, setLocale] = useState<Locale>("ar");
  const [activeBusinessSlug, setActiveBusinessSlug] = useState<string>("barber-club");
  const isLiveSupabase = isSupabaseConfigured();
  const [businesses, setBusinesses] = useState<Business[]>(() =>
    isLiveSupabase ? [] : SAMPLE_BUSINESSES,
  );
  const [customers, setCustomers] = useState<CustomerProfile[]>(() =>
    isLiveSupabase ? [] : SAMPLE_CUSTOMERS,
  );
  const [activeCustomerId, setActiveCustomerId] = useState<string>("cust-karim");
  const [cards, setCards] = useState<LoyaltyCardRecord[]>(() =>
    isLiveSupabase ? [] : SAMPLE_CARDS,
  );
  const [staff, setStaff] = useState<StaffMember[]>(() =>
    isLiveSupabase ? [] : SAMPLE_STAFF,
  );
  const [activity, setActivity] = useState<ActivityTransaction[]>(() =>
    isLiveSupabase ? [] : SAMPLE_ACTIVITY,
  );
  const [notificationLogs, setNotificationLogs] = useState<NotificationDeliveryLog[]>(() =>
    isLiveSupabase ? [] : SAMPLE_NOTIFICATION_LOGS,
  );
  const [ownerAccounts, setOwnerAccounts] = useState<OwnerAccount[]>(() =>
    isLiveSupabase ? [] : INITIAL_OWNER_ACCOUNTS,
  );
  const [accessGrants, setAccessGrants] = useState<AccessGrantRecord[]>([]);
  const [activeOwnerId, setActiveOwnerId] = useState<string | null>(
    isLiveSupabase ? null : "owner-barber-club",
  );
  const [hydrated, setHydrated] = useState(false);
  const [authReady, setAuthReady] = useState(!isLiveSupabase);
  const [isOwnerAuthenticated, setIsOwnerAuthenticated] = useState(false);
  const [hasActiveAccess, setHasActiveAccess] = useState(!isLiveSupabase);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [viewer, setViewer] = useState<Viewer>({ kind: "owner", name: "", permissions: ALL_PERMISSIONS });
  const [features, setFeatures] = useState<FeatureFlags>(ALL_FEATURES);
  const [switches, setSwitches] = useState<FeatureFlags>(ALL_FEATURES);
  const [planInfo, setPlanInfo] = useState<PlanInfo | null>(null);
  const [demoTeam, setDemoTeam] = useState<TeamMember[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cardsPaged, setCardsPaged] = useState(false);
  const [cardsTotal, setCardsTotal] = useState(0);
  const [workspaceTotals, setWorkspaceTotals] = useState<WorkspaceTotals | null>(null);
  const [dueCardIds, setDueCardIds] = useState<string[] | null>(null);
  const pendingPatchRef = useRef<Record<string, unknown>>({});
  const saveTimerRef = useRef<number | null>(null);

  const uniqueId = (prefix: string) =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `${prefix}-${crypto.randomUUID().slice(0, 8)}`
      : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const setDirectionInstant = (dir: DesignDirection) => {
    // Apply DOM attribute synchronously for 0ms visual latency (no waiting on React commit)
    if (typeof document !== "undefined") {
      document.documentElement.dataset.direction = dir;
    }
    try {
      window.localStorage.setItem("walaa_direction", dir);
    } catch {
      // Ignore storage errors
    }
    setDirection(dir);
  };

  const setLocaleInstant = (loc: Locale) => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = loc;
      document.documentElement.dir = loc === "ar" ? "rtl" : "ltr";
    }
    try {
      window.localStorage.setItem("walaa_locale", loc);
    } catch {
      // Ignore storage errors
    }
    setLocale(loc);
  };

  useEffect(() => {
    try {
      const savedDir = window.localStorage.getItem("walaa_direction");
      const savedLocale = window.localStorage.getItem("walaa_locale");
      if (savedDir === "daylight" || savedDir === "nocturne") {
        document.documentElement.dataset.direction = savedDir;
        setDirection(savedDir);
      }
      if (savedLocale === "en" || savedLocale === "ar") {
        document.documentElement.lang = savedLocale;
        document.documentElement.dir = savedLocale === "ar" ? "rtl" : "ltr";
        setLocale(savedLocale);
      }
      // Clean up legacy test storage so demo starts fresh
      window.localStorage.removeItem("walaa_demo_state_v1");
      window.localStorage.removeItem("walaa_demo_state_v2");
      if (!isLiveSupabase) {
        const rawDemo = window.localStorage.getItem("walaa_demo_state_v3");
        if (rawDemo) {
          const parsed = JSON.parse(rawDemo) as Partial<{
            activeBusinessSlug: string;
            businesses: Business[];
            customers: CustomerProfile[];
            activeCustomerId: string;
            cards: LoyaltyCardRecord[];
            staff: StaffMember[];
            ownerAccounts: OwnerAccount[];
            accessGrants: AccessGrantRecord[];
            activeOwnerId: string | null;
          }>;
          if (parsed.activeBusinessSlug) setActiveBusinessSlug(parsed.activeBusinessSlug);
          if (Array.isArray(parsed.businesses) && parsed.businesses.length > 0) {
            setBusinesses(parsed.businesses);
          }
          if (Array.isArray(parsed.customers) && parsed.customers.length > 0) {
            setCustomers(parsed.customers);
          }
          if (parsed.activeCustomerId) setActiveCustomerId(parsed.activeCustomerId);
          if (Array.isArray(parsed.cards) && parsed.cards.length > 0) {
            setCards(parsed.cards);
          }
          if (Array.isArray(parsed.staff) && parsed.staff.length > 0) {
            setStaff(parsed.staff);
          }
          if (Array.isArray(parsed.ownerAccounts) && parsed.ownerAccounts.length > 0) {
            setOwnerAccounts(parsed.ownerAccounts);
          }
          if (Array.isArray(parsed.accessGrants)) {
            setAccessGrants(parsed.accessGrants);
          }
          if (parsed.activeOwnerId !== undefined) {
            setActiveOwnerId(parsed.activeOwnerId);
          }
        }
      }
    } catch {
      // Ignore storage access or malformed JSON errors in private browsing
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated || isLiveSupabase) return;
    try {
      window.localStorage.setItem(
        "walaa_demo_state_v3",
        JSON.stringify({
          activeBusinessSlug,
          businesses,
          customers,
          activeCustomerId,
          cards,
          staff,
          ownerAccounts,
          accessGrants,
          activeOwnerId,
        }),
      );
    } catch {
      // Ignore quota/private browsing errors
    }
  }, [
    hydrated,
    activeBusinessSlug,
    businesses,
    customers,
    activeCustomerId,
    cards,
    staff,
    ownerAccounts,
    accessGrants,
    activeOwnerId,
  ]);

  const activeBusiness = useMemo(
    () =>
      businesses.find((b) => b.slug === activeBusinessSlug) ??
      businesses[0] ??
      SAMPLE_BUSINESSES[0],
    [businesses, activeBusinessSlug],
  );

  const syncFromSupabase = useCallback(async () => {
    const sb = getBrowserSupabase();
    if (!sb) {
      setAuthReady(true);
      return;
    }
    try {
      const {
        data: { session },
      } = await sb.auth.getSession();
      if (!session?.user) {
        setIsOwnerAuthenticated(false);
        setHasActiveAccess(false);
        setIsAdminUser(false);
        setAuthReady(true);
        return;
      }
      setIsOwnerAuthenticated(true);
      const { data, error } = await sb.rpc("owner_get_workspace");
      if (error || !data || !data.profile) {
        setHasActiveAccess(false);
        setAuthReady(true);
        return;
      }

      const profile = data.profile as {
        id: string;
        role: string;
        kind?: "owner" | "staff";
        access_expires_at: string | null;
        full_name?: string | null;
        username?: string | null;
        staff_role?: StaffRole | null;
        permissions?: Partial<Record<StaffPermission, boolean>> | null;
      };
      if (profile.kind === "staff") {
        const perms = { ...ALL_PERMISSIONS };
        for (const k of Object.keys(perms) as StaffPermission[]) perms[k] = Boolean(profile.permissions?.[k]);
        setViewer({
          kind: "staff",
          name: String(profile.full_name ?? ""),
          username: profile.username ?? null,
          staffRole: profile.staff_role ?? null,
          permissions: perms,
        });
      } else {
        setViewer({ kind: "owner", name: String(profile.full_name ?? ""), permissions: ALL_PERMISSIONS });
      }
      const isAdmin = profile.role === "admin";
      const active =
        isAdmin ||
        (profile.access_expires_at !== null &&
          new Date(profile.access_expires_at).getTime() > Date.now());
      setIsAdminUser(isAdmin);
      setHasActiveAccess(active);
      setActiveOwnerId(profile.id);

      if (data.business) {
        const b = data.business as Record<string, unknown>;
        const p = (data.program ?? {}) as Record<string, unknown>;
        const mappedBiz: Business = {
          id: String(b.id),
          slug: String(b.slug),
          category: (b.category as BusinessCategory) || "barbershop",
          name: String(b.name || "My Shop"),
          nameAr: String(b.name_ar || b.name || "محلي"),
          monogram: String(b.name || "W").slice(0, 2).toUpperCase(),
          cardTheme: "obsidian",
          neighborhood: String(b.address || ""),
          neighborhoodAr: String(b.address_ar || b.address || ""),
          stampsRequired: Number(p.stamps_required ?? 5),
          rewardTitle: String(p.reward_title ?? "Free Reward"),
          rewardTitleAr: String(p.reward_title_ar ?? "مكافأة مجانية"),
          stampCooldownMinutes: Number(p.stamp_cooldown_minutes ?? 10),
          remindersEnabled: Boolean(b.reminders_enabled ?? true),
          inactivityDays: Number(b.inactivity_days ?? 20),
          minDaysBetweenReminders: Number(b.min_days_between_reminders ?? 7),
          reminderMessage: String(b.reminder_message ?? ""),
          reminderMessageAr: String(b.reminder_message_ar ?? ""),
          reminderHour: Number(b.reminder_hour ?? 18),
          smartReminders: b.smart_reminders !== false,
          missYouEnabled: b.miss_you_enabled !== false,
          missYouMessage: String(b.miss_you_message ?? ""),
          missYouMessageAr: String(b.miss_you_message_ar ?? ""),
          birthdayRemindersEnabled: false,
          birthdayMessage: "",
          birthdayMessageAr: "",
        };
        const feats = parseFeatures(data.features);
        const catalog = (data.catalog ?? {}) as Record<string, unknown>;
        mappedBiz.stampMode = feats.service_stamps ? "service" : "visit";
        mappedBiz.menu = parseServices(catalog.services);
        mappedBiz.gifts = parseGifts(catalog.gifts);
        setFeatures(feats);
        setSwitches(parseFeatures(data.switches));
        const plan = (data.plan ?? null) as Record<string, unknown> | null;
        setPlanInfo(
          plan
            ? {
                id: String(plan.id),
                name: String(plan.name ?? plan.id),
                nameAr: String(plan.nameAr ?? plan.name ?? plan.id),
                features: parseFeatures(plan.features),
              }
            : null,
        );
        setBusinesses([mappedBiz]);
        setActiveBusinessSlug(mappedBiz.slug);

        const rawCards = Array.isArray(data.cards) ? (data.cards as Record<string, unknown>[]) : [];
        const rawDue = Array.isArray(data.due) ? (data.due as Record<string, unknown>[]) : [];
        const customerById = new Map<string, CustomerProfile>();
        const cardById = new Map<string, LoyaltyCardRecord>();
        for (const row of [...rawCards, ...rawDue]) {
          // Due rows come last so their reminder stage is kept
          const { customer, card } = mapServerCard(row, mappedBiz.inactivityDays);
          customerById.set(customer.id, customer);
          cardById.set(card.id, card);
        }
        setCustomers([...customerById.values()]);
        // Keep the server's order (most recent first); due-only rows go last
        setCards([...cardById.values()]);
        setDueCardIds(rawDue.map((r) => String(r.id)));
        setCardsPaged(Boolean(data.cardsPaged));
        setCardsTotal(Number(data.cardsTotal ?? rawCards.length));
        const tot = (data.totals ?? null) as Record<string, unknown> | null;
        setWorkspaceTotals(
          tot
            ? {
                clients: Number(tot.clients ?? 0),
                visits: Number(tot.visits ?? 0),
                returning: Number(tot.returning ?? 0),
                giftsReady: Number(tot.giftsReady ?? 0),
                giftsRedeemed: Number(tot.giftsRedeemed ?? 0),
              }
            : null,
        );

        const rawLogs = Array.isArray(data.logs) ? (data.logs as Record<string, unknown>[]) : [];
        setNotificationLogs(
          rawLogs.map((l) => ({
            id: String(l.id),
            businessId: mappedBiz.id,
            customerName: String(l.customerName || ""),
            customerNameAr: String(l.customerName || ""),
            kind: (l.kind as NotificationDeliveryLog["kind"]) || "inactivity_reminder",
            channel: (l.channel as NotificationDeliveryLog["channel"]) || "web_push",
            status: (l.status as NotificationDeliveryLog["status"]) || "sent",
            preview: String(l.preview || ""),
            previewAr: String(l.preview || ""),
            sentAtLabel: String(l.createdAt || "").slice(0, 10),
            sentAtLabelAr: String(l.createdAt || "").slice(0, 10),
          })),
        );
      }
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    if (!isLiveSupabase) return;
    void syncFromSupabase();
    const sb = getBrowserSupabase();
    if (!sb) return;
    const {
      data: { subscription },
    } = sb.auth.onAuthStateChange(() => {
      void syncFromSupabase();
    });
    return () => subscription.unsubscribe();
  }, [isLiveSupabase, syncFromSupabase]);

  const signOutOwner = useCallback(async () => {
    const sb = getBrowserSupabase();
    if (sb) {
      await sb.auth.signOut();
    }
    setIsOwnerAuthenticated(false);
    setHasActiveAccess(false);
    setIsAdminUser(false);
    setActiveOwnerId(null);
    setViewer({ kind: "owner", name: "", permissions: ALL_PERMISSIONS });
    setFeatures(ALL_FEATURES);
    setSwitches(ALL_FEATURES);
    setPlanInfo(null);
    if (isLiveSupabase) {
      setBusinesses([]);
      setCustomers([]);
      setCards([]);
      setNotificationLogs([]);
      setCardsPaged(false);
      setCardsTotal(0);
      setWorkspaceTotals(null);
      setDueCardIds(null);
    }
  }, [isLiveSupabase]);

  const reportError = useCallback(
    (ar: string, en: string) => setActionError(locale === "ar" ? ar : en),
    [locale],
  );

  const flushBusinessSaves = useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const { reminderHour, smartReminders, missYouEnabled, missYouMessage, missYouMessageAr, ...patch } =
      pendingPatchRef.current as Partial<Business>;
    pendingPatchRef.current = {};
    const sb = getBrowserSupabase();
    if (!sb || !isOwnerAuthenticated) return true;
    if (
      smartReminders !== undefined ||
      missYouEnabled !== undefined ||
      missYouMessage !== undefined ||
      missYouMessageAr !== undefined
    ) {
      const { data: optRes, error: optErr } = await sb.rpc("owner_set_reminder_options", {
        p_smart: smartReminders ?? null,
        p_miss_you: missYouEnabled ?? null,
        p_miss_you_message: missYouMessage ?? null,
        p_miss_you_message_ar: missYouMessageAr ?? null,
      });
      if (optErr || !optRes?.ok) {
        reportError(
          optRes?.code === "INVALID_MESSAGE" ? "اكتب نص رسالة «وحشتنا» (لحد ٥٠٠ حرف)" : "ماقدرناش نحفظ إعدادات التذكير",
          optRes?.code === "INVALID_MESSAGE"
            ? "Write the “we miss you” message (up to 500 characters)"
            : "Couldn't save the reminder settings",
        );
        void syncFromSupabase();
        return false;
      }
    }
    if (reminderHour !== undefined) {
      const { data: hourRes, error: hourErr } = await sb.rpc("owner_set_reminder_hour", { p_hour: reminderHour });
      if (hourErr || !hourRes?.ok) {
        reportError("ماقدرناش نحفظ ميعاد التنبيهات", "Couldn't save the reminder time");
        return false;
      }
    }
    if (Object.keys(patch).length === 0) return true;
    const { data, error } = await sb.rpc("owner_update_settings", {
      p_name: patch.name ?? null,
      p_name_ar: patch.nameAr ?? null,
      p_address: patch.neighborhood ?? null,
      p_address_ar: patch.neighborhoodAr ?? null,
      p_stamps_required: patch.stampsRequired ?? null,
      p_reward_title: patch.rewardTitle ?? null,
      p_reward_title_ar: patch.rewardTitleAr ?? null,
      p_reminders_enabled: patch.remindersEnabled ?? null,
      p_inactivity_days: patch.inactivityDays ?? null,
      p_reminder_message: patch.reminderMessage ?? null,
      p_reminder_message_ar: patch.reminderMessageAr ?? null,
    });
    if (error || !data?.ok) {
      reportError(
        "ماقدرناش نحفظ التعديلات — اتأكد من النت أو من تفعيل الاشتراك",
        "Couldn't save your changes — check your connection or subscription",
      );
      void syncFromSupabase();
      return false;
    }
    return true;
  }, [isOwnerAuthenticated, reportError, syncFromSupabase]);

  // Save pending edits if the owner closes or backgrounds the app mid-typing
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flushBusinessSaves();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [flushBusinessSaves]);

  const updateBusiness = (businessId: string, patch: Partial<Business>) => {
    setBusinesses((prev) =>
      prev.map((b) => (b.id === businessId ? { ...b, ...patch } : b)),
    );
    if (!getBrowserSupabase() || !isOwnerAuthenticated) return;
    // One save ~0.8s after the last keystroke instead of one request per key
    pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void flushBusinessSaves();
    }, 800);
  };

  const isLiveCardId = (cardId: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cardId);

  const registerBusinessDemo: AppStateContextValue["registerBusinessDemo"] = ({
    name,
    neighborhood,
    category,
    stampsRequired,
    rewardTitle,
  }) => {
    const preset = CATEGORY_PRESETS[category];
    const cleanName = name.trim().slice(0, 50) || (locale === "ar" ? preset.labelAr : preset.labelEn);
    const cleanHood = neighborhood.trim().slice(0, 50) || (locale === "ar" ? "القاهرة" : "Cairo");
    const cleanReward =
      rewardTitle.trim().slice(0, 50) ||
      (locale === "ar" ? preset.rewardTitleAr : preset.rewardTitleEn);
    const baseSlug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || `shop-${Date.now().toString(36).slice(-4)}`;
    const slug = businesses.some((b) => b.slug === baseSlug)
      ? `${baseSlug}-${Date.now().toString(36).slice(-3)}`
      : baseSlug;

    const newBizId = uniqueId("biz");
    const newBusiness: Business = {
      id: newBizId,
      slug,
      category,
      name: cleanName,
      nameAr: cleanName,
      monogram: cleanName.slice(0, 2).toUpperCase(),
      cardTheme: "obsidian",
      neighborhood: cleanHood,
      neighborhoodAr: cleanHood,
      stampsRequired: Math.min(12, Math.max(2, stampsRequired)),
      rewardTitle: cleanReward,
      rewardTitleAr: cleanReward,
      stampCooldownMinutes: 10,
      remindersEnabled: true,
      inactivityDays: preset.inactivityDays,
      minDaysBetweenReminders: 7,
      reminderMessage: preset.reminderEn,
      reminderMessageAr: preset.reminderAr,
      birthdayRemindersEnabled: false,
      birthdayMessage: "Happy Birthday from {shop}! Drop by this week for a special treat.",
      birthdayMessageAr: "كل سنة وأنت طيب من {shop}! شرفنا الأسبوع ده بهدية خاصة.",
      latitude: null,
      longitude: null,
      geofenceRadiusM: null,
    };

    const ownerOperator: StaffMember = {
      id: uniqueId("staff"),
      businessId: newBizId,
      role: "owner",
      displayName: "Owner",
      displayNameAr: "صاحب المحل",
      demoPin: "123456",
      isActive: true,
      stampsIssuedCount: 0,
      lastActiveLabel: "Just now",
      lastActiveLabelAr: "الآن",
    };

    setBusinesses((prev) => [newBusiness, ...prev]);
    setStaff((prev) => [ownerOperator, ...prev]);
    setActiveBusinessSlug(slug);
    return newBusiness;
  };

  const signUpOwnerPendingDemo: AppStateContextValue["signUpOwnerPendingDemo"] = ({
    shopName,
    neighborhood,
    category,
    ownerName,
    email,
    phoneWa,
  }) => {
    const preset = CATEGORY_PRESETS[category];
    const biz = registerBusinessDemo({
      name: shopName,
      neighborhood: neighborhood ?? "",
      category,
      stampsRequired: preset.stampsRequired,
      rewardTitle: locale === "ar" ? preset.rewardTitleAr : preset.rewardTitleEn,
    });
    const newOwner: OwnerAccount = {
      id: uniqueId("owner"),
      businessId: biz.id,
      ownerName: ownerName.trim() || shopName.trim(),
      email: email.trim().toLowerCase(),
      phoneWa: phoneWa.trim(),
      accessExpiresAt: null, // Always pending WhatsApp approval first!
      createdAt: new Date().toISOString(),
    };
    setOwnerAccounts((prev) => [newOwner, ...prev]);
    setActiveOwnerId(newOwner.id);
    return { owner: newOwner, business: biz };
  };

  const signInOwnerDemo = (email: string): OwnerAccount | null => {
    const clean = email.trim().toLowerCase();
    const found = ownerAccounts.find((o) => o.email.toLowerCase() === clean) ?? null;
    if (found) {
      setActiveOwnerId(found.id);
      const biz = businesses.find((b) => b.id === found.businessId);
      if (biz) setActiveBusinessSlug(biz.slug);
    }
    return found;
  };

  const grantOwnerAccessDemo: AppStateContextValue["grantOwnerAccessDemo"] = ({
    ownerId,
    durationDays,
    paymentMethod = "instapay",
    amountEgp = 0,
    paymentRef = "",
  }) => {
    const target = ownerAccounts.find((o) => o.id === ownerId);
    if (!target) return null;
    const baseTime =
      target.accessExpiresAt && new Date(target.accessExpiresAt).getTime() > Date.now()
        ? new Date(target.accessExpiresAt).getTime()
        : Date.now();
    const nextExpires = new Date(baseTime + durationDays * DAY_MS).toISOString();
    const updated: OwnerAccount = { ...target, accessExpiresAt: nextExpires };
    setOwnerAccounts((prev) => prev.map((o) => (o.id === ownerId ? updated : o)));

    const grant: AccessGrantRecord = {
      id: uniqueId("grant"),
      ownerId,
      businessId: target.businessId,
      ownerEmail: target.email,
      paymentMethod,
      paymentRef: paymentRef.trim(),
      amountEgp,
      durationDays,
      grantedAt: new Date().toISOString(),
      expiresAt: nextExpires,
    };
    setAccessGrants((prev) => [grant, ...prev]);
    return updated;
  };

  const revokeOwnerAccessDemo = (ownerId: string) => {
    setOwnerAccounts((prev) =>
      prev.map((o) => (o.id === ownerId ? { ...o, accessExpiresAt: null } : o)),
    );
  };

  const redeemAccessCodeDemo = (ownerId: string, code: string) => {
    const clean = code.trim().toUpperCase();
    if (clean !== "WALAA-VIP" && clean !== "WALAA-30") {
      return { ok: false };
    }
    const updated = grantOwnerAccessDemo({
      ownerId,
      durationDays: 30,
      paymentMethod: "free",
      paymentRef: `CODE:${clean}`,
    });
    return updated ? { ok: true, expiresAt: updated.accessExpiresAt ?? undefined } : { ok: false };
  };

  const enrollCustomerDemo: AppStateContextValue["enrollCustomerDemo"] = ({
    businessId,
    rawPhone,
    fullName,
  }) => {
    const normalized = normalizeEgyptPhone(rawPhone);
    if (!normalized) {
      return { ok: false, code: "INVALID_PHONE" };
    }

    const business = businesses.find((b) => b.id === businessId) ?? businesses[0];
    const existingCustomer = customers.find((c) => c.phoneE164 === normalized);

    if (existingCustomer && existingCustomer.id !== activeCustomerId) {
      // Never expose another user's existing card solely from typing a phone number
      return { ok: false, code: "EXISTING_NEEDS_RECOVERY" };
    }

    if (existingCustomer) {
      const existingCard = cards.find(
        (c) => c.customerId === existingCustomer.id && c.businessId === business.id,
      );
      if (existingCard) {
        return { ok: true, card: existingCard, businessSlug: business.slug };
      }
      const newCard: LoyaltyCardRecord = {
        id: uniqueId("card"),
        businessId: business.id,
        customerId: existingCustomer.id,
        qrToken: generateOpaqueQrToken(),
        currentStamps: 0,
        rewardsAvailable: 0,
        totalRewardsRedeemed: 0,
        totalVisits: 0,
        lastVisitAt: new Date().toISOString(),
        notificationsEnabled: true,
        reminderStatus: "scheduled",
        daysSinceLastVisit: 0,
      };
      setCards((prev) => [newCard, ...prev]);
      return { ok: true, card: newCard, businessSlug: business.slug };
    }

    const customerId = uniqueId("cust");
    const cleanName = fullName?.trim().slice(0, 60) || null;
    const newCustomer: CustomerProfile = {
      id: customerId,
      phoneE164: normalized,
      phoneDisplay: formatPhoneLocal(normalized),
      fullName: cleanName,
      fullNameAr: cleanName,
      globalPushEnabled: true,
    };

    const newCard: LoyaltyCardRecord = {
      id: uniqueId("card"),
      businessId: business.id,
      customerId,
      qrToken: generateOpaqueQrToken(),
      currentStamps: 0,
      rewardsAvailable: 0,
      totalRewardsRedeemed: 0,
      totalVisits: 0,
      lastVisitAt: new Date().toISOString(),
      notificationsEnabled: true,
      reminderStatus: "scheduled",
      daysSinceLastVisit: 0,
    };

    setCustomers((prev) => [newCustomer, ...prev]);
    setCards((prev) => [newCard, ...prev]);
    setActiveCustomerId(customerId);
    return { ok: true, card: newCard, businessSlug: business.slug };
  };

  const addCustomerManuallyDemo: AppStateContextValue["addCustomerManuallyDemo"] = ({
    businessId,
    rawPhone,
    fullName,
    grantFirstStamp = true,
  }) => {
    const normalized = normalizeEgyptPhone(rawPhone);
    if (!normalized) {
      return { ok: false, code: "INVALID_PHONE" };
    }

    const business = businesses.find((b) => b.id === businessId) ?? businesses[0];
    const existingCustomer = customers.find((c) => c.phoneE164 === normalized);
    const cleanName = fullName?.trim().slice(0, 50) || null;

    if (existingCustomer) {
      const existingCard = cards.find(
        (c) => c.customerId === existingCustomer.id && c.businessId === business.id,
      );
      if (existingCard) {
        return { ok: false, code: "ALREADY_EXISTS" };
      }
      const newCard: LoyaltyCardRecord = {
        id: uniqueId("card"),
        businessId: business.id,
        customerId: existingCustomer.id,
        qrToken: generateOpaqueQrToken(),
        currentStamps: grantFirstStamp ? 1 : 0,
        rewardsAvailable: 0,
        totalRewardsRedeemed: 0,
        totalVisits: grantFirstStamp ? 1 : 0,
        lastVisitAt: new Date().toISOString(),
        notificationsEnabled: true,
        reminderStatus: "scheduled",
        daysSinceLastVisit: 0,
      };
      setCards((prev) => [newCard, ...prev]);
      const sb = getBrowserSupabase();
      if (sb && isOwnerAuthenticated) {
        void sb
          .rpc("owner_add_customer", {
            p_phone_e164: normalized,
            p_full_name: cleanName,
            p_grant_first_stamp: grantFirstStamp,
          })
          .then(({ data, error }) => {
            if (error || !data?.ok) {
              reportError(
                data?.code === "ALREADY_EXISTS" ? "العميل ده مسجل بالفعل في محلك" : "ماقدرناش نضيف العميل — جرب تاني",
                data?.code === "ALREADY_EXISTS" ? "This client is already registered at your shop" : "Couldn't add the client — please try again",
              );
            }
            void syncFromSupabase();
          });
      }
      return { ok: true, card: newCard };
    }

    const customerId = uniqueId("cust");
    const newCustomer: CustomerProfile = {
      id: customerId,
      phoneE164: normalized,
      phoneDisplay: formatPhoneLocal(normalized),
      fullName: cleanName,
      fullNameAr: cleanName,
      globalPushEnabled: true,
    };

    const newCard: LoyaltyCardRecord = {
      id: uniqueId("card"),
      businessId: business.id,
      customerId,
      qrToken: generateOpaqueQrToken(),
      currentStamps: grantFirstStamp ? 1 : 0,
      rewardsAvailable: 0,
      totalRewardsRedeemed: 0,
      totalVisits: grantFirstStamp ? 1 : 0,
      lastVisitAt: new Date().toISOString(),
      notificationsEnabled: true,
      reminderStatus: "scheduled",
      daysSinceLastVisit: 0,
    };

    setCustomers((prev) => [newCustomer, ...prev]);
    setCards((prev) => [newCard, ...prev]);
    const sb = getBrowserSupabase();
    if (sb && isOwnerAuthenticated) {
      void sb
        .rpc("owner_add_customer", {
          p_phone_e164: normalized,
          p_full_name: cleanName,
          p_grant_first_stamp: grantFirstStamp,
        })
        .then(({ data, error }) => {
          if (error || !data?.ok) {
            reportError(
              data?.code === "ALREADY_EXISTS" ? "العميل ده مسجل بالفعل في محلك" : "ماقدرناش نضيف العميل — جرب تاني",
              data?.code === "ALREADY_EXISTS" ? "This client is already registered at your shop" : "Couldn't add the client — please try again",
            );
          }
          void syncFromSupabase();
        });
    }
    return { ok: true, card: newCard };
  };

  const deleteCustomerCardDemo = (cardId: string) => {
    setCards((prev) => prev.filter((c) => c.id !== cardId));
    const sb = getBrowserSupabase();
    if (sb && isOwnerAuthenticated && isLiveCardId(cardId)) {
      void sb.rpc("owner_delete_card", { p_card_id: cardId }).then(({ data, error }) => {
        if (error || !data?.ok) {
          reportError("ماقدرناش نحذف العميل — جرب تاني", "Couldn't delete the client — please try again");
          void syncFromSupabase();
        }
      });
    }
  };

  const issueStampDemo: AppStateContextValue["issueStampDemo"] = ({
    cardId,
    staffId,
    source,
    services,
  }) => {
    const targetCard = cards.find((c) => c.id === cardId);
    if (!targetCard) return { ok: false };
    if (isLiveSupabase && !isLiveCardId(cardId)) {
      reportError("العميل لسه بيتسجل — استنى ثانية وجرب تاني", "This client is still being saved — try again in a second");
      return { ok: false };
    }
    const business = businesses.find((b) => b.id === targetCard.businessId);
    const staffMember = staffId ? staff.find((s) => s.id === staffId) : undefined;
    const customer = customers.find((c) => c.id === targetCard.customerId);
    if (!business || !customer) return { ok: false };

    const serviceMode = business.stampMode === "service";
    let delta = 1;
    let gift: string | null = null;
    let next: { currentStamps: number; rewardsAvailable: number; rewardUnlocked: boolean };
    if (serviceMode) {
      const picks = (services ?? []).filter((p) => (business.menu ?? []).some((m) => m.id === p.id));
      if (!picks.length) return { ok: false };
      delta = Math.min(
        100,
        picks.reduce((sum, p) => sum + (business.menu ?? []).find((m) => m.id === p.id)!.stamps * Math.max(1, p.qty), 0),
      );
      const after = targetCard.currentStamps + delta;
      gift =
        (business.gifts ?? [])
          .filter((g) => g.cost > targetCard.currentStamps && g.cost <= after)
          .sort((a, b) => b.cost - a.cost)[0]?.title ?? null;
      next = { currentStamps: after, rewardsAvailable: targetCard.rewardsAvailable, rewardUnlocked: gift !== null };
    } else {
      next = applyStampTransition(targetCard.currentStamps, targetCard.rewardsAvailable, business.stampsRequired);
    }

    const updatedCard: LoyaltyCardRecord = {
      ...targetCard,
      currentStamps: next.currentStamps,
      rewardsAvailable: next.rewardsAvailable,
      totalVisits: targetCard.totalVisits + 1,
      lastVisitAt: new Date().toISOString(),
      daysSinceLastVisit: 0,
      reminderStatus: targetCard.notificationsEnabled ? "scheduled" : "muted",
    };

    setCards((prev) => prev.map((c) => (c.id === cardId ? updatedCard : c)));
    const sb = getBrowserSupabase();
    if (sb && isOwnerAuthenticated && isLiveCardId(cardId)) {
      void sb
        .rpc("owner_issue_stamp", {
          p_card_id: cardId,
          p_override_cooldown: true,
          p_source: source ?? "phone",
          p_services: serviceMode ? (services ?? []).map((p) => ({ id: p.id, qty: Math.max(1, p.qty) })) : null,
        })
        .then(({ data, error }) => {
          if (error || !data?.ok) {
            reportError(
              "الختم ماتسجلش — اتأكد من النت أو من تفعيل الاشتراك",
              "The stamp wasn't saved — check your connection or subscription",
            );
            void syncFromSupabase();
            return;
          }
          // A stamp may have queued a "stamp added" / "gift ready" notification
          flushPushQueue();
          setDueCardIds((prev) => (prev ? prev.filter((id) => id !== cardId) : prev));
          // Patch just this card from the server's answer (no full re-download)
          setCards((prev) =>
            prev.map((c) =>
              c.id === cardId
                ? {
                    ...c,
                    currentStamps: Number(data.current_stamps ?? c.currentStamps),
                    rewardsAvailable: Number(data.rewards_available ?? c.rewardsAvailable),
                  }
                : c,
            ),
          );
        });
    }
    if (staffMember) {
      setStaff((prev) =>
        prev.map((s) =>
          s.id === staffMember.id
            ? {
                ...s,
                stampsIssuedCount: s.stampsIssuedCount + 1,
                lastActiveLabel: "Just now",
                lastActiveLabelAr: "الآن",
              }
            : s,
        ),
      );
    }

    const newTx: ActivityTransaction = {
      id: uniqueId("tx"),
      businessId: business.id,
      cardId: targetCard.id,
      customerName: customer.fullName ?? customer.phoneDisplay,
      customerNameAr: customer.fullNameAr ?? customer.fullName ?? customer.phoneDisplay,
      customerPhoneMasked: maskPhone(customer.phoneE164),
      staffName: staffMember?.displayName ?? "Owner",
      staffNameAr: staffMember?.displayNameAr ?? "صاحب المحل",
      type: "stamp_add",
      stampsAfter: updatedCard.currentStamps,
      stampsRequired: business.stampsRequired,
      createdAtLabel: "Just now",
      createdAtLabelAr: "الآن",
    };
    setActivity((prev) => [newTx, ...prev]);

    if (next.rewardUnlocked) {
      const log: NotificationDeliveryLog = {
        id: uniqueId("notif"),
        businessId: business.id,
        customerName: customer.fullName ?? customer.phoneDisplay,
        customerNameAr: customer.fullNameAr ?? customer.fullName ?? customer.phoneDisplay,
        kind: "reward_unlocked",
        channel: "web_push",
        status: updatedCard.notificationsEnabled ? "sent" : "skipped",
        preview: `Reward unlocked: ${business.rewardTitle} is ready at ${business.name}.`,
        previewAr: `مكافأتك جاهزة: ${business.rewardTitleAr} متاحة في ${business.nameAr}.`,
        sentAtLabel: "Just now",
        sentAtLabelAr: "الآن",
      };
      setNotificationLogs((prev) => [log, ...prev]);
    }

    return { ok: true, rewardUnlocked: next.rewardUnlocked, card: updatedCard, delta, gift };
  };

  const redeemRewardDemo: AppStateContextValue["redeemRewardDemo"] = ({
    cardId,
    staffId,
  }) => {
    const targetCard = cards.find((c) => c.id === cardId);
    if (!targetCard || targetCard.rewardsAvailable < 1) return { ok: false };
    const business = businesses.find((b) => b.id === targetCard.businessId);
    const staffMember = staffId ? staff.find((s) => s.id === staffId) : undefined;
    const customer = customers.find((c) => c.id === targetCard.customerId);
    if (!business || !customer) return { ok: false };

    const updatedCard: LoyaltyCardRecord = {
      ...targetCard,
      rewardsAvailable: targetCard.rewardsAvailable - 1,
      totalRewardsRedeemed: targetCard.totalRewardsRedeemed + 1,
    };
    setCards((prev) => prev.map((c) => (c.id === cardId ? updatedCard : c)));
    const sb = getBrowserSupabase();
    if (sb && isOwnerAuthenticated && isLiveCardId(cardId)) {
      void sb.rpc("owner_redeem_reward", { p_card_id: cardId }).then(({ data, error }) => {
        if (error || !data?.ok) {
          reportError("المكافأة ماتسجلتش — جرب تاني", "The reward redemption wasn't saved — please try again");
          void syncFromSupabase();
          return;
        }
        setCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? { ...c, rewardsAvailable: Number(data.rewards_available ?? c.rewardsAvailable) }
              : c,
          ),
        );
      });
    }

    const newTx: ActivityTransaction = {
      id: uniqueId("tx"),
      businessId: business.id,
      cardId: targetCard.id,
      customerName: customer.fullName ?? customer.phoneDisplay,
      customerNameAr: customer.fullNameAr ?? customer.fullName ?? customer.phoneDisplay,
      customerPhoneMasked: maskPhone(customer.phoneE164),
      staffName: staffMember?.displayName ?? "Owner",
      staffNameAr: staffMember?.displayNameAr ?? "صاحب المحل",
      type: "reward_redeem",
      stampsAfter: updatedCard.currentStamps,
      stampsRequired: business.stampsRequired,
      rewardTitle: business.rewardTitle,
      rewardTitleAr: business.rewardTitleAr,
      createdAtLabel: "Just now",
      createdAtLabelAr: "الآن",
    };
    setActivity((prev) => [newTx, ...prev]);
    return { ok: true, card: updatedCard };
  };

  const toggleCardNotifications = (cardId: string) => {
    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              notificationsEnabled: !c.notificationsEnabled,
              reminderStatus: !c.notificationsEnabled ? "scheduled" : "muted",
            }
          : c,
      ),
    );
  };

  const toggleStaffActive = (staffId: string) => {
    setStaff((prev) =>
      prev.map((s) => (s.id === staffId ? { ...s, isActive: !s.isActive } : s)),
    );
  };

  const resetStaffPinDemo = (staffId: string, newPin: string) => {
    setStaff((prev) =>
      prev.map((s) => (s.id === staffId ? { ...s, demoPin: newPin } : s)),
    );
  };

  const addStaffDemo = (businessId: string, displayName: string, pin: string) => {
    const item: StaffMember = {
      id: uniqueId("staff"),
      businessId,
      role: "staff",
      displayName,
      displayNameAr: displayName,
      demoPin: pin,
      isActive: true,
      stampsIssuedCount: 0,
      lastActiveLabel: "Never",
      lastActiveLabelAr: "لم يسجل بعد",
    };
    setStaff((prev) => [item, ...prev]);
  };

  /** Merge server card rows into local state (search results, scanned cards). */
  const mergeServerCards = useCallback(
    (rows: Record<string, unknown>[]) => {
      const inactivity = activeBusiness?.inactivityDays ?? 20;
      const mapped = rows.map((r) => mapServerCard(r, inactivity));
      if (mapped.length === 0) return [] as string[];
      setCustomers((prev) => {
        const byId = new Map(prev.map((c) => [c.id, c]));
        for (const m of mapped) byId.set(m.customer.id, m.customer);
        return [...byId.values()];
      });
      setCards((prev) => {
        const incoming = new Map(mapped.map((m) => [m.card.id, m.card]));
        // Rows from other lists don't carry the due list's reminder stage: keep it
        const next = prev.map((c) => {
          const inc = incoming.get(c.id);
          if (!inc) return c;
          return inc.reminderStage
            ? inc
            : { ...inc, reminderStage: c.reminderStage, reminderDays: c.reminderDays, reminderLearned: c.reminderLearned };
        });
        for (const m of mapped) if (!prev.some((c) => c.id === m.card.id)) next.push(m.card);
        return next;
      });
      return mapped.map((m) => m.card.id);
    },
    [activeBusiness?.inactivityDays],
  );

  const searchCards = useCallback<AppStateContextValue["searchCards"]>(
    async (query, offset) => {
      const sb = getBrowserSupabase();
      if (!sb || !isOwnerAuthenticated) return null;
      const { data, error } = await sb.rpc("owner_search_cards", {
        p_query: query,
        p_offset: offset,
        p_limit: 50,
      });
      if (error || !data) return null;
      const ids = mergeServerCards(Array.isArray(data.cards) ? data.cards : []);
      return { ids, total: Number(data.total ?? ids.length) };
    },
    [isOwnerAuthenticated, mergeServerCards],
  );

  const findCardByCode = useCallback<AppStateContextValue["findCardByCode"]>(
    async (code) => {
      const sb = getBrowserSupabase();
      if (!sb || !isOwnerAuthenticated) {
        // Demo mode: match the end of a sample card id
        const clean = code.replace(/[^0-9a-z]/gi, "").toUpperCase();
        const found = cards.find((c) => (c.stampCode ?? "").toUpperCase() === clean);
        return found
          ? { ok: true, cardId: found.id, stampedRecently: false }
          : { ok: false, code: "NOT_FOUND" };
      }
      const { data, error } = await sb.rpc("owner_find_card_by_code", { p_code: code });
      if (error || !data) return { ok: false, code: "NETWORK" };
      if (!data.ok) {
        const c = String(data.code);
        return { ok: false, code: c === "OTHER_SHOP" || c === "INVALID_CODE" ? c : "NOT_FOUND" };
      }
      const [cardId] = mergeServerCards([data.card]);
      return { ok: true, cardId, stampedRecently: Boolean(data.stampedRecently) };
    },
    [cards, isOwnerAuthenticated, mergeServerCards],
  );

  const markWhatsappReminded = useCallback<AppStateContextValue["markWhatsappReminded"]>(
    async (cardId) => {
      setDueCardIds((prev) => (prev ? prev.filter((id) => id !== cardId) : prev));
      setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, reminderStatus: "sent", reminderStage: undefined } : c)));
      const sb = getBrowserSupabase();
      if (!sb || !isOwnerAuthenticated || !isLiveCardId(cardId)) return true;
      const { data, error } = await sb.rpc("owner_mark_whatsapp_reminded", { p_card_id: cardId });
      if (error || !data?.ok) {
        reportError("ماقدرناش نسجل التذكير", "Couldn't record the reminder");
        void syncFromSupabase();
        return false;
      }
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isOwnerAuthenticated, reportError, syncFromSupabase],
  );

  const deleteRecentCustomers = useCallback<AppStateContextValue["deleteRecentCustomers"]>(
    async (hours, dryRun) => {
      const sb = getBrowserSupabase();
      if (!sb || !isOwnerAuthenticated) {
        // Demo mode has no sign-up times; nothing to clean
        return 0;
      }
      const { data, error } = await sb.rpc("owner_delete_recent_customers", {
        p_hours: hours,
        p_dry_run: dryRun,
      });
      if (error || !data?.ok) {
        reportError("ماقدرناش نكمل العملية", "Couldn't complete that");
        return null;
      }
      if (!dryRun) void syncFromSupabase();
      return Number(data.count ?? 0);
    },
    [isOwnerAuthenticated, reportError, syncFromSupabase],
  );

  const getOverview = useCallback<AppStateContextValue["getOverview"]>(async () => {
    const sb = getBrowserSupabase();
    if (sb && isOwnerAuthenticated) {
      const { data, error } = await sb.rpc("owner_get_overview");
      if (error || !data) return null;
      const late = Array.isArray(data.late) ? (data.late as Record<string, unknown>[]) : [];
      const almost = Array.isArray(data.almost) ? (data.almost as Record<string, unknown>[]) : [];
      mergeServerCards([...late, ...almost]);
      const nums = (o: Record<string, unknown> | undefined) => ({
        visits: Number(o?.visits ?? 0),
        stamps: Number(o?.stamps ?? 0),
        gifts: Number(o?.gifts ?? 0),
        newClients: Number(o?.newClients ?? 0),
      });
      return {
        today: nums(data.today),
        lastWeek: nums(data.lastWeek),
        late: late.map((r) => ({
          cardId: String(r.id),
          expectedAt: String(r.expectedAt),
          usualMinute: r.usualMinute == null ? null : Number(r.usualMinute),
          usualGapDays: r.usualGapDays == null ? null : Number(r.usualGapDays),
        })),
        almost: almost.map((r) => String(r.id)),
        regulars: Number(data.regulars ?? 0),
      };
    }
    // Demo: build a believable picture from the sample cards
    const own = cards.filter((c) => c.businessId === activeBusiness.id);
    const today = own.filter((c) => c.daysSinceLastVisit === 0);
    const now = Date.now();
    const late = own
      .filter((c) => c.daysSinceLastVisit >= 1 && c.daysSinceLastVisit <= 9 && c.totalVisits >= 3)
      .slice(0, 4)
      .map((c, i) => ({
        cardId: c.id,
        expectedAt: new Date(now - (i + 1) * 5 * 3_600_000).toISOString(),
        usualMinute: [900, 1110, 600, 780][i % 4],
        usualGapDays: [1, 7, 3, 14][i % 4],
      }));
    return {
      today: {
        visits: today.length,
        stamps: today.length,
        gifts: Math.min(1, today.length),
        newClients: own.filter((c) => c.totalVisits <= 1).length,
      },
      lastWeek: { visits: Math.max(0, today.length - 1), stamps: Math.max(0, today.length - 1), gifts: 0, newClients: 1 },
      late,
      almost: own.filter((c) => c.currentStamps === activeBusiness.stampsRequired - 1).map((c) => c.id),
      regulars: late.length + 2,
    };
  }, [isOwnerAuthenticated, mergeServerCards, cards, activeBusiness]);

  const getActivity = useCallback<AppStateContextValue["getActivity"]>(
    async ({ before, memberId, day }) => {
      const sb = getBrowserSupabase();
      if (sb && isOwnerAuthenticated) {
        const { data, error } = await sb.rpc("owner_get_activity", {
          p_before: before ?? null,
          p_limit: 40,
          p_member: memberId ?? null,
          p_day: day ?? null,
        });
        if (error || !data) return null;
        return {
          events: (Array.isArray(data.events) ? data.events : []) as ActivityEvent[],
          members: Array.isArray(data.members) ? data.members : [],
          hasMore: Boolean(data.hasMore),
        };
      }
      // Demo: the sample ledger, spaced out over today
      if (before) return { events: [], members: [], hasMore: false };
      const now = Date.now();
      const owner = { id: "demo-owner", name: isOwnerAuthenticated ? "Owner" : "صاحب المحل", role: "owner" as const, active: true };
      const team = [owner, ...staff
        .filter((m) => m.businessId === activeBusiness.id && m.role === "staff")
        .map((m) => ({ id: m.id, name: locale === "ar" ? m.displayNameAr : m.displayName, role: "staff" as const, active: m.isActive }))];
      const sources: StampSource[] = ["counter_qr", "staff_scan", "phone"];
      const events: ActivityEvent[] = activity
        .filter((a) => a.businessId === activeBusiness.id)
        .map((a, i) => {
          const who = team[i % team.length];
          return {
            id: a.id,
            at: new Date(now - (i * 23 + 4) * 60_000).toISOString(),
            kind: a.type === "reward_redeem" ? ("redeem" as const) : ("stamp" as const),
            cardId: a.cardId,
            customerName: locale === "ar" ? a.customerNameAr : a.customerName,
            phone: a.customerPhoneMasked,
            memberId: who.id,
            memberName: who.name,
            memberRole: who.role,
            source: a.type === "reward_redeem" ? null : sources[i % sources.length],
            delta: 1,
            stampsAfter: a.stampsAfter,
            notification:
              a.type === "stamp_add" && i % 2 === 0
                ? { kind: "stamp_added", status: "sent", title: activeBusiness.nameAr, body: "✓", sentAt: new Date(now - (i * 23 + 4) * 60_000 + 4000).toISOString() }
                : null,
          };
        });
      const filtered = events.filter((e) => !memberId || e.memberId === memberId);
      return { events: day ? filtered.filter((e) => e.at.slice(0, 10) === day) : filtered, members: team, hasMore: false };
    },
    [isOwnerAuthenticated, staff, activeBusiness, activity, locale],
  );

  const can = useCallback((permission: StaffPermission) => viewer.permissions[permission] === true, [viewer]);

  const mapTeamMember = (raw: Record<string, unknown>): TeamMember => {
    const perms = { ...ALL_PERMISSIONS };
    const rp = (raw.permissions ?? {}) as Record<string, unknown>;
    for (const k of Object.keys(perms) as StaffPermission[]) perms[k] = rp[k] === true;
    return {
      id: String(raw.id),
      name: String(raw.name ?? ""),
      email: (raw.email as string | null) ?? null,
      username: (raw.username as string | null) ?? null,
      role: raw.role === "owner" ? "owner" : "staff",
      staffRole: raw.staffRole === "manager" ? "manager" : raw.staffRole === "cashier" ? "cashier" : null,
      permissions: perms,
      active: raw.active !== false,
      hasLogin: Boolean(raw.hasLogin),
      createdAt: String(raw.createdAt ?? ""),
      lastActionAt: (raw.lastActionAt as string | null) ?? null,
      stampsToday: Number(raw.stampsToday ?? 0),
    };
  };

  const DEMO_PRESETS: TeamList["presets"] = {
    cashier: { stamp: true, redeem: true, add_customers: true, view_customers: false, delete_customers: false, send_reminders: false, view_reports: false, edit_settings: false },
    manager: { ...ALL_PERMISSIONS },
  };

  const errCode = (e: { message?: string } | null | undefined, fallback = "FAILED") =>
    e?.message?.match(/[A-Z_]{6,}/)?.[0] ?? fallback;

  const redeemGift = useCallback<AppStateContextValue["redeemGift"]>(
    async ({ cardId, giftId }) => {
      const card = cards.find((c) => c.id === cardId);
      const biz = businesses.find((b) => b.id === card?.businessId);
      const gift = biz?.gifts?.find((g) => g.id === giftId);
      if (!card || !gift) return { ok: false, code: "GIFT_NOT_FOUND" };
      if (card.currentStamps < gift.cost) return { ok: false, code: "NOT_ENOUGH_STAMPS" };
      const sb = getBrowserSupabase();
      if (sb && isOwnerAuthenticated && isLiveCardId(cardId)) {
        const { data, error } = await sb.rpc("owner_redeem_gift", { p_card_id: cardId, p_gift_id: giftId });
        if (error || !data?.ok) return { ok: false, code: data?.code ?? errCode(error) };
        setCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? { ...c, currentStamps: Number(data.current_stamps), totalRewardsRedeemed: c.totalRewardsRedeemed + 1 }
              : c,
          ),
        );
        return { ok: true };
      }
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId
            ? { ...c, currentStamps: c.currentStamps - gift.cost, totalRewardsRedeemed: c.totalRewardsRedeemed + 1 }
            : c,
        ),
      );
      return { ok: true };
    },
    [cards, businesses, isOwnerAuthenticated],
  );

  const applyFeatures = useCallback((feats: FeatureFlags) => {
    setFeatures(feats);
    setBusinesses((prev) =>
      prev.map((b) => ({ ...b, stampMode: feats.service_stamps ? "service" : "visit" })),
    );
  }, []);

  const setFeature = useCallback<AppStateContextValue["setFeature"]>(
    async (key, on) => {
      const sb = getBrowserSupabase();
      if (sb && isOwnerAuthenticated) {
        const { data, error } = await sb.rpc("owner_set_feature", { p_key: key, p_on: on });
        if (error || !data?.ok) return { ok: false, code: data?.code ?? errCode(error) };
        applyFeatures(parseFeatures(data.features));
        setSwitches(parseFeatures(data.switches));
        return { ok: true };
      }
      if (key === "service_stamps" && on && !(businesses[0]?.menu ?? []).length) return { ok: false, code: "NEED_SERVICES" };
      setSwitches((prev) => ({ ...prev, [key]: on }));
      applyFeatures({ ...features, [key]: on });
      return { ok: true };
    },
    [isOwnerAuthenticated, businesses, features, applyFeatures],
  );

  const saveCatalog = useCallback<AppStateContextValue["saveCatalog"]>(
    async (services, gifts) => {
      const sb = getBrowserSupabase();
      if (sb && isOwnerAuthenticated) {
        const { data, error } = await sb.rpc("owner_save_catalog", { p_services: services, p_gifts: gifts });
        if (error || !data?.ok) return { ok: false, code: data?.code ?? errCode(error), row: data?.row };
        const cat = (data.catalog ?? {}) as Record<string, unknown>;
        setBusinesses((prev) =>
          prev.map((b) => ({ ...b, menu: parseServices(cat.services), gifts: parseGifts(cat.gifts) })),
        );
        return { ok: true };
      }
      if (features.service_stamps && !services.length) return { ok: false, code: "NEED_SERVICES" };
      const withIds = services.map((sv) => ({ ...sv, id: sv.id ?? uniqueId("svc") }));
      setBusinesses((prev) =>
        prev.map((b) =>
          b.id === activeBusiness.id
            ? {
                ...b,
                menu: withIds,
                gifts: gifts ? parseGifts(gifts.map((g) => ({ ...g, id: g.id ?? uniqueId("gift") }))) : b.gifts,
              }
            : b,
        ),
      );
      return { ok: true };
    },
    [isOwnerAuthenticated, features, activeBusiness.id],
  );

  const listTeam = useCallback<AppStateContextValue["listTeam"]>(async () => {
    const sb = getBrowserSupabase();
    if (sb && isOwnerAuthenticated) {
      const { data, error } = await sb.rpc("owner_list_staff");
      if (error || !data) return null;
      const presets = (data.presets ?? {}) as Record<string, Record<string, boolean>>;
      return {
        staff: (Array.isArray(data.staff) ? data.staff : []).map((m: Record<string, unknown>) => mapTeamMember(m)),
        presets: {
          cashier: { ...DEMO_PRESETS.cashier, ...(presets.cashier ?? {}) },
          manager: { ...DEMO_PRESETS.manager, ...(presets.manager ?? {}) },
        },
      };
    }
    const owner: TeamMember = {
      id: "demo-owner", name: locale === "ar" ? "صاحب المحل" : "Owner", email: null, username: null, role: "owner", staffRole: null,
      permissions: ALL_PERMISSIONS, active: true, hasLogin: true, createdAt: new Date().toISOString(), lastActionAt: null, stampsToday: 0,
    };
    return { staff: [owner, ...demoTeam], presets: DEMO_PRESETS };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwnerAuthenticated, demoTeam, locale]);

  const staffApi = useCallback(async (body: Record<string, unknown>) => {
    const sb = getBrowserSupabase();
    const token = sb ? (await sb.auth.getSession()).data.session?.access_token : null;
    if (!token) return { ok: false as const, code: "NOT_AUTHENTICATED" };
    try {
      const res = await fetch("/api/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; member?: Record<string, unknown> };
      if (!res.ok || !json.ok) return { ok: false as const, code: json.code ?? "FAILED" };
      return { ok: true as const, member: json.member };
    } catch {
      return { ok: false as const, code: "NETWORK" };
    }
  }, []);

  const createStaff = useCallback<AppStateContextValue["createStaff"]>(
    async (input) => {
      if (getBrowserSupabase() && isOwnerAuthenticated) {
        const r = await staffApi({ action: "create", ...input });
        if (!r.ok) return r;
        return { ok: true, member: mapTeamMember(r.member ?? {}) };
      }
      if (demoTeam.some((m) => m.email === input.email)) return { ok: false, code: "EMAIL_TAKEN" };
      const member: TeamMember = {
        id: uniqueId("member"), name: input.name, email: input.email, username: null, role: "staff", staffRole: input.staffRole,
        permissions: input.permissions ?? DEMO_PRESETS[input.staffRole], active: true, hasLogin: true,
        createdAt: new Date().toISOString(), lastActionAt: null, stampsToday: 0,
      };
      setDemoTeam((prev) => [...prev, member]);
      return { ok: true, member };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isOwnerAuthenticated, staffApi, demoTeam],
  );

  const updateStaff = useCallback<AppStateContextValue["updateStaff"]>(
    async (memberId, patch) => {
      const sb = getBrowserSupabase();
      if (sb && isOwnerAuthenticated) {
        const { data, error } = await sb.rpc("owner_update_staff", {
          p_member_id: memberId,
          p_name: patch.name ?? null,
          p_staff_role: patch.staffRole ?? null,
          p_permissions: patch.permissions ?? null,
          p_active: patch.active ?? null,
        });
        if (error || !data) return { ok: false, code: error?.message.match(/[A-Z_]{6,}/)?.[0] ?? "FAILED" };
        return { ok: true, member: mapTeamMember(data as Record<string, unknown>) };
      }
      let updated: TeamMember | null = null;
      setDemoTeam((prev) =>
        prev.map((m) => {
          if (m.id !== memberId) return m;
          const role = patch.staffRole ?? m.staffRole ?? "cashier";
          updated = {
            ...m,
            name: patch.name ?? m.name,
            staffRole: role,
            permissions: patch.permissions ?? (patch.staffRole && patch.staffRole !== m.staffRole ? DEMO_PRESETS[role] : m.permissions),
            active: patch.active ?? m.active,
          };
          return updated;
        }),
      );
      const found = demoTeam.find((m) => m.id === memberId);
      return found ? { ok: true, member: updated ?? found } : { ok: false, code: "STAFF_NOT_FOUND" };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isOwnerAuthenticated, demoTeam],
  );

  const resetStaffPassword = useCallback<AppStateContextValue["resetStaffPassword"]>(
    async (memberId, password) => {
      if (getBrowserSupabase() && isOwnerAuthenticated) {
        const r = await staffApi({ action: "password", memberId, password });
        return r.ok ? { ok: true } : { ok: false, code: r.code };
      }
      return { ok: true };
    },
    [isOwnerAuthenticated, staffApi],
  );

  const setStaffEmail = useCallback<AppStateContextValue["setStaffEmail"]>(
    async (memberId, email) => {
      if (getBrowserSupabase() && isOwnerAuthenticated) {
        const r = await staffApi({ action: "email", memberId, email });
        return r.ok ? { ok: true } : { ok: false, code: r.code };
      }
      if (demoTeam.some((m) => m.id !== memberId && m.email === email)) return { ok: false, code: "EMAIL_TAKEN" };
      setDemoTeam((prev) => prev.map((m) => (m.id === memberId ? { ...m, email } : m)));
      return { ok: true };
    },
    [isOwnerAuthenticated, staffApi, demoTeam],
  );

  return (
    <AppStateContext.Provider
      value={{
        direction,
        setDirection: setDirectionInstant,
        locale,
        setLocale: setLocaleInstant,
        activeBusinessSlug,
        setActiveBusinessSlug,
        businesses,
        activeBusiness,
        customers,
        activeCustomerId,
        cards,
        staff,
        activity,
        notificationLogs,
        ownerAccounts,
        accessGrants,
        activeOwnerId,
        isLiveSupabase,
        authReady,
        isOwnerAuthenticated,
        hasActiveAccess,
        isAdminUser,
        syncFromSupabase,
        signOutOwner,
        actionError,
        clearActionError: () => setActionError(null),
        flushBusinessSaves,
        applyCardUpdate: (cardId: string, patch: Partial<LoyaltyCardRecord>) =>
          setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, ...patch } : c))),
        cardsPaged,
        cardsTotal,
        workspaceTotals,
        dueCardIds,
        searchCards,
        findCardByCode,
        markWhatsappReminded,
        deleteRecentCustomers,
        getOverview,
        getActivity,
        viewer,
        can,
        listTeam,
        createStaff,
        updateStaff,
        resetStaffPassword,
        setStaffEmail,
        updateBusiness,
        registerBusinessDemo,
        signUpOwnerPendingDemo,
        signInOwnerDemo,
        grantOwnerAccessDemo,
        revokeOwnerAccessDemo,
        redeemAccessCodeDemo,
        enrollCustomerDemo,
        addCustomerManuallyDemo,
        deleteCustomerCardDemo,
        issueStampDemo,
        redeemRewardDemo,
        redeemGift,
        features,
        planInfo,
        switches,
        setFeature,
        saveCatalog,
        toggleCardNotifications,
        toggleStaffActive,
        resetStaffPinDemo,
        addStaffDemo,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error("useAppState must be used within AppStateProvider");
  }
  return ctx;
}
