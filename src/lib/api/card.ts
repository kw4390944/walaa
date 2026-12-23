import { callRpc } from "./client";

/** Changes whenever the card does. Null: this card no longer exists. */
export function getCardVersion(token: string) {
  return callRpc<string | null>("public_get_card_version", { p_qr_token: token });
}
