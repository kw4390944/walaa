"use client";

import React, { use, useEffect, useState } from "react";
import { notFound, useRouter } from "next/navigation";
import { useAppState } from "@/lib/design-context";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase-live";
import { CustomerCardView } from "@/components/customer-card-view";
import type { Business, BusinessCategory, LoyaltyCardRecord } from "@/lib/types";

function mapRemoteBusiness(b: Record<string, unknown>): Business {
  const name = String(b.name ?? "Shop");
  return {
    id: String(b.id),
    slug: String(b.slug),
    name,
    nameAr: String(b.nameAr ?? b.name_ar ?? name),
    monogram: name.slice(0, 2).toUpperCase(),
    category: String(b.category ?? "barbershop") as BusinessCategory,
    cardTheme: "obsidian",
    neighborhood: String(b.neighborhood ?? ""),
    neighborhoodAr: String(b.neighborhoodAr ?? b.neighborhood ?? ""),
    stampsRequired: Number(b.stampsRequired ?? b.stamps_required ?? 5),
    rewardTitle: String(b.rewardTitle ?? b.reward_title ?? "Free Service"),
    rewardTitleAr: String(b.rewardTitleAr ?? b.reward_title_ar ?? "خدمة مجانية"),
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
}

function mapRemoteCard(c: Record<string, unknown>): LoyaltyCardRecord {
  return {
    id: String(c.id),
    businessId: String(c.businessId ?? c.business_id),
    customerId: String(c.customerId ?? c.customer_id),
    qrToken: String(c.qrToken ?? c.qr_token),
    currentStamps: Number(c.currentStamps ?? c.current_stamps ?? 0),
    rewardsAvailable: Number(c.rewardsAvailable ?? c.rewards_available ?? 0),
    totalRewardsRedeemed: Number(c.totalRewardsRedeemed ?? c.total_rewards_redeemed ?? 0),
    totalVisits: Number(c.totalVisits ?? c.total_visits ?? 0),
    lastVisitAt: c.lastVisitAt ? String(c.lastVisitAt) : new Date().toISOString(),
    notificationsEnabled: Boolean(c.notificationsEnabled ?? c.notifications_enabled ?? true),
    reminderStatus: "scheduled",
    daysSinceLastVisit: 0,
  };
}

export default function CustomerCardPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const router = useRouter();
  const { businesses, isOwnerAuthenticated, locale } = useAppState();
  const localMatch = businesses.find((b) => b.slug === slug);

  const [remoteBusiness, setRemoteBusiness] = useState<Business | null>(null);
  const [remoteCard, setRemoteCard] = useState<LoyaltyCardRecord | null>(null);
  const [claimBanner, setClaimBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(() => isSupabaseConfigured());
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      return;
    }

    const search = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const claimToken = search?.get("claim") ?? null;
    const isPreviewParam = search?.get("preview") === "1";
    const savedToken =
      typeof window !== "undefined" ? window.localStorage.getItem(`walaa_card_token_${slug}`) : null;

    // Owner previewing their own shop's card cleanly (never crashes on 0 clients)
    if (!savedToken && !claimToken && (isPreviewParam || isOwnerAuthenticated) && localMatch) {
      setLoading(false);
      return;
    }

    if (!savedToken) {
      router.replace(claimToken ? `/join/${slug}?claim=${encodeURIComponent(claimToken)}` : `/join/${slug}`);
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
        // If arrived from scanning the shop's live single-use QR, claim +1 stamp atomically
        if (claimToken) {
          const { data: claimRes } = await sb.rpc("public_claim_stamp_token", {
            p_token: claimToken,
            p_card_qr_token: savedToken,
          });
          if (!cancelled && claimRes) {
            if (claimRes.ok) {
              setClaimBanner(
                claimRes.rewardUnlocked
                  ? locale === "ar"
                    ? "مبروك! اكتملت بطاقتك ومكافأتك جاهزة الآن"
                    : "Congrats! Your reward is unlocked!"
                  : locale === "ar"
                    ? "تم إضافة ختم الزيارة بنجاح ✓"
                    : "Visit stamp added ✓",
              );
            } else if (claimRes.code === "ALREADY_USED" || claimRes.code === "EXPIRED") {
              setClaimBanner(
                locale === "ar"
                  ? "انتهت صلاحية كود الختم — اطلب من المحل تحديث الكود"
                  : "This stamp QR expired — ask the shop to refresh it",
              );
            } else if (claimRes.code === "COOLDOWN_ACTIVE") {
              setClaimBanner(
                locale === "ar"
                  ? "اتسجل لك ختم من شوية — تقدر تاخد الختم الجاي في زيارتك الجاية"
                  : "You were stamped just now — your next stamp comes on your next visit",
              );
            }
          }
          if (typeof window !== "undefined") {
            window.history.replaceState(null, "", `/card/${slug}`);
          }
        }

        const { data, error } = await sb.rpc("public_get_card_by_token", {
          p_qr_token: savedToken,
        });
        if (cancelled) return;
        if (error || !data || !data.ok || !data.card || !data.business) {
          if (typeof window !== "undefined") {
            window.localStorage.removeItem(`walaa_card_token_${slug}`);
          }
          if (!localMatch) {
            router.replace(`/join/${slug}`);
            return;
          }
          setMissing(false);
        } else {
          setRemoteBusiness(mapRemoteBusiness(data.business as Record<string, unknown>));
          setRemoteCard(mapRemoteCard(data.card as Record<string, unknown>));
        }
      } catch {
        if (!cancelled && !localMatch) setMissing(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [slug, localMatch, isOwnerAuthenticated, locale, router]);

  if (loading) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
      </main>
    );
  }

  if (missing || (!remoteBusiness && !localMatch)) {
    notFound();
  }

  const businessToShow = remoteBusiness ?? localMatch!;
  const isOwnerPreview = !remoteCard && Boolean(localMatch);

  return (
    <main>
      <CustomerCardView
        businessSlug={businessToShow.slug}
        externalBusiness={businessToShow}
        externalCard={remoteCard ?? undefined}
        ownerPreview={isOwnerPreview}
        bannerMessage={claimBanner}
      />
    </main>
  );
}
