import { callRpc } from "./client";

/** Changes whenever the card does. Null: this card no longer exists. */
export function getCardVersion(token: string) {
  return callRpc<string | null>("public_get_card_version", { p_qr_token: token });
}

/** The card and its shop, as the database keeps them. `map…` in lib/card-map.ts reads them. */
export function getCard(token: string) {
  return callRpc<{ card: Record<string, unknown>; business: Record<string, unknown> }>("public_get_card_by_token", {
    p_qr_token: token,
  });
}

export interface CardEvent {
  id: string;
  at: string;
  /** friend: a stamp because someone they invited came. welcome: the shop's free first stamp */
  kind: "visit" | "gift" | "friend" | "welcome";
  stamps: number;
  title: string | null;
  titleAr: string | null;
}

/** The last 60 visits and gifts, newest first. */
export function getCardHistory(token: string) {
  return callRpc<CardEvent[]>("public_get_card_history", { p_qr_token: token });
}

export function updateMyName(token: string, name: string) {
  return callRpc<{ name: string }>("public_update_my_name", { p_qr_token: token, p_name: name });
}

/** Erases the customer from this shop: card, stamps, gifts, name and number. */
export function deleteMyCard(token: string) {
  return callRpc("public_delete_my_card", { p_qr_token: token });
}

/** The code for "send to a friend" links: never the card's own secret. */
export function getShareCode(token: string) {
  return callRpc<{ code: string }>("public_get_share_code", { p_qr_token: token });
}
