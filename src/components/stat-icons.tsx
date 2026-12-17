import React from "react";

interface StatIconProps {
  className?: string;
}

/**
 * Bespoke crisp outline icon for Clients / العملاء.
 * Designed to sit directly on the lavender tile with zero white box background.
 */
export function ClientsOutlineIcon({ className = "h-9 w-9" }: StatIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" className={className}>
      {/* Primary regular customer */}
      <circle cx="12.5" cy="10.5" r="4.1" stroke="currentColor" strokeWidth="2.1" />
      <path
        d="M4.5 25C4.5 20.2 8 17.5 12.5 17.5C17 17.5 20.5 20.2 20.5 25"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      {/* Returning secondary customer behind */}
      <path
        d="M20.2 8.2C22.2 8.2 23.8 9.8 23.8 11.8C23.8 13.8 22.2 15.4 20.2 15.4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M22.2 18.2C25.3 18.8 27.5 21 27.5 24.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Bespoke crisp outline icon for Weekly Visits / زيارات الأسبوع.
 * Rounded calendar sheet with verified visit checkmark stamp — zero white box.
 */
export function WeeklyVisitsOutlineIcon({ className = "h-9 w-9" }: StatIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" className={className}>
      <rect
        x="4.5"
        y="7.2"
        width="23"
        height="20.3"
        rx="4.6"
        stroke="currentColor"
        strokeWidth="2.1"
      />
      <path
        d="M10.5 4.5V9.2M21.5 4.5V9.2"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path d="M4.8 13.2H27.2" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M11.8 20.3L14.8 23.1L20.4 17.2"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Bespoke crisp outline icon for Gift Rewards Ready / هدايا جاهزة.
 * Clean wrapped gift box with sculpted bow loops — zero white box.
 */
export function GiftRewardOutlineIcon({ className = "h-9 w-9" }: StatIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" className={className}>
      {/* Gift lid */}
      <rect
        x="4.5"
        y="11"
        width="23"
        height="4.6"
        rx="1.8"
        stroke="currentColor"
        strokeWidth="2.1"
      />
      {/* Gift box body */}
      <path
        d="M6.8 15.6V24.4C6.8 26.1 8.1 27.5 9.8 27.5H22.2C23.9 27.5 25.2 26.1 25.2 24.4V15.6"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      {/* Vertical ribbon */}
      <path d="M16 11V27.5" stroke="currentColor" strokeWidth="2" />
      {/* Sculpted bow loops */}
      <path
        d="M16 11C16 7.8 13.9 5.3 11.4 5.3C9.6 5.3 8.6 6.5 8.6 8C8.6 9.6 10 11 12.2 11H16Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M16 11C16 7.8 18.1 5.3 20.6 5.3C22.4 5.3 23.4 6.5 23.4 8C23.4 9.6 22 11 19.8 11H16Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
