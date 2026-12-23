"use client";

import React, { useEffect, useRef } from "react";
import { BellRing, MessageCircle } from "lucide-react";
import { cardPath } from "@/lib/card-storage";
import { renderReminderTemplate } from "@/lib/domain";
import { nextGift } from "@/lib/catalog";
import { stampWord } from "@/lib/counter-text";
import { useAppState } from "@/lib/design-context";
import { onWhatsAppSent, openedWhatsApp, type WaKind } from "@/lib/wa-ask";
import type { Business, CustomerProfile, LoyaltyCardRecord } from "@/lib/types";

/** Opens WhatsApp with the right message. It is written down only after the person says they sent it (wa-ask). */
export function WhatsAppReminderButton({
  business,
  card,
  customer,
  compact = false,
  label,
  kind,
  onSent,
}: {
  business: Business;
  card: LoyaltyCardRecord;
  customer: CustomerProfile;
  compact?: boolean;
  /** A full-height button with this text */
  label?: string;
  /** Tell them about a gift; without it this is a come-back reminder */
  kind?: WaKind;
  onSent?: () => void;
}) {
  const { locale, can, features } = useAppState();
  const sentRef = useRef(onSent);
  sentRef.current = onSent;
  useEffect(() => onWhatsAppSent((id) => id === card.id && sentRef.current?.()), [card.id]);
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
  const service = business.stampMode === "service";
  const program = isRtl ? business.rewardTitleAr : business.rewardTitle;
  const ready = card.rewards?.[0];
  const gift = (ready && (isRtl ? ready.titleAr : ready.title)) || (service ? "" : program);
  const about = gift ? ` (${gift})` : "";
  // One stamp left, or in a shop with priced gifts what is left to the next one
  const goal = service ? nextGift(business.gifts, card.currentStamps) : null;
  const left = goal ? goal.cost - card.currentStamps : 1;
  const prize = goal?.title || (service ? "" : program) || (isRtl ? "هديتك" : "your gift");
  const message =
    kind === "gift"
      ? isRtl ? `هديتك${about} مستنياك في ${shop} 🎁` : `Your gift${about} is waiting at ${shop} 🎁`
      : kind === "almost"
        ? isRtl
          ? `فاضلك ${left === 1 ? "ختم واحد" : stampWord(left, locale)} وتاخد ${prize} من ${shop} 🎁`
          : `Only ${stampWord(left, locale)} left and you get ${prize} at ${shop} 🎁`
        : renderReminderTemplate(template, shop);
  const text = hasLink
    ? `${message}\n\n${isRtl ? "كارتك:" : "Your card:"} ${origin}${cardPath(business.slug, card.qrToken)}`
    : message;
  const href = `https://wa.me/${customer.phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

  if (!can("send_reminders")) return null;

  return (
    <span className={label ? "flex" : "inline-flex items-center gap-1.5"}>
      {card.hasPush && !label && (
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
          if (features.reminders) openedWhatsApp({ cardId: card.id, businessId: business.id, name: (isRtl ? customer.fullNameAr : customer.fullName) || customer.phoneDisplay, kind });
        }}
        data-testid="wa-reminder"
        aria-label={isRtl ? "ذكّره على واتساب" : "Remind on WhatsApp"}
        style={{ backgroundColor: "#25D366", color: "#0B2214" }}
        className={
          label
            ? "flex h-14 w-full items-center justify-center gap-2 rounded-full text-lg font-bold"
            : compact
            ? "flex h-11 w-11 items-center justify-center rounded-full"
            : "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold"
        }
      >
        <MessageCircle className={label ? "h-5 w-5" : "h-4 w-4"} />
        {!compact && <span>{label ?? (isRtl ? "ذكّره" : "Remind")}</span>}
      </a>
    </span>
  );
}
