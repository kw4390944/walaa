"use client";

import React, { useEffect, useState } from "react";
import { reportError } from "@/lib/report-error";

/** The last net: the whole app failed, so nothing here may depend on it (no styles, no state). */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [ar, setAr] = useState(true);
  useEffect(() => {
    try {
      setAr(window.localStorage.getItem("walaa_locale") !== "en");
    } catch {
      // Private browsing: stay in Arabic
    }
    reportError(error, { detail: "whole app" });
  }, [error]);

  return (
    <html lang={ar ? "ar" : "en"} dir={ar ? "rtl" : "ltr"}>
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#2a1140",
          color: "#fff",
          fontFamily: "system-ui, sans-serif",
          textAlign: "center",
          padding: 24,
          boxSizing: "border-box",
        }}
      >
        <main role="alert" style={{ maxWidth: 360, width: "100%" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/tany-icon-192.png" alt="" width={72} height={72} style={{ borderRadius: 18 }} />
          <h1 style={{ fontSize: 24, margin: "20px 0 8px" }}>{ar ? "حصلت مشكلة عندنا" : "Something went wrong"}</h1>
          <p style={{ fontSize: 16, margin: 0, opacity: 0.85 }}>
            {ar ? "وصلنا خبر بيها. جرّب تاني." : "We've been told about it. Try again."}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: 24,
              width: "100%",
              height: 52,
              border: 0,
              borderRadius: 999,
              background: "#ffc629",
              color: "#2a1140",
              fontSize: 17,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            {ar ? "جرّب تاني" : "Try again"}
          </button>
        </main>
      </body>
    </html>
  );
}
