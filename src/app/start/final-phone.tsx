"use client";

import React from "react";
import { BrandMark } from "@/components/brand-mark";
import { LoyaltyCard } from "@/components/loyalty-card";
import { useAppState } from "@/lib/design-context";
import { exampleShop } from "./card-demo";
import { START_COPY } from "./copy";
import s from "./start.module.css";

/** Closing picture: a full card on a phone, rising from the bottom edge. */
export function FinalPhone() {
  const { locale, direction } = useAppState();
  const c = START_COPY[locale];
  const shop = {
    ...exampleShop("cafe", c.final.shop, c.final.card),
    rewardTitle: c.final.gift,
    rewardTitleAr: c.final.gift,
  };
  return (
    <div aria-hidden className={s.finalStage}>
      <div className={`${s.heroPhone} ${s.finalPhone}`}>
        <div className={s.heroCard}>
          <LoyaltyCard
            showCount
            business={shop}
            currentStamps={5}
            rewardsAvailable={1}
            direction={direction}
            locale={locale}
            logo={BrandMark}
          />
        </div>
      </div>
    </div>
  );
}
