/**
 * "Did you send it?": opening WhatsApp doesn't mean the message was sent, so the person is asked
 * when they come back, and only a yes is written down. Kept on the device because a phone may
 * close the app while WhatsApp is open.
 */
export type WaKind = "almost" | "gift";

export interface WaAsk {
  cardId: string;
  businessId: string;
  name: string;
  kind?: WaKind;
  at: number;
}

const KEY = "tany_wa_ask";
const OPENED = "tany:wa-opened";
const SENT = "tany:wa-sent";
const STALE_MS = 6 * 3_600_000;

export function openedWhatsApp(ask: Omit<WaAsk, "at">) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...ask, at: Date.now() }));
  } catch {
    // Private browsing: the question still shows, it just doesn't survive a restart
  }
  window.dispatchEvent(new CustomEvent(OPENED, { detail: { ...ask, at: Date.now() } }));
}

export function waitingAsk(businessId: string): WaAsk | null {
  try {
    const ask = JSON.parse(localStorage.getItem(KEY) ?? "null") as WaAsk | null;
    return ask && ask.businessId === businessId && Date.now() - ask.at < STALE_MS ? ask : null;
  } catch {
    return null;
  }
}

export function closeAsk(sentCardId?: string) {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept
  }
  if (sentCardId) window.dispatchEvent(new CustomEvent(SENT, { detail: sentCardId }));
}

function listen<T>(name: string, fn: (detail: T) => void) {
  const on = (e: Event) => fn((e as CustomEvent<T>).detail);
  window.addEventListener(name, on);
  return () => window.removeEventListener(name, on);
}

export const onWhatsAppOpened = (fn: (ask: WaAsk) => void) => listen(OPENED, fn);
export const onWhatsAppSent = (fn: (cardId: string) => void) => listen(SENT, fn);
