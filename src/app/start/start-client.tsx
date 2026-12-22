"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, MessageCircle, X } from "lucide-react";
import { BrandMark, BrandWordmark, StampShape } from "@/components/brand-mark";
import { LoyaltyCard } from "@/components/loyalty-card";
import { whatsappLink } from "@/lib/contact";
import { useAppState } from "@/lib/design-context";
import { CATEGORY_PRESETS, renderReminderTemplate } from "@/lib/domain";
import type { Business } from "@/lib/types";
import { START_COPY } from "./copy";
import s from "./start.module.css";

const TYPES = ["barbershop", "salon", "cafe", "restaurant", "car_wash"] as const;
type ShopType = (typeof TYPES)[number];

const money = (n: number) => n.toLocaleString("en-US");

function previewBusiness(type: ShopType, name: string, line: string): Business {
  const p = CATEGORY_PRESETS[type];
  return {
    id: `start-${type}`,
    slug: "start",
    category: type,
    name,
    nameAr: name,
    monogram: "",
    cardTheme: "obsidian",
    neighborhood: line,
    neighborhoodAr: line,
    stampsRequired: p.stampsRequired,
    rewardTitle: p.rewardTitleEn,
    rewardTitleAr: p.rewardTitleAr,
    stampCooldownMinutes: 0,
    remindersEnabled: true,
    inactivityDays: p.inactivityDays,
    minDaysBetweenReminders: 7,
    reminderMessage: p.reminderEn,
    reminderMessageAr: p.reminderAr,
    birthdayRemindersEnabled: false,
    birthdayMessage: "",
    birthdayMessageAr: "",
  };
}

/** Weeks on the reminder example: 13 across, today a little after the missed visit. */
const WEEKS = 13;
const TODAY = 10.6;
const at = (week: number) => ({ insetInlineStart: `${(week / WEEKS) * 100}%` });

function Rhythm({
  name,
  habit,
  status,
  visits,
  next,
  late,
}: {
  name: string;
  habit: string;
  status: string;
  visits: number[];
  next: number;
  late: boolean;
}) {
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-lg font-bold">{name}</span>
        <span className="text-[0.9375rem] font-medium text-[#533d68]">{habit}</span>
      </p>
      <div className="relative mt-3 h-9">
        <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-[#d9c8f2]" />
        {visits.map((w) => (
          <span key={w} style={at(w)} className={s.mark}>
            <StampShape className="h-full w-full" />
          </span>
        ))}
        <span
          style={at(next)}
          className={`${s.mark} rounded-full border-2 border-dashed ${late ? "border-[#ff5436] bg-white" : "border-[#46266a] bg-[#ede4ff]"}`}
        />
      </div>
      <p className={`mt-2 text-[0.9375rem] font-bold ${late ? "text-[#a8301a]" : "text-[#46266a]"}`}>{status}</p>
    </div>
  );
}

export function StartClient() {
  const { locale, setLocale, direction } = useAppState();
  const ar = locale === "ar";
  const c = START_COPY[locale];

  const [shop, setShop] = useState("");
  const [type, setType] = useState<ShopType>("barbershop");
  const [stamps, setStamps] = useState(CATEGORY_PRESETS.barbershop.stampsRequired - 2);
  const [bill, setBill] = useState(150);
  const [lost, setLost] = useState(20);

  const shopName = shop.trim();
  const business = previewBusiness(type, shopName || c.demo.defaultShop, c.demo.cardLine);
  const full = stamps >= business.stampsRequired;
  const reminder = renderReminderTemplate(ar ? business.reminderMessageAr : business.reminderMessage, business.name);
  const waHref = whatsappLink(c.waMessage(shopName));

  // The bottom button shows only while neither of the page's own buttons is in view
  const heroCta = useRef<HTMLDivElement>(null);
  const finalCta = useRef<HTMLDivElement>(null);
  const [showBar, setShowBar] = useState(false);
  useEffect(() => {
    const visible = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target);
        else visible.delete(e.target);
      }
      setShowBar(visible.size === 0);
    });
    if (heroCta.current) io.observe(heroCta.current);
    if (finalCta.current) io.observe(finalCta.current);
    return () => io.disconnect();
  }, []);

  const cta = (className: string) => (
    <a href={waHref} target="_blank" rel="noopener noreferrer" className={`${s.cta} ${className}`}>
      <MessageCircle aria-hidden className="h-5 w-5 shrink-0" strokeWidth={2.4} />
      {c.cta}
    </a>
  );

  return (
    <div className={s.page}>
      {/* ---------------------------------------------------------------- Hero */}
      <div className="bg-[#ffc629]">
        <header className={`${s.wrap} ${s.header} flex items-center justify-between gap-3`}>
          <span className="flex items-center gap-2">
            <BrandMark className="h-10 w-10 shrink-0 [&>path]:fill-white" />
            <span className={s.wordmarkOnYellow}>
              <BrandWordmark locale={locale} className={ar ? "h-7" : "h-4"} />
            </span>
          </span>
          <nav className="flex items-center gap-1">
            <button
              type="button"
              data-testid="lang-toggle"
              lang={ar ? "en" : "ar"}
              onClick={() => setLocale(ar ? "en" : "ar")}
              className="h-11 min-w-11 cursor-pointer rounded-full px-3 text-[0.9375rem] font-bold hover:bg-[#2a1140]/10"
            >
              {c.langToggle}
            </button>
            <Link
              href="/login"
              className="flex h-11 items-center rounded-full border-2 border-[#2a1140] px-4 text-[0.9375rem] font-bold hover:bg-[#2a1140] hover:text-white"
            >
              {c.signIn}
            </Link>
          </nav>
        </header>

        <section className={`${s.wrap} grid gap-10 pb-8 pt-8 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-16 lg:pb-24 lg:pt-12`}>
          <div className="min-w-0">
            <h1 className={s.h1}>
              <span className="block">{c.h1[0]}</span>
              <span className="block">{c.h1[1]}</span>
            </h1>
            <p className="mt-5 max-w-[34rem] text-lg font-semibold leading-relaxed sm:text-xl">{c.sub}</p>
            <div ref={heroCta} className="mt-7">
              {cta("w-full bg-[#2a1140] text-white hover:bg-[#46266a] sm:w-auto")}
            </div>
          </div>

          {/* The visitor's own card: type a name, press stamp */}
          <div data-testid="card-demo" className="mx-auto w-full min-w-0 max-w-md">
            <label htmlFor="start-shop" className="block text-lg font-bold">
              {c.demo.nameLabel}
            </label>
            <input
              id="start-shop"
              value={shop}
              maxLength={40}
              autoComplete="organization"
              placeholder={c.demo.namePlaceholder}
              onChange={(e) => setShop(e.target.value)}
              className="mt-2 h-14 w-full rounded-2xl border-2 border-[#2a1140] bg-white px-4 text-lg font-bold text-[#2a1140] placeholder:font-medium placeholder:text-[#746486]"
            />
            <div role="group" aria-label={c.demo.typeLabel} className="mt-3 flex flex-wrap gap-1.5 sm:gap-2">
              {TYPES.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={k === type}
                  onClick={() => {
                    setType(k);
                    setStamps(CATEGORY_PRESETS[k].stampsRequired - 2);
                  }}
                  className={`h-11 cursor-pointer rounded-full text-[0.9375rem] font-bold px-4 ${
                    k === type ? "bg-[#2a1140] text-white" : "bg-[#2a1140]/10 hover:bg-[#2a1140]/20"
                  }`}
                >
                  {c.demo.types[k]}
                </button>
              ))}
            </div>
            <div className="mt-4">
              <LoyaltyCard
                business={business}
                currentStamps={stamps}
                rewardsAvailable={full ? 1 : 0}
                direction={direction}
                locale={locale}
                highlightNewest
              />
            </div>
            <button
              type="button"
              data-testid="demo-stamp"
              onClick={() => setStamps(full ? 0 : stamps + 1)}
              className="mt-4 h-14 w-full cursor-pointer rounded-full border-2 border-[#2a1140] bg-white text-lg font-bold transition-transform active:scale-[0.98]"
            >
              {full ? c.demo.restart : c.demo.stamp}
            </button>
            <p aria-live="polite" className="mt-2 min-h-7 text-center text-[0.9375rem] font-bold">
              {full ? c.demo.done : ""}
            </p>
          </div>
        </section>
      </div>
      <div aria-hidden className={`${s.edge} ${s.edgeYellow} bg-[#2a1140]`} />

      <main>
        {/* ------------------------------------------- Problem and what it costs */}
        <section className={`${s.onDark} bg-[#2a1140] pb-20 pt-14 text-white lg:pb-28 lg:pt-20`}>
          <div className={s.wrap}>
            <h2 className={s.h2}>
              {c.problem.title[0]} <span className="block text-[#ffc629]">{c.problem.title[1]}</span>
            </h2>
            <div className="mt-6 max-w-[40rem] space-y-3 text-lg font-medium leading-relaxed text-[#ede4ff]">
              {c.problem.lines.map((l) => (
                <p key={l}>{l}</p>
              ))}
            </div>

            <div className="mt-14 grid gap-10 lg:grid-cols-2 lg:items-end lg:gap-16">
              <div>
                <h3 className={s.h3}>{c.calc.title}</h3>
                <label className="mt-6 block">
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="text-lg font-semibold">{c.calc.bill}</span>
                    <span className="tnum shrink-0 text-lg font-bold text-[#ffc629]">
                      {money(bill)} {c.calc.currency}
                    </span>
                  </span>
                  <input
                    type="range"
                    data-testid="calc-bill"
                    min={20}
                    max={1000}
                    step={10}
                    value={bill}
                    onChange={(e) => setBill(Number(e.target.value))}
                    className={s.range}
                  />
                </label>
                <label className="mt-4 block">
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="text-lg font-semibold">{c.calc.lost}</span>
                    <span className="tnum shrink-0 text-lg font-bold text-[#ffc629]">
                      {money(lost)} {c.calc.customers}
                    </span>
                  </span>
                  <input
                    type="range"
                    data-testid="calc-lost"
                    min={1}
                    max={200}
                    value={lost}
                    onChange={(e) => setLost(Number(e.target.value))}
                    className={s.range}
                  />
                </label>
              </div>
              <div>
                <p className="text-lg font-semibold">{c.calc.result}</p>
                <p data-testid="calc-result" className={`${s.amount} tnum`}>
                  {money(bill * lost)} <span className="text-[0.4em]">{c.calc.currency}</span>
                </p>
                <p className="mt-2 text-lg font-semibold">{c.calc.year(money(bill * lost * 12))}</p>
                <p className="mt-4 max-w-[34rem] text-[0.9375rem] font-medium leading-relaxed text-[#d9c8f2]">{c.calc.note}</p>
              </div>
            </div>
          </div>
        </section>

        {/* -------------------------------------------------------- How it works */}
        <section className="bg-white py-20 lg:py-28">
          <div className={s.wrap}>
            <h2 className={s.h2}>{c.how.title}</h2>
            <ol className="mt-10 grid gap-10 lg:grid-cols-3 lg:gap-12">
              {c.how.steps.map((step, i) => (
                <li key={step.title} className="flex gap-4 lg:block">
                  <span className="relative flex h-14 w-14 shrink-0 items-center justify-center lg:h-20 lg:w-20">
                    <StampShape className="absolute inset-0 h-full w-full" />
                    <span className={`${s.numeral} relative`}>{i + 1}</span>
                  </span>
                  <div className="lg:mt-5">
                    <h3 className={s.h3}>{step.title}</h3>
                    <p className="mt-2 text-lg font-medium leading-relaxed text-[#533d68]">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ----------------------------------------------------------- Reminders */}
        <section className="bg-[#ede4ff] py-20 lg:py-28">
          <div className={s.wrap}>
            <h2 className={s.h2}>
              {c.reminders.title[0]} <span className="block">{c.reminders.title[1]}</span>
            </h2>
            <div className="mt-6 grid gap-12 lg:grid-cols-2 lg:gap-16">
              <div className="space-y-3 text-lg font-medium leading-relaxed text-[#533d68]">
                {c.reminders.body.map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </div>
              <div role="img" aria-label={c.reminders.chartLabel}>
                <div aria-hidden className="relative space-y-8 pt-9">
                  <div className="absolute inset-y-0" style={at(TODAY)}>
                    <span className="absolute top-0 -translate-x-1/2 whitespace-nowrap text-[0.9375rem] font-bold rtl:translate-x-1/2">
                      {c.reminders.today}
                    </span>
                    <span className="absolute bottom-0 top-8 w-0.5 bg-[#2a1140]" />
                  </div>
                  <Rhythm {...c.reminders.late} visits={[2, 4, 6, 8]} next={10} late />
                  <Rhythm {...c.reminders.onTime} visits={[0.6, 4.6, 8.6]} next={12.4} late={false} />
                </div>
              </div>
            </div>

            <div className="mt-16 grid gap-12 lg:grid-cols-2 lg:gap-16">
              <div className="min-w-0">
                <h3 className={s.h3}>{c.reminders.on.label}</h3>
                <p className="mt-2 text-lg font-medium text-[#533d68]">{c.reminders.on.body}</p>
                <div className="mt-5 flex gap-3 rounded-3xl bg-[#2a1140] p-4 text-white">
                  <BrandMark className="h-11 w-11 shrink-0" />
                  <div className="min-w-0">
                    <p className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-bold">{business.name}</span>
                      <span className="shrink-0 text-sm text-[#d9c8f2]">{c.reminders.on.now}</span>
                    </p>
                    <p className="mt-1 break-words text-base font-medium leading-relaxed">{reminder}</p>
                  </div>
                </div>
              </div>
              <div className="min-w-0">
                <h3 className={s.h3}>{c.reminders.off.label}</h3>
                <p className="mt-2 text-lg font-medium text-[#533d68]">{c.reminders.off.body}</p>
                <div aria-hidden className="mt-5 flex items-center justify-between gap-3 rounded-3xl bg-white p-4">
                  <span>
                    <span className="block font-bold">{c.reminders.late.name}</span>
                    <span className="block text-[0.9375rem] font-medium text-[#a8301a]">{c.reminders.off.lateBy}</span>
                  </span>
                  <span className="flex items-center gap-2 rounded-full bg-[#14723c] px-4 py-2.5 font-bold text-white">
                    <MessageCircle className="h-5 w-5" />
                    {c.reminders.off.send}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------------- Offer */}
        <section className="bg-white py-20 lg:py-28">
          <div className={s.wrap}>
            <h2 className={s.h2}>{c.offer.title}</h2>
            <div aria-hidden className="mt-10 hidden grid-cols-2 gap-16 pb-3 text-lg font-bold text-[#533d68] lg:grid">
              <span>{c.offer.get}</span>
              <span>{c.offer.lose}</span>
            </div>
            <ul className="mt-8 border-t-2 border-[#2a1140] lg:mt-0">
              {c.offer.items.map((it) => (
                <li key={it.get} className="grid gap-1 border-b border-[#d8cce5] py-5 lg:grid-cols-2 lg:items-center lg:gap-16">
                  <p className="text-xl font-bold leading-snug">
                    {it.get}
                    {it.plan && <span className="text-base font-semibold text-[#746486]"> ({c.offer.somePlans})</span>}
                  </p>
                  <p className="text-lg font-medium leading-relaxed text-[#533d68]">
                    <span className="font-bold text-[#a8301a] lg:sr-only">{c.offer.lose}: </span>
                    {it.lose}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-xl font-bold">{c.offer.closing}</p>

            <div className="mt-12 rounded-[28px] bg-[#ffc629] p-6 sm:p-9 lg:flex lg:items-center lg:justify-between lg:gap-12">
              <div>
                <h3 className={s.h3}>{c.offer.priceTitle}</h3>
                <p className="mt-2 max-w-[38rem] text-lg font-semibold leading-relaxed">{c.offer.priceBody}</p>
              </div>
              {cta("mt-6 w-full shrink-0 bg-[#2a1140] text-white hover:bg-[#46266a] sm:w-auto lg:mt-0")}
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------- Who it fits */}
        <section className={`${s.onDark} bg-[#2a1140] py-20 text-white lg:py-28`}>
          <div className={`${s.wrap} grid gap-14 lg:grid-cols-2 lg:gap-16`}>
            {[
              { title: c.fit.noTitle, items: c.fit.no, Icon: X, tone: "text-[#ff8a73]" },
              { title: c.fit.yesTitle, items: c.fit.yes, Icon: Check, tone: "text-[#ffc629]" },
            ].map(({ title, items, Icon, tone }) => (
              <div key={title}>
                <h2 className={s.h3Large}>{title}</h2>
                <ul className="mt-6 space-y-5">
                  {items.map((l) => (
                    <li key={l} className="flex gap-3 text-lg font-medium leading-relaxed">
                      <Icon aria-hidden className={`mt-1 h-6 w-6 shrink-0 ${tone}`} strokeWidth={3} />
                      {l}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* ----------------------------------------------------------- Objections */}
        <section className="bg-white py-20 lg:py-28">
          <div className={`${s.wrap} grid gap-8 lg:grid-cols-[1fr_1.6fr] lg:gap-16`}>
            <h2 className={s.h2}>{c.faq.title}</h2>
            <div className="border-t-2 border-[#2a1140]">
              {c.faq.items.map((f) => (
                <details key={f.q} className="group border-b border-[#d8cce5]">
                  <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-3 text-xl font-bold leading-snug [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <ChevronDown aria-hidden className="h-6 w-6 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="max-w-[42rem] pb-6 text-lg font-medium leading-relaxed text-[#533d68]">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* --------------------------------------------------------------- Last call */}
      <div aria-hidden className={`${s.edge} ${s.edgeWhite} bg-[#ffc629]`} />
      <section className="bg-[#ffc629] pb-16 pt-14 lg:pb-24 lg:pt-20">
        <div className={s.wrap}>
          <h2 className={s.h2}>
            {c.final.title[0]} <span className="block">{c.final.title[1]}</span>
          </h2>
          <p className="mt-5 text-xl font-semibold leading-relaxed">{c.final.line}</p>
          <div ref={finalCta} className="mt-7">
            {cta("w-full bg-[#2a1140] text-white hover:bg-[#46266a] sm:w-auto")}
          </div>
        </div>
      </section>
      <footer className={`${s.onDark} ${s.footer} bg-[#2a1140] text-white`}>
        <div className={`${s.wrap} flex flex-wrap items-center gap-x-8 gap-y-2`}>
          <span className="me-auto flex items-center gap-2 py-2">
            <BrandMark className="h-9 w-9" />
            <BrandWordmark locale={locale} className={ar ? "h-6" : "h-3.5"} />
          </span>
          <Link href="/login?view=signup" className="py-3 font-semibold underline underline-offset-4">
            {c.footer.signUp}
          </Link>
          <Link href="/login?view=customer" className="py-3 font-semibold underline underline-offset-4">
            {c.footer.customer}
          </Link>
        </div>
      </footer>

      {/* Phone: the same button, always in reach */}
      <div data-testid="cta-bar" inert={!showBar} className={`${s.bar} ${showBar ? s.barOn : ""} lg:hidden`}>
        {cta("w-full bg-[#ffc629] text-[#2a1140]")}
      </div>
    </div>
  );
}
