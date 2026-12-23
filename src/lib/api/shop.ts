import { callRpc } from "./client";

/** What the shop switched on for its cards */
export function getShopInfo() {
  return callRpc<{ firstStampGift?: boolean }>("owner_get_shop_info");
}

export function setFirstStampGift(on: boolean) {
  return callRpc("owner_update_settings", { p_first_stamp_gift: on });
}
