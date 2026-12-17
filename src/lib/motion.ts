import type { Transition } from "motion/react";

export const motionTokens = {
  duration: {
    instant: 0.1,
    fast: 0.18,
    normal: 0.28,
    slow: 0.42,
  },
  easing: {
    smooth: [0.22, 1, 0.36, 1] as const,
    sharp: [0.4, 0, 0.2, 1] as const,
  },
  distance: {
    sm: 8,
    md: 14,
  },
};

export const springs = {
  snappy: { type: "spring", stiffness: 360, damping: 30 } satisfies Transition,
  gentle: { type: "spring", stiffness: 220, damping: 26 } satisfies Transition,
  bouncy: { type: "spring", stiffness: 420, damping: 22 } satisfies Transition,
  pill: { type: "spring", stiffness: 440, damping: 34 } satisfies Transition,
};
