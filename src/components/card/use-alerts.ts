"use client";

import { useCallback, useEffect, useState } from "react";
import { hasDeviceSubscription, isPushConfigured, subscribeCardToPush, unsubscribeCardFromPush, type PushResult } from "@/lib/push-client";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase-live";
import type { LoyaltyCardRecord, Locale } from "@/lib/types";

const ASKED_KEY = (cardId: string) => `walaa_alerts_asked_${cardId}`;

export interface CardAlerts {
  on: boolean;
  busy: boolean;
  /** How the last try to turn them on ended */
  result: PushResult | null;
  /** The first stamp is here and nobody asked about alerts yet */
  shouldAsk: boolean;
  turnOn: () => Promise<void>;
  turnOff: () => Promise<void>;
  /** Answered: never ask about this card again on this phone */
  stopAsking: () => void;
}

/** This card's alerts on this phone. Each shop has its own, so one never speaks for another. */
export function useAlerts(card: LoyaltyCardRecord, locale: Locale): CardAlerts {
  const live = isSupabaseConfigured() && isPushConfigured();
  const [wanted, setWanted] = useState(card.notificationsEnabled);
  const [subscribed, setSubscribed] = useState(Boolean(card.hasPush));
  /** null: still looking */
  const [onDevice, setOnDevice] = useState<boolean | null>(null);
  const [asked, setAsked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PushResult | null>(null);

  useEffect(() => {
    setWanted(card.notificationsEnabled);
    setSubscribed(Boolean(card.hasPush));
  }, [card]);
  useEffect(() => {
    if (live) void hasDeviceSubscription().then(setOnDevice, () => setOnDevice(false));
  }, [live]);
  useEffect(() => {
    try {
      setAsked(window.localStorage.getItem(ASKED_KEY(card.id)) === "1");
    } catch {
      setAsked(false);
    }
  }, [card.id]);

  const stopAsking = useCallback(() => {
    setAsked(true);
    try {
      window.localStorage.setItem(ASKED_KEY(card.id), "1");
    } catch {
      // Private mode: it may ask once more
    }
  }, [card.id]);

  const on = live ? wanted && subscribed && onDevice === true : wanted;

  const turnOn = async () => {
    setBusy(true);
    setResult(null);
    try {
      if (!live) {
        setWanted(true);
        await getBrowserSupabase()?.rpc("public_toggle_card_notifications", { p_card_qr_token: card.qrToken });
        return;
      }
      const res = await subscribeCardToPush(card.qrToken, locale);
      if (res === "ok") {
        setOnDevice(true);
        setSubscribed(true);
        setWanted(true);
      }
      setResult(res);
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    setResult(null);
    try {
      if (live) await unsubscribeCardFromPush(card.qrToken);
      else await getBrowserSupabase()?.rpc("public_toggle_card_notifications", { p_card_qr_token: card.qrToken });
      setWanted(false);
    } finally {
      setBusy(false);
    }
  };

  // Someone who switched them off has answered already
  const shouldAsk =
    live && !asked && wanted && onDevice !== null && !on && !card.pending && card.totalVisits > 0;

  return { on, busy, result, shouldAsk, turnOn, turnOff, stopAsking };
}

/** What to tell the customer after a try */
export function alertsNote(result: PushResult | null, ar: boolean): string | null {
  switch (result) {
    case null:
      return null;
    case "ok":
      return ar ? "تمام! هنقولك مع كل ختم ولما هديتك تجهز." : "Done! We'll tell you about every stamp and when your gift is ready.";
    case "needs-install":
      return ar
        ? "على الآيفون: ضيف الكارت للشاشة الرئيسية الأول، وافتحه من الأيقونة وفعّل التنبيهات من هناك."
        : "On iPhone: add the card to your home screen first, open it from the icon and turn alerts on there.";
    case "denied":
      return ar
        ? "التنبيهات مقفولة للموقع ده. افتحها من إعدادات المتصفح وجرّب تاني."
        : "Notifications are blocked for this site. Allow them in your browser settings and try again.";
    case "error":
      return ar ? "ماظبطتش. جرّب تاني." : "That didn't work. Try again.";
    default:
      return ar ? "الموبايل ده مش بيدعم التنبيهات." : "This phone doesn't support notifications.";
  }
}
