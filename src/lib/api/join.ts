import { callRpc } from "./client";

export interface JoinDone {
  qrToken: string;
  businessSlug: string;
  /** Joined from the counter code, so the first stamp is already on the card */
  stamped: boolean;
}

export function joinShop(slug: string, phone: string, name: string | null, claim: string | null) {
  return callRpc<JoinDone>("public_enroll_customer", {
    p_slug: slug,
    p_phone_e164: phone,
    p_full_name: name,
    p_claim_token: claim,
  });
}

/** Keep a scanned counter code alive while its customer types their number. */
export function holdCode(slug: string, claim: string) {
  return callRpc("public_hold_stamp_token", { p_slug: slug, p_token: claim });
}

/** New phone: ask the cashier whose code was scanned to hand the old card over. */
export function askForCard(slug: string, phone: string, claim: string) {
  return callRpc<{ request: string; expiresAt: string }>("public_request_recovery", {
    p_slug: slug,
    p_phone_e164: phone,
    p_claim_token: claim,
  });
}

export function checkAsk(request: string) {
  return callRpc<{ status: "waiting" | "approved" | "denied" | "expired"; qrToken?: string }>("public_check_recovery", {
    p_request: request,
  });
}

// A reload while waiting for the cashier must not lose the question
const ASK_KEY = (slug: string) => `walaa_card_ask_${slug}`;

export function rememberAsk(slug: string, request: string | null) {
  try {
    if (request) window.sessionStorage.setItem(ASK_KEY(slug), request);
    else window.sessionStorage.removeItem(ASK_KEY(slug));
  } catch {
    // Private mode: a reload just starts again
  }
}

export function rememberedAsk(slug: string): string | null {
  try {
    return window.sessionStorage.getItem(ASK_KEY(slug));
  } catch {
    return null;
  }
}
