"use client";

import React, { use, useEffect, useState } from "react";
import { notFound, useRouter } from "next/navigation";
import { useAppState } from "@/lib/design-context";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase-live";
import { parsePublicExtras } from "@/lib/catalog";
import { applyCardManifest, cardPath, getSavedCardToken, saveCardToken } from "@/lib/card-storage";
import { forgetFriendCode, friendCode, getReferrer, holdCode } from "@/lib/api/join";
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
  /** A friend sent them: the code goes with the sign-up, the name greets them */
  const [friend, setFriend] = useState<{ code: string; name: string | null } | null>(null);
  const [loading, setLoading] = useState<boolean>(() => !localMatch && isSupabaseConfigured());
  const [missing, setMissing] = useState(false);

  const router = useRouter();
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    const claim = new URLSearchParams(window.location.search).get("claim");
    // Already a member on this phone: go to the card (and claim the stamp there)
    const saved = isSupabaseConfigured() ? getSavedCardToken(slug) : null;
    if (saved) {
      forgetFriendCode(slug);
      setRedirecting(true);
      router.replace(
        claim ? `${cardPath(slug, saved)}&claim=${encodeURIComponent(claim)}` : cardPath(slug, saved),
      );
      return;
    }
    if (claim) {
      setClaimToken(claim);
      void holdCode(slug, claim);
    }
    const code = isSupabaseConfigured() ? friendCode(slug, new URLSearchParams(window.location.search).get("ref")) : null;
    if (code) {
      setFriend({ code, name: null });
      void getReferrer(slug, code).then((res) => {
        if (res.ok && res.data) setFriend({ code, name: res.data });
      });
    }
  }, [slug, router]);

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
          const mapped = {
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
            ...parsePublicExtras(bizRaw),
          } satisfies Business;
          // The shop changed its address since this phone got its card
          const saved = [mapped.slug, ...mapped.oldSlugs].map(getSavedCardToken).find(Boolean);
          if (saved) {
            const claim = new URLSearchParams(window.location.search).get("claim");
            saveCardToken(mapped.slug, saved);
            setRedirecting(true);
            router.replace(cardPath(mapped.slug, saved) + (claim ? `&claim=${encodeURIComponent(claim)}` : ""));
            return;
          }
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
  }, [slug, localMatch, router]);

  const business = localMatch ?? remoteBusiness;

  // Installing from the sign-up page should reopen this shop, not the owner login
  useEffect(() => {
    if (business) applyCardManifest(slug, null, business.nameAr || business.name);
  }, [slug, business]);

  if (loading || redirecting) {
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
      <EnrollmentView business={business} claimToken={claimToken} friend={friend} />
    </main>
  );
}
