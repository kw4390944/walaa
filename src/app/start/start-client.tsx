"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, X } from "lucide-react";
import { BrandMark, BrandWordmark, StampShape } from "@/components/brand-mark";
import { LoyaltyCard } from "@/components/loyalty-card";
import { whatsappLink } from "@/lib/contact";
import { useAppState } from "@/lib/design-context";
import { CATEGORY_PRESETS } from "@/lib/domain";
import type { Business } from "@/lib/types";
import { START_COPY } from "./copy";
import { RemindScene, ScanScene, StampsScene } from "./step-scenes";
import s from "./start.module.css";

const TYPES = ["barbershop", "salon", "cafe", "restaurant", "car_wash"] as const;
type ShopType = (typeof TYPES)[number];

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  );
}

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

  const [type, setType] = useState<ShopType>("barbershop");
  const [stamps, setStamps] = useState(CATEGORY_PRESETS.barbershop.stampsRequired - 2);
  const business = previewBusiness(type, c.demo.shop, c.demo.cardLine);
  const full = stamps >= business.stampsRequired;
  const waHref = whatsappLink(c.waMessage);

  // On phones the floating button steps aside while one of the page's own buttons is in view
  const heroCta = useRef<HTMLDivElement>(null);
  const priceCta = useRef<HTMLDivElement>(null);
  const finalCta = useRef<HTMLDivElement>(null);
  const [ctaInView, setCtaInView] = useState(true);
  useEffect(() => {
    const visible = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target);
        else visible.delete(e.target);
      }
      setCtaInView(visible.size > 0);
    });
    for (const ref of [heroCta, priceCta, finalCta]) if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);

  const cta = (className: string) => (
    <a href={waHref} target="_blank" rel="noopener noreferrer" className={`${s.cta} ${className}`}>
      <WhatsAppIcon className="h-5 w-5 shrink-0" />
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
            <p className="mt-5 max-w-[34rem] text-balance text-lg font-semibold leading-relaxed sm:text-xl">{c.sub}</p>
            <div ref={heroCta} className="mt-7">
              {cta("w-full bg-[#2a1140] text-white hover:bg-[#46266a] sm:w-auto")}
            </div>
          </div>

          {/* A card to play with: pick a shop type, press stamp */}
          <div data-testid="card-demo" className="mx-auto w-full min-w-0 max-w-md">
            <div role="group" aria-label={c.demo.typeLabel} className="flex flex-wrap gap-1.5 sm:gap-2">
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
        {/* -------------------------------------------------------- How it works */}
        <section className={`${s.onDark} bg-[#2a1140] pb-20 pt-14 text-white lg:pb-28 lg:pt-20`}>
          <div className={s.wrap}>
            <h2 className={s.h2}>{c.how.title}</h2>
            <ol className="mt-10 grid gap-14 md:grid-cols-3 md:gap-6 lg:gap-10">
              {[
                { ...c.how.scan, scene: <ScanScene copy={c.how.scan} /> },
                { ...c.how.stamps, scene: <StampsScene copy={c.how.stamps} /> },
                { ...c.how.remind, scene: <RemindScene copy={c.how.remind} /> },
              ].map((step, i) => (
                <li key={step.title} className="flex min-w-0 flex-col">
                  <div className="flex items-center gap-4 md:block">
                    <span className="relative flex h-14 w-14 shrink-0 items-center justify-center text-[#2a1140] lg:h-16 lg:w-16">
                      <StampShape className="absolute inset-0 h-full w-full" />
                      <span className={`${s.numeral} relative`}>{i + 1}</span>
                    </span>
                    <div className="md:mt-4">
                      <h3 className={s.h3}>{step.title}</h3>
                      <p className="mt-1 text-lg font-medium text-[#d9c8f2]">{step.body}</p>
                    </div>
                  </div>
                  <div className="mt-6 md:mt-auto md:pt-6">{step.scene}</div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ------------------------------------------- Each customer's own rhythm */}
        <section className="bg-[#ede4ff] py-20 lg:py-28">
          <div className={`${s.wrap} grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-16`}>
            <div>
              <h2 className={s.h2}>
                {c.rhythm.title[0]} <span className="block">{c.rhythm.title[1]}</span>
              </h2>
              <p className="mt-5 text-xl font-medium leading-relaxed text-[#533d68]">{c.rhythm.body}</p>
            </div>
            <div role="img" aria-label={c.rhythm.chartLabel}>
              <div aria-hidden className="relative space-y-8 pt-9">
                <div className="absolute inset-y-0" style={at(TODAY)}>
                  <span className="absolute top-0 -translate-x-1/2 whitespace-nowrap text-[0.9375rem] font-bold rtl:translate-x-1/2">
                    {c.rhythm.today}
                  </span>
                  <span className="absolute bottom-0 top-8 w-0.5 bg-[#2a1140]" />
                </div>
                <Rhythm {...c.rhythm.late} visits={[2, 4, 6, 8]} next={10} late />
                <Rhythm {...c.rhythm.onTime} visits={[0.6, 4.6, 8.6]} next={12.4} late={false} />
              </div>
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------------- Price */}
        <section className="bg-white py-16 lg:py-24">
          <div className={s.wrap}>
            <div className="rounded-[28px] bg-[#ffc629] p-6 sm:p-9 lg:flex lg:items-center lg:justify-between lg:gap-12 lg:p-12">
              <div>
                <h2 className={s.h3Large}>{c.price.title}</h2>
                <p className="mt-2 max-w-[34rem] text-balance text-xl font-semibold leading-relaxed">{c.price.body}</p>
              </div>
              <div ref={priceCta} className="mt-6 shrink-0 lg:mt-0">
                {cta("w-full bg-[#2a1140] text-white hover:bg-[#46266a] sm:w-auto")}
              </div>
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
            {c.final.title}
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

      <a
        href={waHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={c.cta}
        data-testid="whatsapp-float"
        className={`${s.float} ${ctaInView ? s.floatAside : ""}`}
      >
        <WhatsAppIcon className="h-8 w-8" />
      </a>
    </div>
  );
}
