"use client";

import React from "react";
import { BellRing, MessageCircle } from "lucide-react";
import { cardPath } from "@/lib/card-storage";
import { renderReminderTemplate } from "@/lib/domain";
import { useAppState } from "@/lib/design-context";
import type { Business, CustomerProfile, LoyaltyCardRecord } from "@/lib/types";

/** One-tap WhatsApp reminder for a client who hasn't visited; marks them as reminded. */
export function WhatsAppReminderButton({
  business,
  card,
  customer,
  compact = false,
  kind,
  onSent,
}: {
  business: Business;
  card: LoyaltyCardRecord;
  customer: CustomerProfile;
  compact?: boolean;
  /** Tell them about a gift; without it this is a come-back reminder */
  kind?: "almost" | "gift";
  onSent?: () => void;
}) {
  const { locale, markWhatsappReminded, can } = useAppState();
  const isRtl = locale === "ar";
  const shop = isRtl ? business.nameAr : business.name;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const hasLink = /^[0-9a-f]{32}$/i.test(card.qrToken);
  const missYou = card.reminderStage === 2;
  const template = missYou
    ? (isRtl ? business.missYouMessageAr : business.missYouMessage) ||
      (isRtl ? business.reminderMessageAr : business.reminderMessage)
    : isRtl
      ? business.reminderMessageAr
      : business.reminderMessage;
  const gift = business.stampMode === "service" ? "" : isRtl ? business.rewardTitleAr : business.rewardTitle;
  const about = gift ? ` (${gift})` : "";
  const message =
    kind === "gift"
      ? isRtl ? `هديتك${about} مستنياك في ${shop} 🎁` : `Your gift${about} is waiting at ${shop} 🎁`
      : kind === "almost"
        ? isRtl ? `قرّبت من هديتك${about} في ${shop}. مستنيينك 👋` : `You're almost at your gift${about} at ${shop}. See you soon 👋`
        : renderReminderTemplate(template, shop);
  const text = hasLink
    ? `${message}\n\n${isRtl ? "كارتك:" : "Your card:"} ${origin}${cardPath(business.slug, card.qrToken)}`
    : message;
  const href = `https://wa.me/${customer.phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

  if (!can("send_reminders")) return null;

  return (
    <span className="inline-flex items-center gap-1.5">
      {card.hasPush && (
        <span
          title={isRtl ? "هيوصله تنبيه تلقائي على موبايله" : "Gets an automatic phone notification"}
          aria-label={isRtl ? "تنبيه تلقائي" : "Automatic notification"}
          style={{ backgroundColor: "var(--tile-sky)", color: "var(--ink)" }}
          className="flex h-8 w-8 items-center justify-center rounded-full"
        >
          <BellRing className="h-3.5 w-3.5" />
        </span>
      )}
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => {
          void markWhatsappReminded(card.id, kind);
          onSent?.();
        }}
        data-testid="wa-reminder"
        aria-label={isRtl ? "ذكّره على واتساب" : "Remind on WhatsApp"}
        style={{ backgroundColor: "#25D366", color: "#0B2214" }}
        className={
          compact
            ? "flex h-11 w-11 items-center justify-center rounded-full"
            : "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold"
        }
      >
        <MessageCircle className="h-4 w-4" />
        {!compact && <span>{isRtl ? "ذكّره" : "Remind"}</span>}
      </a>
    </span>
  );
}
