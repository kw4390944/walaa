"use client";

import { useEffect, useRef, useState } from "react";
import { cardSteps, stillStep, type CardStep } from "@/lib/card-moments";
import type { Business, LoyaltyCardRecord } from "@/lib/types";

/** How long a full card stays up before it turns over */
const FILL_MS = 1500;

/** The card's current step; new stamps land and new gifts turn the card over, one after the other. */
export function useCardSteps(card: LoyaltyCardRecord, business: Business): CardStep {
  const [step, setStep] = useState<CardStep>(() => stillStep(card, business));
  const last = useRef(card);

  useEffect(() => {
    const steps = cardSteps(last.current, card, business);
    last.current = card;
    setStep(steps[0]);
    if (steps[0].from !== undefined) {
      try {
        navigator.vibrate?.(60);
      } catch {
        // Not allowed here: the card still moves
      }
    }
    if (steps.length < 2) return;
    const timer = window.setTimeout(() => setStep(steps[1]), FILL_MS);
    return () => window.clearTimeout(timer);
  }, [card, business]);

  return step;
}
