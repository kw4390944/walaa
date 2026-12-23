"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { BrandMark } from "@/components/brand-mark";
import { LoyaltyCard } from "@/components/loyalty-card";
import { useAppState } from "@/lib/design-context";
import { CATEGORY_PRESETS } from "@/lib/domain";
import type { Business } from "@/lib/types";
import { START_COPY } from "./copy";
import { DEMO_LOGOS, type DemoType } from "./demo-logos";
import s from "./start.module.css";

const TYPES: DemoType[] = ["barbershop", "cafe", "restaurant", "car_wash"];
/** The same for every type, so the card keeps its height while it rotates */
const STAMPS = 5;
const START_STAMPS = 3;

export function exampleShop(type: DemoType, name: string, line: string): Business {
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
    stampsRequired: STAMPS,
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

/** Example card that goes through the shop types by itself until the visitor touches it. */
export function CardDemo() {
  const { locale, direction } = useAppState();
  const c = START_COPY[locale].demo;
  const [{ type, stamps }, setCard] = useState({ type: TYPES[0], stamps: START_STAMPS });
  const [auto, setAuto] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!auto || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let onScreen = true;
    const io = new IntersectionObserver(([e]) => (onScreen = e.isIntersecting));
    if (box.current) io.observe(box.current);
    // One stamp lands, then the next shop type comes in
    const id = window.setInterval(() => {
      if (!onScreen || document.hidden) return;
      setCard((v) =>
        v.stamps === START_STAMPS
          ? { ...v, stamps: v.stamps + 1 }
          : { type: TYPES[(TYPES.indexOf(v.type) + 1) % TYPES.length], stamps: START_STAMPS },
      );
    }, 1500);
    return () => {
      io.disconnect();
      window.clearInterval(id);
    };
  }, [auto]);

  const full = stamps >= STAMPS;

  return (
    <div ref={box} data-testid="card-demo" className="mx-auto w-full min-w-0 max-w-md">
      <div role="group" aria-label={c.typeLabel} className="flex gap-1.5 sm:gap-2">
        {TYPES.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === type}
            data-press={`demo-${k}`}
            onClick={() => {
              setAuto(false);
              setCard({ type: k, stamps: START_STAMPS });
            }}
            className={`h-11 flex-auto cursor-pointer whitespace-nowrap rounded-full px-1.5 text-[clamp(0.78rem,3.7vw,0.9375rem)] font-bold transition-colors duration-300 ${
              k === type ? "bg-[#2a1140] text-white" : "bg-[#2a1140]/10 hover:bg-[#2a1140]/20"
            }`}
          >
            {c.types[k]}
          </button>
        ))}
      </div>
      <div data-testid="demo-world" className={s.world}>
        {TYPES.map((k) => (
          <Image
            key={k}
            src={`/start/world-${k}.jpg`}
            alt=""
            fill
            sizes="(min-width: 480px) 448px, 100vw"
            priority={k === TYPES[0]}
            loading={k === TYPES[0] ? undefined : "eager"}
            className={`object-cover transition-opacity duration-500 ${k === type ? "opacity-100" : "opacity-0"}`}
          />
        ))}
        <div className={s.heroPhone}>
          <div className={s.heroCard}>
            <LoyaltyCard
              showCount
              business={exampleShop(type, c.types[type], c.cardLine)}
              currentStamps={stamps}
              rewardsAvailable={full ? 1 : 0}
              direction={direction}
              locale={locale}
              logo={DEMO_LOGOS[type]}
              highlightNewest
            />
          </div>
        </div>
        {stamps > 0 && (
          <span key={`${type}-${stamps}`} aria-hidden className={s.plusOne}>
            {c.plusOne}
          </span>
        )}
        <div key={type} aria-hidden className={s.heroNote}>
          <BrandMark className="h-9 w-9 shrink-0" />
          <span className="min-w-0">
            <span className="block text-sm font-bold leading-snug">{c.types[type]}</span>
            <span className="block text-sm font-medium leading-snug">{c.notes[type]}</span>
          </span>
        </div>
      </div>
      <button
        type="button"
        data-testid="demo-stamp"
        data-press="demo-stamp"
        onClick={() => {
          setAuto(false);
          setCard({ type, stamps: full ? 0 : stamps + 1 });
        }}
        className="mt-4 h-14 w-full cursor-pointer rounded-full border-2 border-[#2a1140] bg-white text-lg font-bold transition-transform active:scale-[0.98]"
      >
        {full ? c.restart : c.stamp}
      </button>
      <p aria-live="polite" className="sr-only">
        {full ? c.done : ""}
      </p>
    </div>
  );
}
