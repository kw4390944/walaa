"use client";

import React from "react";
import { OwnerAccount } from "@/components/owner-account";
import { SubscriptionLine } from "@/components/shop/subscription";
import { useAppState } from "@/lib/design-context";

export default function AccountPage() {
  const { locale } = useAppState();
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold text-[var(--ink)]">{locale === "ar" ? "حسابي" : "My account"}</h1>
        <SubscriptionLine />
      </div>
      <OwnerAccount />
    </div>
  );
}
