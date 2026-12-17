"use client";

import React, { use, useEffect, useState } from "react";
import { notFound } from "next/navigation";
import { useAppState } from "@/lib/design-context";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase-live";
import { EnrollmentView } from "@/components/enrollment-view";
import type { Business, BusinessCategory } from "@/lib/types";

export default function JoinBusinessPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const { businesses } = useAppState();
  const localMatch = businesses.find((b) => b.slug === slug);

  const [remoteBusiness, setRemoteBusiness] = useState<Business | null>(null);
  const [claimToken, setClaimToken] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(() => !localMatch && isSupabaseConfigured());
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const claim = new URLSearchParams(window.location.search).get("claim");
      if (claim) setClaimToken(claim);
    }
  }, []);

  useEffect(() => {
    if (localMatch || !isSupabaseConfigured()) {
      setLoading(false);
      return;
    }
    const sb = getBrowserSupabase();
    if (!sb) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await sb.rpc("public_get_shop", { p_slug: slug });
        if (cancelled) return;
        const bizRaw = (data?.business ?? (data?.id ? data : null)) as Record<string, unknown> | null;
        if (error || !bizRaw || !bizRaw.id) {
          setMissing(true);
        } else {
          const name = String(bizRaw.name ?? "Shop");
          const mapped: Business = {
            id: String(bizRaw.id),
            slug: String(bizRaw.slug),
            name,
            nameAr: String(bizRaw.nameAr ?? bizRaw.name_ar ?? name),
            monogram: name.slice(0, 2).toUpperCase(),
            category: String(bizRaw.category ?? "barbershop") as BusinessCategory,
            cardTheme: "obsidian",
            neighborhood: String(bizRaw.neighborhood ?? ""),
            neighborhoodAr: String(bizRaw.neighborhoodAr ?? bizRaw.neighborhood ?? ""),
            stampsRequired: Number(bizRaw.stampsRequired ?? bizRaw.stamps_required ?? 5),
            rewardTitle: String(bizRaw.rewardTitle ?? bizRaw.reward_title ?? "Free Service"),
            rewardTitleAr: String(bizRaw.rewardTitleAr ?? bizRaw.reward_title_ar ?? "خدمة مجانية"),
            stampCooldownMinutes: 10,
            remindersEnabled: true,
            inactivityDays: 20,
            minDaysBetweenReminders: 14,
            reminderMessage: "",
            reminderMessageAr: "",
            birthdayRemindersEnabled: false,
            birthdayMessage: "",
            birthdayMessageAr: "",
          };
          setRemoteBusiness(mapped);
        }
      } catch {
        if (!cancelled) setMissing(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, localMatch]);

  const business = localMatch ?? remoteBusiness;

  if (loading) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
      </main>
    );
  }

  if (missing || !business) {
    notFound();
  }

  return (
    <main>
      <EnrollmentView business={business} claimToken={claimToken} />
    </main>
  );
}
