"use client";

import React, { useEffect, useRef, useState } from "react";
import { Gift } from "lucide-react";
import { BrandMark, StampShape } from "@/components/brand-mark";
import { QrCodeSvg } from "@/components/qr-code";
import { useAppState } from "@/lib/design-context";
import { START_COPY } from "./copy";
import { DEMO_LOGOS } from "./demo-logos";
import s from "./scenes.module.css";

export const QR_VALUE = "https://tany-eg.vercel.app";
const CafeLogo = DEMO_LOGOS.cafe;
/** How long the phone stays on each step */
const STEP_MS = [5500, 7000, 6000];

/** The café card used in every scene: `stamps` are filled, `landing` lets them land one by one. */
export function MiniCard({ name, stamps, landing = false }: { name: string; stamps: number; landing?: boolean }) {
  return (
    <div className={s.card}>
      <span className={s.cardHead}>
        <CafeLogo className="h-7 w-7 text-[#ffc629]" />
        {name}
      </span>
      <span className="flex justify-between gap-1">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className={s.slot}>
            {i < stamps && (
              <span
                className={`${s.stamp} ${landing ? s.landing : ""}`}
                style={landing ? { animationDelay: `${0.5 + i * 0.7}s` } : undefined}
              >
                <StampShape className="absolute inset-0 h-full w-full" />
                <CafeLogo className="relative h-[48%] w-[48%]" />
              </span>
            )}
          </span>
        ))}
      </span>
    </div>
  );
}

/** One phone goes through the three steps; each step lights up while the phone shows it. */
export function Story() {
  const { locale } = useAppState();
  const c = START_COPY[locale].how;
  const [step, setStep] = useState(0);
  const [onScreen, setOnScreen] = useState(false);
  const [still, setStill] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0.25 });
    if (box.current) io.observe(box.current);
    return () => io.disconnect();
  }, []);

  const playing = onScreen && !still;
  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => setStep((v) => (v + 1) % 3), STEP_MS[step]);
    return () => window.clearTimeout(id);
  }, [step, playing]);

  return (
    <div ref={box} data-testid="story" className="mt-8 grid items-center gap-7 md:grid-cols-2 md:gap-14 lg:mt-12">
      <div aria-hidden className={s.stage}>
        <div className={`${s.phone} ${s.storyPhone}`}>
          {/* The key restarts the scene each time its step comes round */}
          <div key={`${step}-${playing}`} className={`${s.screen} ${playing ? "" : s.still}`}>
            {step === 0 && (
              <>
                <div className={s.camera}>
                  <div className={s.poster}>
                    <QrCodeSvg value={QR_VALUE} size={118} />
                    <span className={s.posterText}>{c.scan.poster}</span>
                  </div>
                  <span className={s.scanLine} />
                </div>
                <div className={s.opened}>
                  <MiniCard name={c.shop} stamps={0} />
                </div>
              </>
            )}
            {step === 1 && (
              <div className={s.home}>
                <MiniCard name={c.shop} stamps={5} landing />
                <div className={s.gift}>
                  <span className={s.giftStamp}>
                    <StampShape fill="#ff5436" className="absolute inset-0 h-full w-full" />
                    <Gift className="relative h-9 w-9" strokeWidth={2.2} />
                  </span>
                  {c.stamps.gift}
                </div>
              </div>
            )}
            {step === 2 && (
              <div className={s.lock}>
                <span className={s.clock}>5:30</span>
                <div className={s.note}>
                  <BrandMark className="h-9 w-9 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-bold">{c.shop}</span>
                      <span className="text-xs font-medium text-[#746486]">{c.remind.now}</span>
                    </span>
                    <span className="block text-sm font-medium leading-snug">{c.remind.note}</span>
                  </span>
                </div>
                <div className={s.lockCard}>
                  <MiniCard name={c.shop} stamps={4} />
                  <span className={s.left}>{c.remind.left}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <ol className="space-y-2.5">
        {[c.scan, c.stamps, c.remind].map((item, i) => (
          <li key={item.title}>
            <button
              type="button"
              aria-current={i === step ? "step" : undefined}
              onClick={() => setStep(i)}
              className={`${s.step} ${i === step ? s.stepOn : ""}`}
            >
              <span className={s.stepNumber}>
                <StampShape fill={i === step ? "#2a1140" : "#ffc629"} className="absolute inset-0 h-full w-full" />
                <span className="relative">{i + 1}</span>
              </span>
              <span className="min-w-0">
                <span className={s.stepTitle}>{item.title}</span>
                <span className="block text-base font-medium lg:text-lg">{item.body}</span>
              </span>
              {i === step && playing && (
                <span aria-hidden className={s.progress} style={{ animationDuration: `${STEP_MS[i]}ms` }} />
              )}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
