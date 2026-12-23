"use client";

import React from "react";
import { FeatureSwitches } from "@/components/feature-switches";
import { OwnerAccount } from "@/components/owner-account";
import { ShopDetails } from "@/components/shop/shop-details";
import { ShopLinkBox } from "@/components/shop/shop-link-box";
import { SubscriptionLine } from "@/components/shop/subscription";
import { useAppState } from "@/lib/design-context";

/** The owner's page. A manager who may edit the settings gets the shop's details only. */
export default function AccountPage() {
  const { locale, viewer } = useAppState();
  const ar = locale === "ar";
  if (viewer.kind !== "owner")
    return (
      <div className="mx-auto max-w-2xl">
        <ShopDetails />
      </div>
    );
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold text-[var(--ink)]">{ar ? "حسابي" : "My account"}</h1>
        <SubscriptionLine />
      </div>
      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <ShopDetails />
        <div className="min-w-0 space-y-5">
          <ShopLinkBox />
          <FeatureSwitches />
        </div>
      </div>
      <OwnerAccount />
    </div>
  );
}
