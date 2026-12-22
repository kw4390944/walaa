import React from "react";

/** Made-up shop logos for the example card, drawn solid so they also read small inside a stamp. */
export type DemoType = "barbershop" | "cafe" | "restaurant" | "car_wash";

type LogoProps = { className?: string };

/** Barber pole */
function BarberLogo({ className }: LogoProps) {
  return (
    <svg aria-hidden viewBox="0 0 48 48" fill="currentColor" className={className}>
      <circle cx="24" cy="5" r="4" />
      <rect x="13" y="9.5" width="22" height="6" rx="3" />
      <rect x="13" y="35.5" width="22" height="6" rx="3" />
      <rect x="18" y="43" width="12" height="4" rx="2" />
      <path d="M16 17.5h6.5L16 24zM26.5 17.5H32v3.2L18.8 33.5H16v-5.6zM32 24.8v6l-2.8 2.7h-6.1z" />
    </svg>
  );
}

/** Cup with a bean on it */
function CafeLogo({ className }: LogoProps) {
  return (
    <svg aria-hidden viewBox="0 0 48 48" fill="currentColor" className={className}>
      <path
        fillRule="evenodd"
        d="M6 17h30v4h2.5a7.5 7.5 0 0 1 0 15h-4.3A13 13 0 0 1 23 42h-4A13 13 0 0 1 6 29zm30 8v4c0 1-.1 2-.3 3h2.8a3.5 3.5 0 0 0 0-7zM21 21.5c-4 0-6.6 3.4-6.6 7.5 0 1.3.3 2.5.8 3.5 3.6-1.4 3.2-6.4 8.2-10.4-.7-.4-1.5-.6-2.4-.6zm4.5 2.2c-4.6 3.4-4 8.5-8.3 10.6 1 1.3 2.3 2.2 3.8 2.2 4 0 6.6-3.4 6.6-7.5 0-2.2-.8-4.1-2.1-5.3z"
      />
      <path
        d="M15 13c-2.5-3 2-4.5 0-8M22 13c-2.5-3 2-5.5 0-9M29 13c-2.5-3 2-4.5 0-8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Fork and knife */
function RestaurantLogo({ className }: LogoProps) {
  return (
    <svg aria-hidden viewBox="0 0 48 48" fill="currentColor" className={className}>
      <path d="M9 5a2 2 0 0 1 4 0v10h2V5a2 2 0 0 1 4 0v10h2V5a2 2 0 0 1 4 0v13c0 4-2.2 6.6-5 7.6V42a3 3 0 0 1-6 0V25.6C11.2 24.6 9 22 9 18z" />
      <path d="M37 3.5c.8 0 1.5.7 1.5 1.5v37a3 3 0 0 1-6 0V29H30c-1.1 0-2-.9-2-2 0-11 3-21 9-23.5z" />
    </svg>
  );
}

/** Car under two drops */
function CarWashLogo({ className }: LogoProps) {
  return (
    <svg aria-hidden viewBox="0 0 48 48" fill="currentColor" className={className}>
      <path d="M15 2.5c2.5 3 4 5 4 7a4 4 0 0 1-8 0c0-2 1.5-4 4-7zM33 2.5c2.5 3 4 5 4 7a4 4 0 0 1-8 0c0-2 1.5-4 4-7z" />
      <path
        fillRule="evenodd"
        d="M14.5 16h19c1.9 0 3.5 1.2 4.2 2.9L40.5 26A5.5 5.5 0 0 1 45 31.4V39a2 2 0 0 1-2 2v2a3 3 0 0 1-6 0v-2H11v2a3 3 0 0 1-6 0v-2a2 2 0 0 1-2-2v-7.6A5.5 5.5 0 0 1 7.5 26l2.8-7.1A4.5 4.5 0 0 1 14.5 16zm-.6 4L11.6 26h24.8l-2.3-6zM11 30.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm26 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"
      />
    </svg>
  );
}

export const DEMO_LOGOS: Record<DemoType, React.ComponentType<LogoProps>> = {
  barbershop: BarberLogo,
  cafe: CafeLogo,
  restaurant: RestaurantLogo,
  car_wash: CarWashLogo,
};
