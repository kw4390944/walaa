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

export interface ShopDetails {
  shop: AdminShop;
  staffCount: number;
  lastLoginAt: string | null;
  payments: Payment[];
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
export const getAdminLog = () => callRpc<{ log: LogEntry[] }>("admin_get_system");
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

type ContactState = { stage: Stage; followUpOn: string | null; snoozedUntil: string | null };

/** "I called them": out of the list for a few days */
export const markContacted = (contactId: string, days: number) =>
  callRpc<{ noteId: string; before: ContactState }>("admin_add_note", { p_contact_id: contactId, p_kind: "call", p_body: null, p_snooze_days: days });
export const saveContact = (contactId: string, patch: Partial<ContactState>) => callRpc("admin_save_contact", { p_id: contactId, p_patch: patch });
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
