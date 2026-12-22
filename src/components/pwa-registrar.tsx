"use client";

import { useEffect } from "react";

/**
 * Registers /sw.js cleanly on mount so Android Chrome & iOS Safari
 * recognize the app as an installable Home-Screen PWA and Web Push target.
 */
export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Ignore registration errors in unsupported contexts
    });
  }, []);

  return null;
}
