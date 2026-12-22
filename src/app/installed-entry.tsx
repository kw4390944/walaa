"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CreditCard } from "lucide-react";
import { cardPath, getLastCard } from "@/lib/card-storage";
import { StudioBar } from "@/components/studio-bar";
import { useAppState } from "@/lib/design-context";

/**
 * What the bare address shows inside a home-screen app: some icons open here
 * instead of on their card. Goes to the saved card, or explains how to open it.
 */
export function InstalledEntry() {
  const router = useRouter();
  const { locale } = useAppState();
  const ar = locale === "ar";
  const [lost, setLost] = useState(false);

  useEffect(() => {
    const last = getLastCard();
    if (last) router.replace(cardPath(last.slug, last.token));
    else setLost(true);
  }, [router]);

  if (lost) {
    return (
      <>
        <StudioBar />
        <main data-testid="no-card-here" className="mx-auto flex max-w-md flex-col items-center px-6 py-14 text-center">
          <span
            style={{ backgroundColor: "var(--tile-sky)" }}
            className="flex h-16 w-16 items-center justify-center rounded-2xl text-[var(--ink)]"
          >
            <CreditCard className="h-8 w-8" />
          </span>
          <h1 className="mt-5 text-2xl font-bold text-[var(--ink)]">
            {ar ? "افتح بطاقتك من الرابط" : "Open your card from its link"}
          </h1>
          <p style={{ color: "var(--ink-secondary)" }} className="mt-3 text-base font-medium leading-relaxed">
            {ar
              ? "الأيقونة دي مش مربوطة ببطاقة. افتح رابط بطاقتك (اللي المحل بعتهولك على واتساب، أو امسح كود المحل) في المتصفح، وبعدين ضيفها للشاشة الرئيسية من صفحة البطاقة نفسها. وامسح الأيقونة دي."
              : "This icon isn't linked to a card. Open your card link (the one the shop sent you on WhatsApp, or scan the shop's code) in your browser, then add it to your home screen from the card page itself. You can delete this icon."}
          </p>
          <Link
            href="/login"
            style={{ color: "var(--ink-muted)" }}
            className="mt-8 text-sm font-semibold underline underline-offset-4"
          >
            {ar ? "صاحب محل؟ سجّل دخول" : "Shop owner? Sign in"}
          </Link>
        </main>
      </>
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
    </main>
  );
}
