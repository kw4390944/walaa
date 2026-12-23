"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/report-error";

/** Reports errors nothing else caught, on every page. Shows nothing. */
export function ErrorWatcher() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // Images and scripts that fail to load also land here, without an error
      if (e.error || e.message) reportError(e.error ?? e.message);
    };
    const onRejection = (e: PromiseRejectionEvent) => reportError(e.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
