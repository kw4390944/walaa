"use client";

import React, { useEffect, useState } from "react";
import { Bell, BellOff, LogOut } from "lucide-react";
import { Sheet } from "@/components/counter/sheet";
import { forgetCard, getSavedCardToken } from "@/lib/card-storage";
import {
  hasDeviceSubscription,
  isPushConfigured,
  subscribeCardToPush,
  unsubscribeCardFromPush,
} from "@/lib/push-client";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase-live";
import type { LoyaltyCardRecord, Locale } from "@/lib/types";

/** Take the card off this phone (it stays safe on the shop's side). */
async function logOutCustomer(slug: string) {
  const token = getSavedCardToken(slug);
  // Stop this phone's alerts for the card; never block leaving on it
  if (token) {
    await Promise.race([
      unsubscribeCardFromPush(token).catch(() => false),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  }
  forgetCard(slug);
  try {
    // Drop the offline copy of the card page too
    const cache = await caches.open("walaa-pages-v2");
    await cache.delete(`${window.location.origin}/card/${slug}`);
  } catch {
    // no cache support: nothing to drop
  }
  window.location.replace(`/join/${slug}`);
}

/** The end of the card page: alerts on this phone, and leaving. */
export function MyData({
  slug,
  card,
  locale,
}: {
  /** The address the card was opened with: the saved card sits under it */
  slug: string;
  card: LoyaltyCardRecord;
  locale: Locale;
}) {
  const ar = locale === "ar";
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);

  return (
    <section
      data-testid="my-data"
      style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
      className="mt-4 p-5"
    >
      <h2 className="text-lg font-bold text-[var(--ink)]">{ar ? "بياناتي" : "My details"}</h2>
      <AlertsRow card={card} locale={locale} />
      <button
        type="button"
        data-testid="customer-logout"
        onClick={() => setConfirming(true)}
        className="flex min-h-13 w-full cursor-pointer items-center gap-3 border-t border-[var(--border)] text-start text-base font-medium text-[var(--ink-secondary)]"
      >
        <LogOut className="h-5 w-5 shrink-0 rtl:-scale-x-100" />
        <span>{ar ? "شيل الكارت من الموبايل ده" : "Remove the card from this phone"}</span>
      </button>

      {confirming && (
        <Sheet
          title={ar ? "نشيل الكارت؟" : "Remove the card?"}
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => !leaving && setConfirming(false)}
          testId="customer-logout-dialog"
        >
          <p className="text-base font-medium leading-relaxed text-[var(--ink-secondary)]">
            {ar
              ? "أختامك هتفضل محفوظة عند المحل. عشان ترجّع الكارت، صوّر الكود اللي على شاشة الكاشير واكتب رقمك."
              : "Your stamps stay safe with the shop. To get the card back, scan the code on the cashier's screen and type your number."}
          </p>
          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              disabled={leaving}
              onClick={() => setConfirming(false)}
              className="btn-secondary h-13 flex-1 text-base"
            >
              {ar ? "لأ، سيبه" : "Keep it"}
            </button>
            <button
              type="button"
              data-testid="customer-logout-confirm"
              disabled={leaving}
              onClick={() => {
                setLeaving(true);
                void logOutCustomer(slug);
              }}
              style={{ backgroundColor: "var(--danger)", color: "#fff" }}
              className="h-13 flex-1 cursor-pointer rounded-full text-base font-bold disabled:opacity-60"
            >
              {leaving ? (ar ? "ثانية واحدة…" : "One moment…") : ar ? "شيله" : "Remove"}
            </button>
          </div>
        </Sheet>
      )}
    </section>
  );
}

function AlertsRow({ card, locale }: { card: LoyaltyCardRecord; locale: Locale }) {
  const ar = locale === "ar";
  const live = isSupabaseConfigured() && isPushConfigured();
  const [enabled, setEnabled] = useState(card.notificationsEnabled);
  const [onDevice, setOnDevice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => setEnabled(card.notificationsEnabled), [card.notificationsEnabled]);
  useEffect(() => {
    if (live) void hasDeviceSubscription().then(setOnDevice);
  }, [live]);

  const on = enabled && (!live || onDevice);

  const toggle = async () => {
    setNote(null);
    setBusy(true);
    try {
      if (!live) {
        setEnabled(!enabled);
        await getBrowserSupabase()?.rpc("public_toggle_card_notifications", { p_card_qr_token: card.qrToken });
        return;
      }
      if (on) {
        await unsubscribeCardFromPush(card.qrToken);
        setEnabled(false);
        return;
      }
      const res = await subscribeCardToPush(card.qrToken, locale);
      if (res === "ok") {
        setOnDevice(true);
        setEnabled(true);
        setNote(ar ? "تمام! هنقولك مع كل ختم ولما هديتك تجهز." : "Done! We'll tell you about every stamp and when your gift is ready.");
      } else if (res === "needs-install") {
        setNote(
          ar
            ? "على الآيفون: ضيف الكارت للشاشة الرئيسية الأول، وافتحه من الأيقونة وفعّل التنبيهات من هناك."
            : "On iPhone: add the card to your home screen first, open it from the icon and turn alerts on there.",
        );
      } else if (res === "denied") {
        setNote(
          ar
            ? "التنبيهات مقفولة للموقع ده. افتحها من إعدادات المتصفح وجرّب تاني."
            : "Notifications are blocked for this site. Allow them in your browser settings and try again.",
        );
      } else if (res === "error") {
        setNote(ar ? "ماظبطتش. جرّب تاني." : "That didn't work. Try again.");
      } else {
        setNote(ar ? "الموبايل ده مش بيدعم التنبيهات." : "This phone doesn't support notifications.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2">
      <button
        type="button"
        data-testid="alerts-toggle"
        role="switch"
        aria-checked={on}
        disabled={busy}
        onClick={() => void toggle()}
        className="flex min-h-13 w-full cursor-pointer items-center gap-3 text-start text-base font-medium text-[var(--ink)] disabled:opacity-60"
      >
        {on ? <Bell className="h-5 w-5 shrink-0" /> : <BellOff className="h-5 w-5 shrink-0" />}
        <span className="flex-1">{ar ? "التنبيهات" : "Alerts"}</span>
        <span
          style={{ backgroundColor: on ? "var(--positive)" : "var(--border-strong)" }}
          className="relative h-8 w-14 shrink-0 rounded-full transition-colors"
        >
          <span
            className="absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all"
            style={{ insetInlineStart: on ? "calc(100% - 1.75rem)" : "0.25rem" }}
          />
        </span>
      </button>
      {note && (
        <p role="status" data-testid="push-note" className="pb-3 text-sm font-medium leading-relaxed text-[var(--ink-secondary)]">
          {note}
        </p>
      )}
    </div>
  );
}
