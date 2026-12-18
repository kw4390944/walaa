"use client";

import { getBrowserSupabase } from "@/lib/supabase-live";
import { isRunningStandalone } from "@/lib/use-install";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

export type PushResult = "ok" | "denied" | "unsupported" | "needs-install" | "not-configured" | "error";

export function isPushConfigured(): boolean {
  return VAPID_PUBLIC_KEY.length > 20;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** iPhone only allows web push from the home-screen app (iOS 16.4+). */
export function pushNeedsInstall(): boolean {
  if (typeof window === "undefined") return false;
  // iPads report themselves as Macs; a touch screen gives them away
  const ios =
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return ios && !isRunningStandalone();
}

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!isPushSupported()) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

/** True when this device already has a live push subscription. */
export async function hasDeviceSubscription(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== "granted") return false;
  const reg = await getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return Boolean(sub);
}

/** Ask permission, subscribe this device and save it against the customer's card. */
export async function subscribeCardToPush(cardQrToken: string, lang: "ar" | "en"): Promise<PushResult> {
  if (!isPushConfigured()) return "not-configured";
  if (pushNeedsInstall()) return "needs-install";
  if (!isPushSupported()) return "unsupported";

  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";

  const reg = await getRegistration();
  if (!reg) return "unsupported";
  await navigator.serviceWorker.ready;

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(VAPID_PUBLIC_KEY),
      });
    }
    const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    const sb = getBrowserSupabase();
    if (!sb || !json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return "error";
    const { data, error } = await sb.rpc("public_save_push_subscription", {
      p_card_qr_token: cardQrToken,
      p_endpoint: json.endpoint,
      p_p256dh: json.keys.p256dh,
      p_auth: json.keys.auth,
      p_lang: lang,
      p_user_agent: navigator.userAgent.slice(0, 300),
    });
    return !error && (data as { ok?: boolean } | null)?.ok ? "ok" : "error";
  } catch {
    return "error";
  }
}

/** Stop notifications from this shop on this device. */
export async function unsubscribeCardFromPush(cardQrToken: string): Promise<boolean> {
  const sb = getBrowserSupabase();
  if (!sb) return false;
  const reg = await getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  const { data, error } = await sb.rpc("public_remove_push_subscription", {
    p_card_qr_token: cardQrToken,
    p_endpoint: sub?.endpoint ?? "",
  });
  return !error && Boolean((data as { ok?: boolean } | null)?.ok);
}

/** Ask the server to send queued notifications now (after a stamp). Fire and forget. */
export function flushPushQueue(): void {
  if (typeof window === "undefined") return;
  void fetch("/api/push/flush", { method: "POST", keepalive: true }).catch(() => {});
}
