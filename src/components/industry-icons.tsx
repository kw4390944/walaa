"use client";

import React from "react";
import { motion, useReducedMotion } from "motion/react";
import type { BusinessCategory } from "@/lib/types";

interface IndustryIconProps {
  category: BusinessCategory;
  className?: string;
  animate?: boolean;
}

/**
 * Bespoke, crisp vector emblems per business category — used on Loyalty Cards
 * and as collected stamp seals (scissors for barbershop, steaming cup for cafe, etc.).
 */
export function IndustryEmblem({
  category,
  className = "h-6 w-6",
  animate = false,
}: IndustryIconProps) {
  const reduced = useReducedMotion();
  const shouldAnimate = animate && !reduced;

  if (category === "barbershop") {
    return (
      <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className={className}>
        {/* Barber Shears / Precision Scissors */}
        <circle cx="7.5" cy="8.5" r="3.2" stroke="currentColor" strokeWidth="2.1" />
        <circle cx="7.5" cy="19.5" r="3.2" stroke="currentColor" strokeWidth="2.1" />
        <path
          d="M10.4 10.3L23.5 18.8"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M10.4 17.7L23.5 9.2"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="15.2" cy="14" r="1.2" fill="currentColor" />
      </svg>
    );
  }

  if (category === "cafe") {
    return (
      <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className={className}>
        {/* Animated Steaming Coffee Cup */}
        <motion.path
          d="M9.5 8.5C9.5 6.8 10.8 6.4 10.8 4.8"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          animate={shouldAnimate ? { y: [0, -1.8, 0], opacity: [0.45, 1, 0.45] } : undefined}
          transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.path
          d="M14 8C14 6.1 15.3 5.7 15.3 4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          animate={shouldAnimate ? { y: [0, -2.2, 0], opacity: [0.55, 1, 0.55] } : undefined}
          transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut", delay: 0.35 }}
        />
        <path
          d="M5.5 11.5H19V17.5C19 20.5 16.5 22.8 13.5 22.8H11C8 22.8 5.5 20.5 5.5 17.5V11.5Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M19 13H21.2C22.6 13 23.6 14 23.6 15.4C23.6 16.8 22.6 17.8 21.2 17.8H19"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <path d="M5 25.2H20" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    );
  }

  if (category === "car_wash") {
    return (
      <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className={className}>
        {/* Sleek Car + Shine Sparkle */}
        <path
          d="M5.5 16.5L7.8 11.2C8.3 10.1 9.4 9.5 10.6 9.5H17.4C18.6 9.5 19.7 10.1 20.2 11.2L22.5 16.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <rect
          x="4.2"
          y="15.8"
          width="19.6"
          height="6.2"
          rx="2.6"
          stroke="currentColor"
          strokeWidth="2"
        />
        <circle cx="8.5" cy="19" r="1.2" fill="currentColor" />
        <circle cx="19.5" cy="19" r="1.2" fill="currentColor" />
        {/* Shine star */}
        <path
          d="M22.5 4.2L23.2 6.3L25.3 7L23.2 7.7L22.5 9.8L21.8 7.7L19.7 7L21.8 6.3L22.5 4.2Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (category === "restaurant") {
    return (
      <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className={className}>
        <path
          d="M5 19.5C5 13.8 9 9.5 14 9.5C19 9.5 23 13.8 23 19.5H5Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <circle cx="14" cy="7.2" r="1.7" stroke="currentColor" strokeWidth="1.9" />
        <path d="M3.5 22.5H24.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      </svg>
    );
  }

  if (category === "salon") {
    return (
      <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className={className}>
        <path
          d="M14 4L16.3 11.7L24 14L16.3 16.3L14 24L11.7 16.3L4 14L11.7 11.7L14 4Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className={className}>
      <path
        d="M14 4.5L17 10.6L23.6 11.6L18.8 16.3L19.9 22.9L14 19.8L8.1 22.9L9.2 16.3L4.4 11.6L11 10.6L14 4.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Compact stamp seal icon placed inside each collected stamp circle.
 */
export function IndustryStampSeal({
  category,
  className = "h-5 w-5",
}: {
  category: BusinessCategory;
  className?: string;
}) {
  if (category === "barbershop") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={className}>
        <circle cx="6.5" cy="7" r="2.5" stroke="currentColor" strokeWidth="2.1" />
        <circle cx="6.5" cy="17" r="2.5" stroke="currentColor" strokeWidth="2.1" />
        <path d="M9 8.5L20 16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M9 15.5L20 8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }

  if (category === "cafe") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={className}>
        <path d="M8.5 6.5C8.5 5 9.6 4.7 9.6 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M12.5 6C12.5 4.5 13.6 4.2 13.6 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path
          d="M5 9.5H16V14.5C16 17 14 19 11.5 19H9.5C7 19 5 17 5 14.5V9.5Z"
          stroke="currentColor"
          strokeWidth="2.1"
        />
        <path
          d="M16 11H17.8C19 11 19.8 11.8 19.8 13C19.8 14.2 19 15 17.8 15H16"
          stroke="currentColor"
          strokeWidth="2"
        />
      </svg>
    );
  }

  if (category === "car_wash") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={className}>
        <path
          d="M12 4C12 4 6.5 10.4 6.5 14.5C6.5 17.5 9 20 12 20C15 20 17.5 17.5 17.5 14.5C17.5 10.4 12 4 12 4Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path d="M10 15.2C10 16.4 10.9 17.3 12.1 17.3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={className}>
      <path
        d="M5.5 12.5L9.8 16.8L18.5 7.5"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
