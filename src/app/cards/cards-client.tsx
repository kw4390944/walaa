"use client";

import React, { useEffect, useState } from "react";
import { ChevronLeft, CreditCard, Gift } from "lucide-react";
import { IndustryEmblem } from "@/components/industry-icons";
import { getCard } from "@/lib/api/card";
import { mapRemoteBusiness, mapRemoteCard } from "@/lib/card-map";
import { stillStep } from "@/lib/card-moments";
import { cacheCard, cardPath, listSavedCards, removeCardFromPhone, type SavedCard } from "@/lib/card-storage";
import { stampsLeft, visitsLeft } from "@/lib/catalog";
import { stampWord } from "@/lib/counter-text";
import { useAppState } from "@/lib/design-context";
import type { Business, LoyaltyCardRecord, Locale } from "@/lib/types";

interface Row {
  saved: SavedCard;
  business: Business | null;
  card: LoyaltyCardRecord | null;
}

function toRow(saved: SavedCard): Row {
  const c = saved.cached;
  return { saved, business: c && mapRemoteBusiness(c.business), card: c && mapRemoteCard(c.card) };
}

const isReady = (r: Row) => Boolean(r.card && r.business && stillStep(r.card, r.business).ready);

/** A gift waiting comes first, then the shop they were at last */
function inOrder(rows: Row[]): Row[] {
  return [...rows].sort(
    (a, b) => Number(isReady(b)) - Number(isReady(a)) || (b.card?.lastVisitAt ?? "").localeCompare(a.card?.lastVisitAt ?? ""),
  );
}

/** Every card on this phone, to go from one to another. */
export function CardsClient() {
  const { locale } = useAppState();
  const ar = locale === "ar";
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let gone = false;
    const load = async () => {
      const saved = listSavedCards();
      setRows(inOrder(saved.map(toRow)));
      const fresh = await Promise.all(
        saved.map(async (s): Promise<Row | null> => {
          const res = await getCard(s.token);
          if (res.ok) {
            cacheCard(s.slugs[0], res.data.business, res.data.card);
            return { saved: s, business: mapRemoteBusiness(res.data.business), card: mapRemoteCard(res.data.card) };
          }
          // Only when the shop's side says so: no connection never loses a card
          if (res.data?.error === "NOT_FOUND") {
            await removeCardFromPhone(s.slugs);
            return null;
          }
          return toRow(s);
        }),
      );
      if (!gone) setRows(inOrder(fresh.filter((r) => r !== null)));
    };
    void load();
    // Back from a card, or from the pocket
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return (
    <main className="mx-auto w-full max-w-[440px] px-4 pb-10 pt-6">
      <h1 className="px-1 text-2xl font-extrabold text-[var(--ink)]">{ar ? "كروتي" : "My cards"}</h1>
      {rows === null ? (
        <div className="flex justify-center py-20">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
        </div>
      ) : rows.length === 0 ? (
        <div data-testid="no-cards" className="flex flex-col items-center px-6 py-16 text-center">
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--ink)]">
            <CreditCard className="h-9 w-9" />
          </span>
          <p className="mt-5 text-xl font-extrabold text-[var(--ink)]">{ar ? "مفيش كروت هنا" : "No cards here"}</p>
          <p className="mt-2 text-base font-medium leading-relaxed text-[var(--ink-secondary)]">
            {ar ? "صوّر الكود اللي في المحل وخد كارتك." : "Scan the code in the shop to get your card."}
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((r) => (
            <li key={r.saved.token}>
              <CardRow row={r} locale={locale} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function CardRow({ row, locale }: { row: Row; locale: Locale }) {
  const ar = locale === "ar";
  const { saved, business, card } = row;
  const ready = isReady(row);
  const step = card && business ? stillStep(card, business) : null;
  const points = business?.stampMode === "service";
  const nextGift = points ? business?.gifts?.find((g) => g.cost > (card?.currentStamps ?? 0)) : null;
  const status = !step
    ? null
    : ready
      ? ar
        ? "هديتك جاهزة"
        : "Your gift is ready"
      : points
        ? nextGift
          ? stampsLeft(nextGift.cost - step.stamps, locale)
          : stampWord(step.stamps, locale)
        : visitsLeft(step.required - step.stamps, locale);
  const goal = points ? (nextGift?.cost ?? 0) : (step?.required ?? 0);
  const done = ready ? 1 : goal > 0 && step ? step.stamps / goal : 0;

  return (
    // A full load, not a page change: iPhone reads the icon's address from the page the server sends
    <a
      href={cardPath(saved.slugs[0], saved.token)}
      data-testid="card-row"
      style={
        ready
          ? { backgroundColor: "#ffc629", color: "#2a1140", borderRadius: "24px" }
          : { backgroundColor: "var(--bg-dock)", color: "#fff", borderRadius: "24px" }
      }
      className="flex items-center gap-4 p-5"
    >
      <span
        style={ready ? { backgroundColor: "#2a1140", color: "#ffc629" } : { backgroundColor: "#ffc629", color: "#2a1140" }}
        className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl"
      >
        {ready ? <Gift className="h-6 w-6" /> : <IndustryEmblem category={business?.category ?? "other"} className="h-6 w-6" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg font-extrabold">
          {business ? (ar ? business.nameAr : business.name) : ar ? "كارتك" : "Your card"}
        </span>
        {status && <span className="block text-base font-medium opacity-90">{status}</span>}
        {!ready && step && (
          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/20">
            <span className="block h-full rounded-full bg-[#ffc629]" style={{ width: `${Math.round(done * 100)}%` }} />
          </span>
        )}
      </span>
      <ChevronLeft className="h-5 w-5 shrink-0 ltr:rotate-180" />
    </a>
  );
}
