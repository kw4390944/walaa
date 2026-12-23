import { callRpc } from "./client";

type Row = Record<string, unknown>;

export type CustomerStatus = "pending" | "new" | "regular" | "late" | "away";
export type CustomerFilter = "all" | "new" | "regular" | "late" | "away" | "gift" | "hidden";

export interface CustomerList {
  total: number;
  counts: Record<CustomerFilter, number>;
  /** Card rows, each with a `status` */
  cards: Row[];
}

export interface CustomerEvent {
  id: string;
  at: string;
  kind: "stamp" | "redeem";
  delta: number;
  source: string | null;
  details?: { services?: { name: string; qty: number }[]; gift?: { title: string } } | null;
  giftTitle: string | null;
  giftTitleAr: string | null;
  memberName: string | null;
  reversedAt: string | null;
  reversedByName: string | null;
}

export interface CustomerDetails {
  card: Row;
  /** Minutes after midnight, once they have a usual time */
  usualMinute: number | null;
  history: CustomerEvent[];
}

export function listCustomers(query: string, filter: CustomerFilter, offset: number, limit = 50) {
  return callRpc<CustomerList>("owner_list_customers", { p_query: query, p_filter: filter, p_offset: offset, p_limit: limit });
}

export function getCustomer(cardId: string) {
  return callRpc<CustomerDetails>("owner_get_customer", { p_card_id: cardId });
}

/** What isn't given stays as it is; an empty name or note clears it. */
export function updateCustomer(cardId: string, change: { name?: string; phoneE164?: string; note?: string }) {
  return callRpc("owner_update_customer", {
    p_card_id: cardId,
    p_name: change.name ?? null,
    p_phone: change.phoneE164 ?? null,
    p_note: change.note ?? null,
  });
}

/** Takes them off the lists. Their visits stay in the reports. */
export function hideCustomer(cardId: string) {
  return callRpc("owner_delete_card", { p_card_id: cardId });
}

export function restoreCustomer(cardId: string) {
  return callRpc("owner_restore_card", { p_card_id: cardId });
}
