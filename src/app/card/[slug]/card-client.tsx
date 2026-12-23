"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { notFound, useRouter } from "next/navigation";
import { useAppState } from "@/lib/design-context";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase-live";
import { mapRemoteBusiness, mapRemoteCard } from "@/lib/card-map";
import { stampWord } from "@/lib/counter-text";
import {
  CARD_TOKEN_RE,
  applyCardManifest,
  cacheCard,
  cardPath,
  forgetCard,
  getCachedCard,
  getSavedCardToken,
  saveCardToken,
} from "@/lib/card-storage";
import { CustomerCardView } from "@/components/customer-card-view";
import type { Business, LoyaltyCardRecord } from "@/lib/types";
import { getCardVersion } from "@/lib/api/card";
import { flushPushQueue } from "@/lib/push-client";

/** How often an open card looks for a new stamp: at the counter, and left open for long */
const FAST_MS = 4_000;
const SLOW_MS = 15_000;
const BUSY_MS = 5 * 60_000;

type Banner = { tone: "success" | "warning"; text: string } | null;

function claimBanner(
  code: string | undefined,
  ok: boolean,
  unlocked: boolean,
  ar: boolean,
  delta = 1,
  gift: string | null = null,
): Banner {
  if (ok) {
    // A gift needs no words here: the card itself turns over
    if (unlocked || gift) return null;
    return {
      tone: "success",
      text: ar
        ? delta === 1
          ? "ختمك وصل"
          : `${stampWord(delta, "ar")} وصلوا`
        : `${stampWord(delta, "en")} added`,
    };
  }
  switch (code) {
    case "ALREADY_USED":
    case "EXPIRED":
      return {
        tone: "warning",
        text: ar
          ? "الكود ده اتستخدم خلاص. صوّر الكود الجديد اللي على شاشة الكاشير."
          : "This code was already used. Scan the new one on the cashier's screen.",
      };
    case "COOLDOWN_ACTIVE":
      return {
        tone: "warning",
        text: ar
          ? "لسه واخد ختم من شوية. الختم الجاي في زيارتك الجاية."
          : "You were stamped just now. The next one comes on your next visit.",
      };
    case "INVALID_TOKEN":
      return {
        tone: "warning",
        text: ar
          ? "الكود ده تبع محل تاني. صوّر كود المحل اللي إنت فيه."
          : "This code belongs to another shop. Scan the code of the shop you're in.",
      };
    default:
      return {
        tone: "warning",
        text: ar
          ? "الختم ماوصلش. اتأكد من النت وصوّر الكود تاني."
          : "The stamp didn't arrive. Check your connection and scan again.",
      };
  }
}

export default function CustomerCardPage({ slug }: { slug: string }) {
  const router = useRouter();
  const { businesses, isOwnerAuthenticated, authReady, locale } = useAppState();
  const localMatch = businesses.find((b) => b.slug === slug);

  // An owner looking at their card: their shop arrives a moment after the page
  const previewReady =
    authReady || typeof window === "undefined" || new URLSearchParams(window.location.search).get("preview") !== "1";

  const [remoteBusiness, setRemoteBusiness] = useState<Business | null>(null);
  const [remoteCard, setRemoteCard] = useState<LoyaltyCardRecord | null>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [loading, setLoading] = useState<boolean>(() => isSupabaseConfigured());
  const [offlineSince, setOfflineSince] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  /** What the server called the card we are showing; undefined while it is only a saved copy */
  const versionRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      return;
    }
    const ar = locale === "ar";
    const search = new URLSearchParams(window.location.search);
    const claimToken = search.get("claim");
    const isPreviewParam = search.get("preview") === "1";
    const urlToken = search.get("t");

    const tokenBefore = getSavedCardToken(slug);
    // A card link (?t=…) restores the card on this device / home-screen app
    if (urlToken && CARD_TOKEN_RE.test(urlToken)) {
      saveCardToken(slug, urlToken.toLowerCase());
    }
    const savedToken = getSavedCardToken(slug);

    // Owner previewing their own shop's card cleanly (never crashes on 0 clients)
    if (!savedToken && !claimToken && (isPreviewParam || isOwnerAuthenticated) && localMatch) {
      setLoading(false);
      return;
    }

    if (!savedToken && !previewReady) return;

    if (!savedToken) {
      router.replace(claimToken ? `/join/${slug}?claim=${encodeURIComponent(claimToken)}` : `/join/${slug}`);
      return;
    }

    // Keep the token in the address so "Add to Home Screen" always opens this card.
    // When the address had no token, load it once with the token so the page's
    // manifest (read by iPhone when adding to the home screen) carries the card.
    if (!urlToken && !claimToken) {
      window.location.replace(cardPath(slug, savedToken));
      return;
    }
    window.history.replaceState(null, "", cardPath(slug, savedToken));

    // Show the last saved copy instantly (and when offline)
    const cached = getCachedCard(slug);
    if (cached) {
      setRemoteBusiness(mapRemoteBusiness(cached.business));
      setRemoteCard(mapRemoteCard(cached.card));
      setLoading(false);
    }
    applyCardManifest(slug, savedToken, cached ? String(cached.business.nameAr ?? cached.business.name ?? "") : null);

    const sb = getBrowserSupabase();
    if (!sb) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        if (claimToken) {
          const { data: claimRes, error: claimErr } = await sb.rpc("public_claim_stamp_token", {
            p_token: claimToken,
            p_card_qr_token: savedToken,
          });
          if (!claimErr && claimRes?.ok) flushPushQueue();
          if (!cancelled) {
            setBanner(
              claimErr || !claimRes
                ? claimBanner(undefined, false, false, ar)
                : claimBanner(
                    claimRes.code,
                    Boolean(claimRes.ok),
                    Boolean(claimRes.rewardUnlocked),
                    ar,
                    Number(claimRes.delta ?? 1),
                    claimRes.gift ? String(claimRes.gift) : null,
                  ),
            );
          }
        }

        const { data, error } = await sb.rpc("public_get_card_by_token", { p_qr_token: savedToken });
        if (cancelled) return;

        if (!error && data && data.ok === false && (data.error === "NOT_FOUND" || data.error === "INVALID_TOKEN")) {
          // An old link or icon, on a phone that already has the newer card
          if (tokenBefore && tokenBefore !== savedToken) {
            saveCardToken(slug, tokenBefore);
            window.location.replace(cardPath(slug, tokenBefore) + (claimToken ? `&claim=${encodeURIComponent(claimToken)}` : ""));
            return;
          }
          // The shop deleted this card, or it moved to a newer phone: only now is it safe to forget it
          forgetCard(slug);
          router.replace(claimToken ? `/join/${slug}?claim=${encodeURIComponent(claimToken)}` : `/join/${slug}`);
          return;
        }

        if (error || !data || !data.ok || !data.card || !data.business) {
          // Network or server trouble: keep the saved card, never delete it
          if (cached) setOfflineSince(cached.savedAt);
          else setLoadFailed(true);
          return;
        }

        const biz = data.business as Record<string, unknown>;
        const card = data.card as Record<string, unknown>;
        cacheCard(slug, biz, card);
        versionRef.current = typeof data.version === "string" ? data.version : undefined;
        // The shop has a new address: its next code will look for the card there
        if (typeof biz.slug === "string" && biz.slug !== slug) saveCardToken(biz.slug, savedToken);
        setRemoteBusiness(mapRemoteBusiness(biz));
        setRemoteCard(mapRemoteCard(card));
        setOfflineSince(null);
        setLoadFailed(false);
        applyCardManifest(slug, savedToken, String(biz.nameAr ?? biz.name ?? ""));
      } catch {
        if (cancelled) return;
        if (cached) setOfflineSince(cached.savedAt);
        else if (!localMatch) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // locale only affects banner wording; re-running would re-claim
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, localMatch, isOwnerAuthenticated, previewReady, router, reloadKey]);

  const refresh = useCallback(async () => {
    const token = getSavedCardToken(slug);
    const sb = getBrowserSupabase();
    if (!token || !sb) return;
    const { data, error } = await sb.rpc("public_get_card_by_token", { p_qr_token: token });
    if (error || !data?.ok || !data.card || !data.business) return;
    cacheCard(slug, data.business, data.card);
    versionRef.current = typeof data.version === "string" ? data.version : undefined;
    setRemoteBusiness(mapRemoteBusiness(data.business));
    setRemoteCard(mapRemoteCard(data.card));
    setOfflineSince(null);
  }, [slug]);

  // While the card is open it asks every few seconds whether anything changed, and only
  // then downloads itself again. It stops when the screen goes off, and slows down when
  // nobody has been stamped for a while.
  const hasCard = Boolean(remoteCard);
  useEffect(() => {
    if (!isSupabaseConfigured() || !hasCard) return;
    let stopped = false;
    let timer: number | undefined;
    let openedAt = Date.now();

    const next = () => {
      if (stopped || document.visibilityState !== "visible") return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void look(), Date.now() - openedAt < BUSY_MS ? FAST_MS : SLOW_MS);
    };
    const look = async () => {
      const token = getSavedCardToken(slug);
      if (stopped || !token) return;
      const res = await getCardVersion(token);
      if (stopped) return;
      if (res.ok && !res.data) {
        // Deleted, or moved to a newer phone: opening it again sorts that out
        setReloadKey((k) => k + 1);
        return;
      }
      if (res.ok && res.data !== versionRef.current) {
        openedAt = Date.now();
        await refresh().catch(() => {});
      }
      next();
    };
    const onVisible = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      openedAt = Date.now();
      // Back from the pocket: the shop's own details may have changed too
      void refresh().catch(() => {}).then(next);
    };
    next();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [slug, hasCard, refresh, reloadKey]);

  const isRtl = locale === "ar";

  if (loading) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
      </main>
    );
  }

  if (loadFailed && !remoteBusiness) {
    return (
      <main className="mx-auto flex min-h-[calc(100dvh-96px)] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-lg font-bold text-[var(--ink)]">
          {isRtl ? "ماقدرناش نفتح كارتك دلوقتي" : "We couldn't open your card right now"}
        </p>
        <p style={{ color: "var(--ink-secondary)" }} className="text-sm font-medium">
          {isRtl ? "كارتك محفوظ على الموبايل. اتأكد من النت وجرب تاني." : "Your card is saved on this phone. Check your connection and try again."}
        </p>
        <button
          type="button"
          onClick={() => {
            setLoadFailed(false);
            setLoading(true);
            setReloadKey((k) => k + 1);
          }}
          className="btn-primary h-12 px-6 text-sm"
        >
          {isRtl ? "حاول تاني" : "Try again"}
        </button>
      </main>
    );
  }

  if (!remoteBusiness && !localMatch) {
    notFound();
  }

  const businessToShow = remoteBusiness ?? localMatch!;

  return (
    <main className="overflow-x-clip">
      {offlineSince && (
        <p
          role="status"
          style={{ backgroundColor: "var(--bg-subtle)", color: "var(--ink-secondary)" }}
          className="mx-auto mt-3 w-[calc(100%-2rem)] max-w-[408px] rounded-2xl px-4 py-2.5 text-center text-sm font-semibold"
        >
          {isRtl
            ? `مفيش نت. ده كارتك زي ما كان يوم ${new Date(offlineSince).toLocaleDateString("ar-EG", { day: "numeric", month: "long" })}`
            : `You're offline. This is your card as of ${new Date(offlineSince).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`}
        </p>
      )}
      <CustomerCardView
        slug={slug}
        business={businessToShow}
        card={remoteCard}
        bannerMessage={banner?.text ?? null}
        bannerTone={banner?.tone ?? "success"}
        onChanged={refresh}
      />
    </main>
  );
}
