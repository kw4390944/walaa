"use client";

import React from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { Check, Gift, Undo2, WifiOff } from "lucide-react";
import type { Locale } from "@/lib/types";
import { stampWord } from "@/lib/counter-text";
import { StampDots } from "./stamp-dots";

export type Outcome =
  | {
      kind: "stamp";
      cardId: string;
      name: string;
      stamps: number;
      /** 0 = no fixed number (stamps per service) */
      required: number;
      /** "+2" line, only when it was more than one */
      extra: string | null;
      txId: string | null;
      /** The gift this stamp finished */
      gift: string | null;
    }
  | { kind: "gift"; cardId: string; name: string; title: string; txId: string | null };

/**
 * The whole screen says what happened, readable from a metre away:
 * name, then the count, both sized to the width of the phone.
 */
export function ResultScreen({
  outcome,
  canUndo,
  canGive,
  onUndo,
  onGive,
  onClose,
  locale,
}: {
  outcome: Outcome;
  canUndo: boolean;
  canGive: boolean;
  onUndo: () => void;
  onGive: () => void;
  onClose: () => void;
  locale: Locale;
}) {
  const ar = locale === "ar";
  const ready = outcome.kind === "stamp" && outcome.gift !== null;
  const colors = ready ? { backgroundColor: "#ffc629", color: "#2a1140" } : { backgroundColor: "#14723c", color: "#ffffff" };
  const soft = ready ? "bg-[#2a1140]/10" : "bg-white/15";

  // Long names and phone numbers get a smaller size, so two lines always hold them
  const nameSize = outcome.name.length > 11 ? "min(10vw, 4rem)" : "min(15vw, 6rem)";
  const wide = outcome.kind === "stamp" && (!outcome.required || `${outcome.stamps}${outcome.required}`.length > 2);

  return createPortal(
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.16 }}
      role="status"
      data-testid="result-screen"
      data-kind={ready ? "gift-ready" : outcome.kind}
      onClick={onClose}
      style={{ ...colors, paddingTop: "calc(var(--safe-top) + 1.5rem)", paddingBottom: "calc(var(--safe-bottom) + 1.5rem)" }}
      className="fixed inset-0 z-[70] flex cursor-pointer flex-col items-center px-6 text-center"
    >
      <div className="flex w-full max-w-lg min-h-0 flex-1 flex-col items-center justify-center gap-4">
        <span className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full ${soft}`}>
          {outcome.kind === "gift" || ready ? <Gift className="h-8 w-8" /> : <Check className="h-9 w-9" strokeWidth={3} />}
        </span>

        <p data-testid="result-name" style={{ fontSize: nameSize }} className="line-clamp-2 w-full shrink-0 font-extrabold leading-[1.25] [overflow-wrap:anywhere]">
          <bdi>{outcome.name}</bdi>
        </p>

        {outcome.kind === "gift" ? (
          <div>
            <p className="line-clamp-2 text-4xl font-extrabold leading-snug [overflow-wrap:anywhere]">
              <bdi>{outcome.title}</bdi>
            </p>
            <p className="mt-1 text-xl font-bold">{ar ? "اتسلّمت" : "Given"}</p>
          </div>
        ) : ready ? (
          <div>
            <p className="text-xl font-bold">{ar ? "الهدية جاهزة" : "Gift ready"}</p>
            <p data-testid="result-gift" className="mt-1 line-clamp-2 text-4xl font-extrabold leading-snug [overflow-wrap:anywhere]">
              <bdi>{outcome.gift}</bdi>
            </p>
          </div>
        ) : (
          <>
            <p
              data-testid="result-count"
              style={{ fontSize: wide ? "min(21vw, 9rem)" : "min(30vw, 12rem)" }}
              className="tnum whitespace-nowrap font-extrabold leading-none"
            >
              {outcome.required ? (
                <>
                  {outcome.stamps} <span className="text-[0.55em]">{ar ? "من" : "of"}</span> {outcome.required}
                </>
              ) : (
                stampWord(outcome.stamps, locale)
              )}
            </p>
            <StampDots filled={outcome.stamps} total={outcome.required} tone="light" />
          </>
        )}
        {outcome.kind === "stamp" && outcome.extra && (
          <p className={`rounded-full px-4 py-1.5 text-base font-bold ${soft}`}>{outcome.extra}</p>
        )}
      </div>

      <div className="flex w-full max-w-sm flex-col gap-2.5" onClick={(e) => e.stopPropagation()}>
        {ready && canGive && (
          <button
            type="button"
            onClick={onGive}
            data-testid="result-give"
            className="h-14 cursor-pointer rounded-full bg-[#2a1140] text-lg font-extrabold text-white"
          >
            {ar ? "سلّم الهدية" : "Give the gift"}
          </button>
        )}
        {ready && (
          <button type="button" onClick={onClose} className={`h-13 min-h-[52px] cursor-pointer rounded-full text-base font-bold ${soft}`}>
            {canGive ? (ar ? "المرة الجاية" : "Next time") : ar ? "تمام" : "OK"}
          </button>
        )}
        {canUndo && outcome.txId && (
          <button
            type="button"
            onClick={onUndo}
            data-testid="result-undo"
            className={`flex h-14 cursor-pointer items-center justify-center gap-2 rounded-full text-lg font-extrabold ${ready ? "" : soft}`}
          >
            <Undo2 className="h-5 w-5" />
            {ar ? "رجوع" : "Undo"}
          </button>
        )}
      </div>
    </motion.div>,
    document.body,
  );
}

/** Nothing was saved. Stays until the person decides. */
export function FailScreen({ onRetry, onClose, locale }: { onRetry: () => void; onClose: () => void; locale: Locale }) {
  const ar = locale === "ar";
  return createPortal(
    <div
      role="alert"
      data-testid="fail-screen"
      style={{ backgroundColor: "#b91c1c", color: "#fff", paddingTop: "calc(var(--safe-top) + 1.5rem)", paddingBottom: "calc(var(--safe-bottom) + 1.5rem)" }}
      className="fixed inset-0 z-[70] flex flex-col items-center px-6 text-center"
    >
      <div className="flex flex-1 flex-col items-center justify-center gap-5">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white/15">
          <WifiOff className="h-10 w-10" />
        </span>
        <p className="text-4xl font-extrabold leading-tight">{ar ? "ماتسجّلش" : "Not saved"}</p>
        <p className="text-lg font-bold text-white/85">{ar ? "شوف النت وجرّب تاني" : "Check the internet and try again"}</p>
      </div>
      <div className="flex w-full max-w-sm flex-col gap-2.5">
        <button type="button" onClick={onRetry} data-testid="fail-retry" className="h-14 cursor-pointer rounded-full bg-white text-lg font-extrabold text-[#b91c1c]">
          {ar ? "جرّب تاني" : "Try again"}
        </button>
        <button type="button" onClick={onClose} className="h-13 min-h-[52px] cursor-pointer rounded-full bg-white/15 text-base font-bold">
          {ar ? "إلغاء" : "Cancel"}
        </button>
      </div>
    </div>,
    document.body,
  );
}
