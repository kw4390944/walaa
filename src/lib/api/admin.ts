import { getBrowserSupabase } from "@/lib/supabase-live";
import type { AdminPlan, BusinessCategory, FeatureFlags, FeatureKey } from "@/lib/types";
import { callRpc, type RpcResult } from "./client";

export type ShopStatus = "active" | "ending" | "expired" | "suspended" | "new";
export type PayStatus = "paid" | "free" | "owed";
export type PayMethod = "instapay" | "vodafone_cash" | "cash" | "other";
export type Stage = "new" | "contacted" | "waiting" | "subscribed" | "not_interested";

export interface AdminShop {
  ownerId: string;
  businessId: string | null;
  slug: string | null;
  ownerName: string;
  shopName: string;
  category: BusinessCategory;
  email: string;
  /** Asked to confirm the email and has not yet */
  emailWaiting: boolean;
  phoneWa: string | null;
  accessExpiresAt: string | null;
  createdAt: string;
  features: FeatureFlags;
  clientCount: number;
  status: ShopStatus;
  /** Days kept for a stopped shop */
  suspendedDays: number;
  suspendedSeconds: number;
  lastStampAt: string | null;
  stampsWeek: number;
  /** Paid for, but no stamp for 7 days */
  idle: boolean;
  lastPaidAt: string | null;
  owed: number;
  unverified: number;
  contactId: string | null;
  stage: Stage | null;
  followUpOn: string | null;
  snoozedUntil: string | null;
  lastContactAt: string | null;
}

export interface Payment {
  id: string;
  ownerId: string | null;
  shopName: string;
  ownerName: string | null;
  phoneWa: string | null;
  status: PayStatus;
  /** False for rows the old one-tap button wrote by itself */
  verified: boolean;
  amount: number | null;
  method: PayMethod | "free" | null;
  ref: string | null;
  days: number;
  grantedAt: string;
  expiresAt: string;
  paidAt: string | null;
  undoneAt: string | null;
  hasReceipt: boolean;
}

export interface AdminHome {
  shops: AdminShop[];
  /** People without a shop whose day to call has come */
  leads: Contact[];
  money: { month: number; payments: number; lastMonth: number; owed: number; unverified: number };
}

export interface LogEntry {
  id: string;
  at: string;
  action: string;
  ownerId: string | null;
  subject: string | null;
  detail: Record<string, unknown>;
}

/** Somebody to follow up: a person who asked on WhatsApp, or a shop */
export interface Contact {
  id: string;
  ownerId: string | null;
  name: string | null;
  shopName: string | null;
  phone: string | null;
  stage: Stage;
  followUpOn: string | null;
  snoozedUntil: string | null;
  createdAt: string;
  lastNote: string | null;
  lastNoteAt: string | null;
  lastContactAt: string | null;
}

/** One line of a shop's or a person's story */
export interface StoryEvent {
  id: string;
  at: string;
  type: string;
  text: string | null;
  detail: Record<string, unknown>;
}

export interface SystemState {
  errorsToday: number;
  errors: { id: string; source: string; area: string | null; message: string; detail: string | null; path: string | null; times: number; lastSeenAt: string; shopName: string | null }[];
  push: { sentToday: number; failedToday: number; sentWeek: number; failedWeek: number; stuck: number };
  /** When alerts last went through the sender; it runs every 15 minutes */
  lastRunAt: string | null;
  backup: { at: string | null; bytes: number | null; failed: string | null };
  dbBytes: number;
  dbLimitBytes: number;
  log: LogEntry[];
}

export interface Announcement {
  id: string;
  body: string;
  at: string;
  live: boolean;
  /** How many owners closed it */
  closed: number;
}

export interface ShopDetails {
  shop: AdminShop;
  staffCount: number;
  lastLoginAt: string | null;
  payments: Payment[];
  timeline: StoryEvent[];
  /** The one renewal that can be taken back */
  undoId: string | null;
}

export interface AdminMoney {
  payments: Payment[];
  /** The last six months, oldest first */
  months: { month: string; total: number }[];
  renewals: AdminShop[];
}

export const getAdminHome = () => callRpc<AdminHome>("admin_get_home");
export const getAdminShop = (ownerId: string) => callRpc<ShopDetails>("admin_get_shop", { p_owner_id: ownerId });
export const getAdminMoney = () => callRpc<AdminMoney>("admin_get_money");
export const getSystem = () => callRpc<SystemState>("admin_get_system");
export const resolveError = (id: string, resolved: boolean) => callRpc("admin_resolve_error", { p_id: id, p_resolved: resolved });
export const getReceipt = (grantId: string) => callRpc<{ image: string } | null>("admin_get_receipt", { p_grant_id: grantId });

export interface RenewInput {
  ownerId: string;
  months: number;
  days: number;
  status: PayStatus;
  amount: number | null;
  method: PayMethod | null;
  ref: string;
  receipt: string | null;
  /** The same id sent twice adds the time once */
  requestId: string;
}

export const renewShop = (r: RenewInput) =>
  callRpc<{ payment: Payment; expiresAt: string }>("admin_renew", {
    p_owner_id: r.ownerId,
    p_status: r.status,
    p_months: r.months,
    p_days: r.days,
    p_amount: r.amount,
    p_method: r.method,
    p_ref: r.ref,
    p_receipt: r.receipt,
    p_request_id: r.requestId,
  });

export const fixPayment = (p: { id: string; status: PayStatus; amount: number | null; method: PayMethod | null; ref: string; paidOn: string | null; receipt: string | null }) =>
  callRpc<{ payment: Payment }>("admin_fix_payment", {
    p_grant_id: p.id,
    p_status: p.status,
    p_amount: p.amount,
    p_method: p.method,
    p_ref: p.ref,
    p_paid_on: p.paidOn,
    p_receipt: p.receipt,
  });

export const undoRenewal = (grantId: string) => callRpc<{ expiresAt: string | null }>("admin_undo_renewal", { p_grant_id: grantId });
export const setEndDate = (ownerId: string, date: string) => callRpc<{ expiresAt: string }>("admin_set_end_date", { p_owner_id: ownerId, p_date: date });
export const suspendShop = (ownerId: string) => callRpc<{ daysKept: number }>("admin_suspend", { p_owner_id: ownerId });
export const resumeShop = (ownerId: string) => callRpc<{ expiresAt: string }>("admin_resume", { p_owner_id: ownerId });

export type ContactState = { stage: Stage; followUpOn: string | null; snoozedUntil: string | null };

/** "I called them": out of the list for a few days */
export const markContacted = (contactId: string, days: number) =>
  callRpc<{ noteId: string; before: ContactState }>("admin_add_note", { p_contact_id: contactId, p_kind: "call", p_body: null, p_snooze_days: days });
export const saveContact = (contactId: string, patch: Partial<ContactState>) => callRpc<{ contact: Contact }>("admin_save_contact", { p_id: contactId, p_patch: patch });
export const addContact = (c: { name: string; shopName: string; phone: string }) => callRpc<{ contact: Contact }>("admin_save_contact", { p_id: null, p_patch: c });
export const deleteContact = (contactId: string) => callRpc("admin_delete_contact", { p_id: contactId });
export const getContacts = () => callRpc<Contact[]>("admin_get_contacts");
export const getNotes = (contactId: string) => callRpc<StoryEvent[]>("admin_get_notes", { p_contact_id: contactId });
export const addNote = (contactId: string, kind: "note" | "call", body: string) =>
  callRpc<{ noteId: string; before: ContactState }>("admin_add_note", { p_contact_id: contactId, p_kind: kind, p_body: body, p_snooze_days: null });
export const deleteNote = (noteId: string) => callRpc("admin_delete_note", { p_id: noteId });

export const getOffer = async (): Promise<RpcResult<AdminPlan>> => {
  const res = await callRpc<{ plans: AdminPlan[] }>("admin_list_plans");
  if (!res.ok) return res;
  // Every new shop starts on this one
  const main = res.data.plans.find((p) => p.id === "pro");
  return main ? { ok: true, data: main } : { ok: false, code: "PLAN_NOT_FOUND" };
};
export const saveOffer = (p: AdminPlan) =>
  callRpc("admin_save_plan", { p_id: p.id, p_name: p.name, p_name_ar: p.nameAr, p_features: p.features, p_price: p.priceEgp });
export const setShopFeature = (ownerId: string, key: FeatureKey, on: boolean) =>
  callRpc<{ features: FeatureFlags }>("admin_set_feature", { p_owner_id: ownerId, p_key: key, p_on: on });

/** Checks that the shop's dashboard can be opened, and writes it in the log */
export const allowShopView = (ownerId: string) => callRpc<{ shopName: string }>("admin_open_view", { p_owner_id: ownerId });

export const getAnnouncements = () => callRpc<{ shops: number; items: Announcement[] }>("admin_list_announcements");
export const sendAnnouncement = (body: string) => callRpc("admin_send_announcement", { p_body: body });
export const endAnnouncement = (id: string) => callRpc("admin_end_announcement", { p_id: id });

/** A one-time link the owner opens to choose a password */
export const makePasswordLink = (ownerId: string) => callRpc<{ token: string; days: number }>("admin_create_invite", { p_owner_id: ownerId });

export interface NewShopInput {
  shopName: string;
  ownerName: string;
  email: string;
  phone: string;
  category: BusinessCategory;
}

/** Making a login needs the server's key, so this one goes through our own route. */
export async function addShop(input: NewShopInput): Promise<RpcResult<{ ownerId: string; token: string | null }>> {
  const session = (await getBrowserSupabase()?.auth.getSession())?.data.session;
  if (!session) return { ok: false, code: "NOT_AUTHENTICATED" };
  try {
    const res = await fetch("/api/admin/shops", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    return data.ok ? { ok: true, data } : { ok: false, code: String(data.code ?? "FAILED") };
  } catch {
    return { ok: false, code: "NETWORK" };
  }
}
