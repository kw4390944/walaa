"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronRight, Gift, Loader2, MessageCircle, Pencil, Phone, Stamp, UserMinus } from "lucide-react";
import { readyGifts } from "@/components/counter/customer-panel";
import { Sheet } from "@/components/counter/sheet";
import { StampDots } from "@/components/counter/stamp-dots";
import { CustomerHistory } from "@/components/customers/customer-history";
import { CustomerNote } from "@/components/customers/customer-note";
import { EditCustomer } from "@/components/customers/edit-customer";
import { WhatsAppReminderButton } from "@/components/whatsapp-reminder-button";
import { getCustomer, hideCustomer, restoreCustomer, type CustomerDetails } from "@/lib/api/customers";
import { readCard } from "@/lib/api/staff";
import { cardPath } from "@/lib/card-storage";
import { stampWord } from "@/lib/counter-text";
import { customerStatus } from "@/lib/customer-status";
import { mapServerCard, useAppState } from "@/lib/design-context";
import { describeAgo, describeGap, formatMinuteOfDay } from "@/lib/time-format";

export default function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  // Another customer is another page: nothing typed or open carries over
  return <CustomerScreen key={id} id={id} />;
}

function CustomerScreen({ id }: { id: string }) {
  const { locale, activeBusiness, cards, can, applyServerCard, syncFromSupabase } = useAppState();
  const ar = locale === "ar";
  const service = activeBusiness.stampMode === "service";
  const [data, setData] = useState<CustomerDetails | null>(null);
  const [problem, setProblem] = useState<"missing" | "network" | null>(null);
  const [sheet, setSheet] = useState<"edit" | "hide" | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);

  const applyRef = useRef(applyServerCard);
  applyRef.current = applyServerCard;
  const load = useCallback(async () => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      setProblem("missing");
      return;
    }
    const res = await getCustomer(id);
    if (res.ok) {
      setData(res.data);
      setProblem(null);
      // The other pages show the same card
      if (!res.data.card.hidden) applyRef.current(res.data.card);
    } else setProblem(res.code === "NETWORK" ? "network" : "missing");
  }, [id]);

  useEffect(() => {
    void load();
    const back = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const setHidden = async (hide: boolean) => {
    setBusy(true);
    setActionFailed(false);
    const res = await (hide ? hideCustomer(id) : restoreCustomer(id));
    setBusy(false);
    setSheet(null);
    if (!res.ok) {
      setActionFailed(true);
      return;
    }
    await load();
    // Reminders and the home page leave them out, or take them back in
    void syncFromSupabase();
  };

  const backLink = (
    <Link href="/dashboard/customers" data-testid="back" className="-ms-2 inline-flex min-h-11 items-center gap-1 px-2 text-base font-bold text-[var(--ink-secondary)]">
      <ChevronRight className="h-5 w-5 ltr:rotate-180" />
      {ar ? "الزباين" : "Customers"}
    </Link>
  );

  if (!data) {
    return (
      <div className="mx-auto max-w-2xl">
        {backLink}
        <div className="py-16 text-center text-base font-semibold text-[var(--ink-muted)]">
          {problem === "missing" ? (
            <p data-testid="customer-missing">{ar ? "الزبون ده مش موجود" : "This customer isn't here"}</p>
          ) : problem === "network" ? (
            <>
              <p>{ar ? "مفيش نت" : "No connection"}</p>
              <button type="button" onClick={() => void load()} className="btn-secondary mt-4 h-12 px-6 text-base">
                {ar ? "جرّب تاني" : "Try again"}
              </button>
            </>
          ) : (
            <Loader2 className="mx-auto h-6 w-6 animate-spin" />
          )}
        </div>
      </div>
    );
  }

  const { card, customer } = mapServerCard(data.card, activeBusiness.inactivityDays);
  // First reminder or "we miss you": only the reminders list knows
  card.reminderStage = cards.find((c) => c.id === id)?.reminderStage;
  const name = customer.fullName || customer.phoneDisplay;
  const status = customerStatus(data.card.status, locale);
  const need = card.stampsRequired ?? activeBusiness.stampsRequired;
  const gifts = readyGifts(readCard(data.card), activeBusiness, locale);
  const gap = describeGap(card.usualGapDays ?? null, locale);

  // The message that fits them today; without one, the button sends their card
  const about = gifts.length > 0 ? "gift" : !service && need - card.currentStamps === 1 ? "almost" : undefined;
  const absent = data.card.status === "late" || data.card.status === "away";
  const shop = ar ? activeBusiness.nameAr : activeBusiness.name;
  const cardUrl = `${typeof window === "undefined" ? "" : window.location.origin}${cardPath(activeBusiness.slug, card.qrToken)}`;
  const cardText = ar ? `أهلاً 👋\nده كارتك في ${shop}، وكل أختامك عليه:\n${cardUrl}` : `Hi 👋\nHere's your card at ${shop}, with all your stamps:\n${cardUrl}`;
  const sendCard = `https://wa.me/${customer.phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(cardText)}`;
  const canMessage = can("send_reminders") && (about !== undefined || absent);
  const canStamp = can("stamp") || can("redeem");

  const fact = (value: string, label: string) => (
    <div className="min-w-0 rounded-2xl bg-[var(--bg-subtle)] px-2 py-3 text-center">
      <p className="tnum text-lg font-extrabold leading-snug text-[var(--ink)]">{value}</p>
      <p className="mt-0.5 text-sm font-semibold text-[var(--ink-muted)]">{label}</p>
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-7" data-testid="customer-page">
      <div>
        {backLink}
        <div className="mt-1 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 data-testid="customer-name" className="line-clamp-2 break-words text-3xl font-extrabold leading-tight text-[var(--ink)]">
              <bdi>{name}</bdi>
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span data-testid="customer-status" style={status.style} className="rounded-full px-3 py-1 text-sm font-bold">
                {status.label}
              </span>
              <a href={`tel:${customer.phoneE164}`} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-bold text-[var(--ink-secondary)]">
                <Phone className="h-4 w-4" />
                <span dir="ltr" className="tnum" data-testid="customer-phone">
                  {customer.phoneDisplay}
                </span>
              </a>
            </div>
          </div>
          {can("add_customers") && !card.hidden && (
            <button type="button" data-testid="edit" onClick={() => setSheet("edit")} className="btn-secondary h-11 shrink-0 px-4 text-[15px]">
              <Pencil className="h-4 w-4" />
              {ar ? "عدّل" : "Edit"}
            </button>
          )}
        </div>
      </div>

      {card.hidden && (
        <div data-testid="hidden-note" className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--warning-soft)] px-4 py-3">
          <p className="text-[15px] font-bold text-[var(--ink)]">{ar ? "متشال من القايمة" : "Removed from the list"}</p>
          {can("delete_customers") && (
            <button type="button" data-testid="restore" disabled={busy} onClick={() => void setHidden(false)} className="btn-primary h-11 shrink-0 px-5 text-[15px]">
              {ar ? "رجّعه" : "Bring back"}
            </button>
          )}
        </div>
      )}
      {actionFailed && (
        <p role="alert" className="text-[15px] font-bold text-[var(--danger)]">
          {ar ? "ماحصلش، جرّب تاني" : "That didn't work, try again"}
        </p>
      )}

      <section className="space-y-4 text-center">
        <p className="tnum text-2xl font-extrabold text-[var(--ink)]" data-testid="customer-stamps">
          {service ? stampWord(card.currentStamps, locale) : ar ? `${card.currentStamps} من ${need}` : `${card.currentStamps} of ${need}`}
        </p>
        {!service && <StampDots filled={card.currentStamps} total={need} tone="ink" />}
        {gifts.length > 0 && (
          <ul className="space-y-2">
            {gifts.map((g, i) => (
              <li key={g.id ?? i} data-testid="ready-gift" className="flex items-center gap-3 rounded-2xl bg-[#ffc629] px-4 py-3 text-start text-base font-bold text-[#2a1140]">
                <Gift className="h-5 w-5 shrink-0" />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{g.title}</span>
                <span className="shrink-0 text-sm">{g.cost === null ? (ar ? "جاهزة" : "Ready") : stampWord(g.cost, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {!card.hidden && (canStamp || canMessage) && (
        <div className={canStamp && canMessage ? "grid grid-cols-2 gap-3" : "grid"}>
          {canStamp && (
            <Link href={`/dashboard/stamp?card=${card.id}`} data-testid="go-stamp" className="btn-primary h-14 text-lg">
              <Stamp className="h-5 w-5" />
              {gifts.length > 0 ? (ar ? "ختم أو هدية" : "Stamp or gift") : ar ? "اختم" : "Stamp"}
            </Link>
          )}
          {canMessage && <WhatsAppReminderButton business={activeBusiness} card={card} customer={customer} kind={about} label={ar ? "واتساب" : "WhatsApp"} />}
        </div>
      )}

      <section className="space-y-2">
        <div className="grid grid-cols-3 gap-2">
          {fact(String(card.totalVisits), ar ? "زيارة" : card.totalVisits === 1 ? "visit" : "visits")}
          {fact(String(card.totalRewardsRedeemed), ar ? "هدية خدها" : "gifts taken")}
          {fact(card.totalVisits > 0 ? describeAgo(card.lastVisitAt, locale) : "—", ar ? "آخر مرة" : "last time")}
        </div>
        <p data-testid="customer-gap" className="rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 text-center text-base font-bold text-[var(--ink)]">
          {gap
            ? `${ar ? "بييجي" : "Comes"} ${gap}${data.usualMinute != null ? (ar ? `، حوالي ${formatMinuteOfDay(data.usualMinute, locale)}` : `, around ${formatMinuteOfDay(data.usualMinute, locale)}`) : ""}`
            : ar
              ? "بعد كام زيارة هتعرف بييجي كل قد إيه"
              : "After a few visits you'll see how often they come"}
        </p>
      </section>

      <CustomerNote cardId={id} note={card.note ?? ""} locale={locale} />

      <CustomerHistory events={data.history} locale={locale} onUndone={() => void load()} />

      {!card.hidden && (
        <div className="flex flex-wrap justify-center gap-2 border-t border-[var(--border)] pt-5">
          {can("send_reminders") && /^[0-9a-f]{32}$/i.test(card.qrToken) && (
            <a href={sendCard} target="_blank" rel="noopener noreferrer" data-testid="send-card" className="btn-secondary h-12 px-5 text-[15px]">
              <MessageCircle className="h-4.5 w-4.5" />
              {ar ? "ابعتله كارته" : "Send their card"}
            </a>
          )}
          {can("delete_customers") && (
            <button type="button" data-testid="hide" onClick={() => setSheet("hide")} className="btn-secondary h-12 px-5 text-[15px] !text-[var(--danger)]">
              <UserMinus className="h-4.5 w-4.5" />
              {ar ? "شيله من القايمة" : "Remove from the list"}
            </button>
          )}
        </div>
      )}

      {sheet === "edit" && (
        <Sheet title={ar ? "تعديل" : "Edit"} onClose={() => setSheet(null)} closeLabel={ar ? "إقفل" : "Close"} testId="edit-sheet">
          <EditCustomer
            cardId={id}
            name={customer.fullName ?? ""}
            phone={customer.phoneE164}
            locale={locale}
            onSaved={() => {
              setSheet(null);
              void load();
            }}
          />
        </Sheet>
      )}
      {sheet === "hide" && (
        <Sheet title={ar ? "تشيله من القايمة؟" : "Remove from the list?"} onClose={() => setSheet(null)} closeLabel={ar ? "إقفل" : "Close"} testId="hide-sheet">
          <p className="mb-5 text-base font-semibold leading-relaxed text-[var(--ink-secondary)]">
            {ar ? "زياراته هتفضل محسوبة، وتقدر ترجّعه في أي وقت." : "Their visits still count, and you can bring them back any time."}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" data-testid="hide-yes" disabled={busy} onClick={() => void setHidden(true)} className="h-14 cursor-pointer rounded-full bg-[var(--danger)] text-lg font-bold text-white disabled:opacity-60">
              {ar ? "شيله" : "Remove"}
            </button>
            <button type="button" onClick={() => setSheet(null)} className="btn-secondary h-14 text-lg">
              {ar ? "لأ" : "No"}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
