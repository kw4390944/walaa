import { affordableGifts } from "./catalog";
import type { Business, LoyaltyCardRecord } from "./types";

/** What the open card shows at one moment. */
export interface CardStep {
  stamps: number;
  required: number;
  /** The yellow "your gift is ready" side is up */
  ready: boolean;
  /** Stamps from this one on have just been given, so they land in front of the customer */
  from?: number;
  /** A gift was earned just now */
  celebrate?: boolean;
}

function readyCount(card: LoyaltyCardRecord, business: Business): number {
  return business.stampMode === "service"
    ? affordableGifts(business.gifts, card.currentStamps).length
    : card.rewardsAvailable;
}

export function stillStep(card: LoyaltyCardRecord, business: Business): CardStep {
  return {
    stamps: card.currentStamps,
    required: card.stampsRequired ?? business.stampsRequired,
    ready: readyCount(card, business) > 0,
  };
}

/**
 * The card changed while the customer was looking (or since they last looked):
 * the steps to show, in order. The last one is always the card as it is now.
 */
export function cardSteps(prev: LoyaltyCardRecord, next: LoyaltyCardRecord, business: Business): CardStep[] {
  const now = stillStep(next, business);
  if (prev.id !== next.id) return [now];

  const before = readyCount(prev, business);
  const after = readyCount(next, business);
  const earned = after > before;

  if (business.stampMode === "service") {
    if (next.currentStamps <= prev.currentStamps) return [now];
    if (earned && before === 0) {
      return [
        { ...now, ready: false, from: prev.currentStamps },
        { ...now, celebrate: true },
      ];
    }
    return [{ ...now, from: prev.currentStamps, celebrate: earned }];
  }

  // Taking a stamp back can also bring a gift back; only a new visit is a reason to celebrate
  if (earned && next.totalVisits > prev.totalVisits) {
    if (before > 0) return [{ ...now, from: 0, celebrate: true }];
    const required = prev.stampsRequired ?? business.stampsRequired;
    return [
      // The card fills up first, then turns over
      { stamps: required, required, ready: false, from: Math.min(prev.currentStamps, required - 1) },
      { ...now, celebrate: true },
    ];
  }
  if (next.currentStamps > prev.currentStamps) return [{ ...now, from: prev.currentStamps }];
  return [now];
}
