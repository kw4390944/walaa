"use client";

import React from "react";
import { Gift } from "lucide-react";
import { BrandMark, StampShape } from "@/components/brand-mark";
import { QrCodeSvg } from "@/components/qr-code";
import type { START_COPY } from "./copy";
import { DEMO_LOGOS } from "./demo-logos";
import s from "./scenes.module.css";

type HowCopy = (typeof START_COPY)["ar"]["how"];

const CafeLogo = DEMO_LOGOS.cafe;
const QR_VALUE = "https://walaa-tau.vercel.app/start";

/** A phone moves over the shop's code, reads it, and the card opens on it. */
export function ScanScene({ copy }: { copy: HowCopy["scan"] }) {
  return (
    <div aria-hidden className={s.stage}>
      <div className={s.poster}>
        <QrCodeSvg value={QR_VALUE} size={136} />
        <span className={s.posterText}>{copy.poster}</span>
      </div>
      <div className={`${s.phone} ${s.scanPhone}`}>
        <div className={s.camera}>
          <QrCodeSvg value={QR_VALUE} size={92} />
          <span className={s.scanLine} />
        </div>
        <div className={s.openedCard}>
          <CafeLogo className="h-12 w-12 text-[#ffc629]" />
          <span className={s.openedName}>{copy.card}</span>
          <span className="flex gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={s.dot} />
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Stamps land one by one, the gift appears, the card empties and starts again. */
export function StampsScene({ copy }: { copy: HowCopy["stamps"] }) {
  return (
    <div aria-hidden className={s.stage}>
      <div className={s.card}>
        <span className={s.cardHead}>
          <CafeLogo className="h-8 w-8 text-[#ffc629]" />
          {copy.shop}
        </span>
        <span className="flex justify-between gap-1.5">
        {[s.stamp1, s.stamp2, s.stamp3, s.stamp4, s.stamp5].map((cls, i) => (
          <span key={i} className={s.slot}>
            <span className={`${s.stamp} ${cls}`}>
              <StampShape className="absolute inset-0 h-full w-full" />
              <CafeLogo className="relative h-[48%] w-[48%]" />
            </span>
          </span>
        ))}
        </span>
      </div>
      <div className={s.gift}>
        <span className={s.giftStamp}>
          <StampShape fill="#ff5436" className="absolute inset-0 h-full w-full" />
          <Gift className="relative h-12 w-12" strokeWidth={2.2} />
        </span>
        <span className={s.giftText}>{copy.gift}</span>
      </div>
    </div>
  );
}

/** Reminders drop onto a phone and are swiped away, one after the other. */
export function RemindScene({ copy }: { copy: HowCopy["remind"] }) {
  return (
    <div aria-hidden className={s.stage}>
      <div className={`${s.phone} ${s.lockPhone}`}>
        <span className={s.clock}>5:30</span>
      </div>
      {copy.notes.map((n, i) => (
        <div key={n.shop} className={`${s.note} ${i ? s.noteSecond : ""}`}>
          <BrandMark className="h-10 w-10 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="font-bold">{n.shop}</span>
              <span className="text-xs font-medium text-[#746486]">{copy.now}</span>
            </span>
            <span className="block text-[0.9375rem] font-medium leading-snug">{n.text}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
