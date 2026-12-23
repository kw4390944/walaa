"use client";

import React, { useState } from "react";
import { Gift } from "lucide-react";
import { affordableGifts, nextGift } from "@/lib/catalog";
import { forName, stampWord } from "@/lib/counter-text";
import { formatPhoneLocal } from "@/lib/domain";
import type { CounterCard } from "@/lib/api/staff";
import type { Business, Locale, ServicePick } from "@/lib/types";
import { ServicePicker, picksStamps, picksToList, type PickMap } from "../service-picker";
import { StampDots } from "./stamp-dots";

export interface ReadyGift {
  /** null: an old gift without its own record */
  id: string | null;
  title: string;
  /** Stamps per service: what it costs */
  cost: number | null;
}

export function readyGifts(card: CounterCard, business: Business, locale: Locale): ReadyGift[] {
  const ar = locale === "ar";
  const fallback = (ar ? business.rewardTitleAr || business.rewardTitle : business.rewardTitle || business.rewardTitleAr) || (ar ? "هدية" : "Gift");
  const earned: ReadyGift[] = card.rewards.map((r) => ({ id: r.id, title: (ar ? r.titleAr : r.title) || fallback, cost: null }));
  for (let i = earned.length; i < card.rewardsAvailable; i++) earned.push({ id: null, title: fallback, cost: null });
  if (business.stampMode !== "service") return earned;
  return [...earned, ...affordableGifts(business.gifts, card.stamps).map((g) => ({ id: g.id, title: g.title, cost: g.cost }))];
}

export const personName = (card: CounterCard) => card.name || formatPhoneLocal(card.phone);

/** One customer, opened on purpose: who it is, their gifts, and the stamp button with their name on it. */
export function CustomerPanel({
  card,
  business,
  locale,
  canStamp,
  canRedeem,
  note,
  onStamp,
  onGive,
}: {
  card: CounterCard;
  business: Business;
  locale: Locale;
  canStamp: boolean;
  canRedeem: boolean;
  note?: string | null;
  onStamp: (services?: ServicePick[]) => void;
  onGive: (gift: ReadyGift) => void;
}) {
  const ar = locale === "ar";
  const service = business.stampMode === "service";
  const [picks, setPicks] = useState<PickMap>({});
  const worth = picksStamps(business.menu, picks);
  const gifts = readyGifts(card, business, locale);
  const next = service ? nextGift(business.gifts, card.stamps) : null;
  const who = card.name ? forName(card.name, locale) : null;

  return (
    <div data-testid="customer-panel">
      {note && (
        <p style={{ backgroundColor: "var(--tile-lavender)", color: "var(--tile-lavender-ink)" }} className="mb-4 rounded-2xl px-4 py-3 text-center text-[15px] font-bold">
          {note}
        </p>
      )}
      <div className="text-center">
        <p data-testid="panel-name" className="line-clamp-2 break-words text-3xl font-extrabold leading-tight text-[var(--ink)]">
          <bdi>{personName(card)}</bdi>
        </p>
        {card.name && (
          <p dir="ltr" className="tnum mt-1 text-[15px] font-semibold text-[var(--ink-muted)]">
            {formatPhoneLocal(card.phone)}
          </p>
        )}
        <p className="tnum mt-4 text-2xl font-extrabold text-[var(--ink)]">
          {service ? stampWord(card.stamps, locale) : ar ? `${card.stamps} من ${card.required}` : `${card.stamps} of ${card.required}`}
        </p>
        {next && (
          <p className="mt-1 text-sm font-semibold text-[var(--ink-muted)]">
            {ar ? `باقي ${next.cost - card.stamps} على ${next.title}` : `${next.cost - card.stamps} more for ${next.title}`}
          </p>
        )}
        {!service && (
          <div className="mt-4">
            <StampDots filled={card.stamps} total={card.required} tone="ink" />
          </div>
        )}
      </div>

      {gifts.length > 0 && (
        <ul className="mt-5 space-y-2" data-testid="gift-list">
          {gifts.map((g, i) => (
            <li
              key={g.id ?? i}
              style={{ backgroundColor: "var(--brand-yellow)", color: "#2a1140" }}
              className="flex min-h-[60px] items-center gap-3 rounded-2xl py-2 pe-2 ps-4"
            >
              <Gift className="h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1 text-start text-[15px] font-extrabold leading-snug">
                {g.title}
                {g.cost !== null && <span className="tnum block text-xs font-bold opacity-75">{stampWord(g.cost, locale)}</span>}
              </span>
              {canRedeem && (
                <button
                  type="button"
                  onClick={() => onGive(g)}
                  data-testid="give-gift"
                  className="h-11 shrink-0 cursor-pointer rounded-full bg-[#2a1140] px-6 text-[15px] font-extrabold text-white"
                >
                  {ar ? "سلّم" : "Give"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canStamp && (
        <>
          {service && (
            <div className="mt-5">
              <p className="mb-2.5 text-[15px] font-extrabold text-[var(--ink)]">{ar ? "خد إيه؟" : "What did they have?"}</p>
              <ServicePicker services={business.menu ?? []} picks={picks} onChange={setPicks} locale={locale} />
            </div>
          )}
          <button
            type="button"
            disabled={service && worth < 1}
            onClick={() => onStamp(service ? picksToList(picks) : undefined)}
            data-testid="add-stamp"
            className="btn-primary mt-5 h-15 min-h-[60px] w-full px-5 text-lg"
          >
            <span className="truncate">
              {ar ? "اختم " : "Stamp "}
              {service && worth > 0 && `${worth} `}
              {!ar && service && worth > 0 && "for "}
              {who ? (
                <bdi>{who}</bdi>
              ) : (
                <>
                  {ar && "لـ "}
                  <bdi dir="ltr">{formatPhoneLocal(card.phone)}</bdi>
                </>
              )}
            </span>
          </button>
        </>
      )}
    </div>
  );
}
