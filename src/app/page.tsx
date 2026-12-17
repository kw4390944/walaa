"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { cardPath, getLastCard } from "@/lib/card-storage";

/**
 * Smart entry point (also the default home-screen start URL):
 * customers go straight to their last card, everyone else to owner sign-in.
 */
export default function HomePage() {
  const router = useRouter();
  useEffect(() => {
    const last = getLastCard();
    router.replace(last ? cardPath(last.slug, last.token) : "/login");
  }, [router]);

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--ink)] border-t-transparent" />
    </main>
  );
}
