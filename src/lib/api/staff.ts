import { callRpc, type RpcResult } from "./client";
import { generateOpaqueQrToken } from "@/lib/domain";
import { getBrowserSupabase } from "@/lib/supabase-live";
import type { ServicePick } from "@/lib/types";

type Row = Record<string, unknown>;

/** A customer's card as the counter shows it */
export interface CounterCard {
  id: string;
  name: string | null;
  phone: string;
  stamps: number;
  required: number;
  rewards: { id: string | null; title: string; titleAr: string }[];
  rewardsAvailable: number;
  /** The untouched answer, for the rest of the app */
  row: Row;
}

export interface StampDone {
  card: CounterCard;
  txId: string | null;
  delta: number;
  double: boolean;
  /** Earned by this very stamp */
  earned: boolean;
  /** Stamps per service: the gift this stamp paid for */
  gift: string | null;
  repeated: boolean;
}

export interface MyDay {
  count: number;
  last: {
    id: string;
    at: string;
    type: "stamp_add" | "reward_redeem";
    delta: number;
    name: string;
    gift: string | null;
    reversed: boolean;
    canUndo: boolean;
  }[];
}

export const newRequestId = generateOpaqueQrToken;

export function readCard(row: Row): CounterCard {
  const rewards = Array.isArray(row.rewards) ? (row.rewards as Row[]) : [];
  return {
    id: String(row.id),
    name: row.customerName ? String(row.customerName) : null,
    phone: String(row.phoneE164 ?? ""),
    stamps: Number(row.currentStamps ?? 0),
    required: Number(row.stampsRequired ?? 0),
    rewards: rewards.map((r) => ({ id: String(r.id), title: String(r.title ?? ""), titleAr: String(r.titleAr ?? r.title ?? "") })),
    rewardsAvailable: Number(row.rewardsAvailable ?? 0),
    row,
  };
}

/** The card that comes along with an answer, also when the answer is a question */
export function cardOf(res: RpcResult<Row>): CounterCard | null {
  const card = res.data?.card;
  return card && typeof card === "object" ? readCard(card as Row) : null;
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

function timed(name: string, args: Row): Promise<RpcResult<Row>> {
  return Promise.race([
    callRpc<Row>(name, args),
    wait(10_000).then((): RpcResult<Row> => ({ ok: false, code: "NETWORK" })),
  ]);
}

/**
 * For calls that are safe to repeat (they carry a request id, or change nothing twice).
 * One quiet second try: the first answer may have been lost after the server had saved it.
 */
async function sure(name: string, args: Row): Promise<RpcResult<Row>> {
  const first = await timed(name, args);
  if (first.ok || first.code !== "NETWORK") return first;
  await wait(700);
  return timed(name, args);
}

export function readStamp(data: Row): StampDone {
  return {
    card: readCard(data.card as Row),
    txId: data.transaction_id ? String(data.transaction_id) : null,
    delta: Number(data.delta ?? 1),
    double: data.double === true,
    earned: Number(data.rewards_earned ?? 0) > 0,
    gift: data.gift ? String(data.gift) : null,
    repeated: data.repeated === true,
  };
}

export interface StampInput {
  /** Either the scanned code or a card the person picked */
  code?: string;
  cardId?: string;
  services?: ServicePick[];
  confirm?: boolean;
  requestId: string;
}

export function giveStamp({ code, cardId, services, confirm, requestId }: StampInput) {
  const common = { p_services: services ?? null, p_confirm_cooldown: confirm ?? false, p_request_id: requestId };
  return code
    ? sure("staff_scan_stamp", { p_code: code, ...common })
    : sure("owner_issue_stamp", { p_card_id: cardId, p_source: "phone", ...common });
}

export function giveReward(cardId: string, rewardId: string | null, requestId: string) {
  return sure("owner_redeem_reward", { p_card_id: cardId, p_reward_id: rewardId, p_request_id: requestId });
}

export function giveGift(cardId: string, giftId: string, requestId: string) {
  return sure("owner_redeem_gift", { p_card_id: cardId, p_gift_id: giftId, p_request_id: requestId });
}

export async function undo(txId: string): Promise<RpcResult<Row>> {
  const res = await sure("owner_undo_transaction", { p_tx_id: txId });
  // The first try worked and only its answer was lost
  return !res.ok && res.code === "ALREADY_UNDONE" ? { ok: true, data: {} } : res;
}

/** Not repeated by itself: a second try answers ALREADY_EXISTS and the screen offers the stamp */
export function addCustomer(phoneE164: string, name: string, stamp: boolean) {
  return timed("owner_add_customer", { p_phone_e164: phoneE164, p_full_name: name.trim() || null, p_grant_first_stamp: stamp });
}

export function findByCode(code: string) {
  return sure("owner_find_card_by_code", { p_code: code });
}

export function getCard(cardId: string) {
  return sure("staff_get_card", { p_card_id: cardId });
}

export async function searchCounter(query: string): Promise<CounterCard[] | null> {
  const res = await sure("owner_search_cards", { p_query: query, p_offset: 0, p_limit: 20 });
  if (!res.ok) return null;
  return Array.isArray(res.data.cards) ? (res.data.cards as Row[]).map(readCard) : [];
}

export async function myDay(): Promise<MyDay | null> {
  const res = await callRpc<Row>("staff_my_day");
  return res.ok ? { count: Number(res.data.count ?? 0), last: (res.data.last ?? []) as MyDay["last"] } : null;
}

export function newLiveCode(services?: ServicePick[]) {
  return timed("owner_create_stamp_token", services ? { p_services: services } : {});
}

export function liveCodeStatus(token: string) {
  return timed("owner_get_stamp_token_status", { p_token: token });
}

/** Yes or no to a customer who asks for their old card on a new phone. A yes also gives the stamp they scanned for. */
export function answerRecovery(requestId: string, approve: boolean) {
  return callRpc<{ approved: boolean; stamped?: boolean }>("owner_answer_recovery", { p_request_id: requestId, p_approve: approve });
}

/** The old password is checked first, so an unlocked phone can't be used to change it. */
export async function changeMyPassword(oldPassword: string, newPassword: string): Promise<"OK" | "WRONG" | "SAME" | "NETWORK"> {
  const sb = getBrowserSupabase();
  if (!sb) return "NETWORK";
  try {
    const { data } = await sb.auth.getSession();
    const email = data.session?.user.email;
    if (!email) return "NETWORK";
    const check = await sb.auth.signInWithPassword({ email, password: oldPassword });
    if (check.error) return check.error.status === 400 ? "WRONG" : "NETWORK";
    const { error } = await sb.auth.updateUser({ password: newPassword });
    if (error) return error.code === "same_password" ? "SAME" : "NETWORK";
    return "OK";
  } catch {
    return "NETWORK";
  }
}
