"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Camera, Keyboard, X } from "lucide-react";
import { useAppState } from "@/lib/design-context";

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
  }
}

/** Pull a 6-character stamp code out of a scanned QR or typed text. */
export function extractStampCode(raw: string): string | null {
  const text = raw.trim().toUpperCase().replace(/^WALAA:CARD:/, "");
  const clean = text.replace(/[^0-9A-Z]/g, "");
  return clean.length === 6 ? clean : null;
}

/**
 * Staff scan the customer's card QR (or type its 6-character code).
 * Uses the browser's built-in QR reader where there is one (Android Chrome),
 * and the jsQR library elsewhere (iPhone Safari), loaded only when the camera opens.
 */
export function CustomerScanner({
  onCode,
  onClose,
  busy = false,
  error = null,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
  busy?: boolean;
  error?: string | null;
}) {
  const { locale } = useAppState();
  const isRtl = locale === "ar";
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cameraState, setCameraState] = useState<"starting" | "on" | "blocked">("starting");
  const [typed, setTyped] = useState("");
  const [typedError, setTypedError] = useState(false);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let raf = 0;
    let lastHit = "";

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState("blocked");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      } catch {
        setCameraState("blocked");
        return;
      }
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      video.setAttribute("playsinline", "true");
      await video.play().catch(() => {});
      setCameraState("on");

      const native = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ["qr_code"] }) : null;
      const jsQR = native ? null : (await import("jsqr")).default;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });

      const tick = async () => {
        if (stopped) return;
        if (video.readyState >= 2 && !busyRef.current) {
          let value: string | null = null;
          try {
            if (native) {
              const found = await native.detect(video);
              value = found[0]?.rawValue ?? null;
            } else if (jsQR && ctx) {
              // Scan a downscaled frame: fast enough on older phones
              const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
              canvas.width = Math.round(video.videoWidth * scale);
              canvas.height = Math.round(video.videoHeight * scale);
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              value = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
            }
          } catch {
            value = null;
          }
          const code = value ? extractStampCode(value) : null;
          if (code && code !== lastHit) {
            lastHit = code;
            navigator.vibrate?.(60);
            onCodeRef.current(code);
          }
        }
        raf = window.setTimeout(() => void tick(), 180) as unknown as number;
      };
      void tick();
    };
    void start();

    return () => {
      stopped = true;
      window.clearTimeout(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const submitTyped = (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractStampCode(typed);
    if (!code) {
      setTypedError(true);
      return;
    }
    setTypedError(false);
    onCode(code);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      style={{ paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)" }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isRtl ? "امسح كود العميل" : "Scan customer code"}
        onClick={(e) => e.stopPropagation()}
        style={{ backgroundColor: "var(--bg-sheet)" }}
        className="w-full max-w-md rounded-t-3xl p-5 sm:rounded-3xl"
        data-testid="customer-scanner"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--ink)]">
            <Camera className="h-5 w-5" />
            <span>{isRtl ? "امسح كود العميل" : "Scan the customer's code"}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={isRtl ? "إغلاق" : "Close"}
            className="btn-secondary h-10 w-10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-black">
          <video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
          {cameraState === "on" && (
            <div className="pointer-events-none absolute inset-[18%] rounded-3xl border-4 border-white/80" />
          )}
          {cameraState !== "on" && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm font-bold text-white/85">
              {cameraState === "starting"
                ? isRtl
                  ? "بنفتح الكاميرا…"
                  : "Opening the camera…"
                : isRtl
                  ? "الكاميرا مش متاحة. اسمح بالكاميرا من إعدادات المتصفح، أو اكتب الكود تحت."
                  : "Camera not available. Allow it in your browser settings, or type the code below."}
            </div>
          )}
          {busy && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-white border-t-transparent" />
            </div>
          )}
        </div>

        <form onSubmit={submitTyped} className="mt-4 flex gap-2">
          <div className="relative flex-1">
            <Keyboard className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              dir="ltr"
              autoCapitalize="characters"
              autoComplete="off"
              placeholder={isRtl ? "أو اكتب الكود: K7Q-4XZ" : "Or type the code: K7Q-4XZ"}
              aria-label={isRtl ? "كود العميل" : "Customer code"}
              data-testid="scanner-code-input"
              className="field-input h-12 w-full pe-3 ps-10 font-mono text-base uppercase tracking-wider"
            />
          </div>
          <button type="submit" disabled={busy} className="btn-primary h-12 px-5 text-sm disabled:opacity-50">
            {isRtl ? "بحث" : "Find"}
          </button>
        </form>

        {(typedError || error) && (
          <p role="alert" style={{ color: "var(--danger)" }} className="mt-2.5 text-sm font-bold">
            {typedError ? (isRtl ? "الكود ٦ حروف/أرقام" : "The code has 6 letters/digits") : error}
          </p>
        )}
      </div>
    </motion.div>
  );
}
