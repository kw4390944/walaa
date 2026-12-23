"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff } from "lucide-react";
import type { Locale } from "@/lib/types";

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: (new (opts: { formats: string[] }) => BarcodeDetectorLike) & {
      getSupportedFormats?: () => Promise<string[]>;
    };
  }
}

type CameraState = "checking" | "ask" | "starting" | "on" | "denied" | "missing" | "busy";

/** Remembers that this phone already said yes, so the camera opens by itself next time */
const ALLOWED_KEY = "tany-camera-ok";
const remembered = {
  get: () => {
    try {
      return window.localStorage.getItem(ALLOWED_KEY) === "1";
    } catch {
      return false;
    }
  },
  set: (ok: boolean) => {
    try {
      if (ok) window.localStorage.setItem(ALLOWED_KEY, "1");
      else window.localStorage.removeItem(ALLOWED_KEY);
    } catch {
      // private window: it simply asks again
    }
  },
};

/** The phone's own QR reader where it works (Android), jsQR elsewhere (iPhone). */
async function makeReader(): Promise<(video: HTMLVideoElement) => Promise<string | null>> {
  let native: BarcodeDetectorLike | null = null;
  try {
    const formats = await window.BarcodeDetector?.getSupportedFormats?.();
    if (window.BarcodeDetector && formats?.includes("qr_code")) native = new window.BarcodeDetector({ formats: ["qr_code"] });
  } catch {
    native = null;
  }
  let jsQR: typeof import("jsqr").default | null = null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  return async (video) => {
    if (native) {
      try {
        return (await native.detect(video))[0]?.rawValue ?? null;
      } catch {
        native = null; // some phones have the reader but not the service behind it
      }
    }
    jsQR ??= (await import("jsqr")).default;
    if (!ctx) return null;
    // The middle of the picture, small enough for older phones
    const side = Math.min(video.videoWidth, video.videoHeight);
    const size = Math.min(480, side);
    canvas.width = size;
    canvas.height = size;
    ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
    const img = ctx.getImageData(0, 0, size, size);
    return jsQR(img.data, size, size, { inversionAttempts: "dontInvert" })?.data ?? null;
  };
}

/**
 * The camera, always looking for a QR code. `onSee` is called for every frame that has one;
 * the parent decides what counts. `active` false switches the camera off.
 */
export function QrCamera({
  active,
  onSee,
  onUseNumber,
  locale,
  children,
}: {
  active: boolean;
  onSee: (text: string) => void;
  onUseNumber: () => void;
  locale: Locale;
  /** Shown over the picture */
  children?: React.ReactNode;
}) {
  const ar = locale === "ar";
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>("checking");
  const [wanted, setWanted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [visible, setVisible] = useState(true);
  const onSeeRef = useRef(onSee);
  onSeeRef.current = onSee;

  // Open by itself when allowed before, otherwise explain first and ask on a tap
  useEffect(() => {
    let stop = false;
    let status: PermissionStatus | null = null;
    const decide = (s: PermissionState | null) => {
      if (stop) return;
      if (s === "denied") {
        setWanted(false);
        setState("denied");
      } else if (s === "granted" || remembered.get()) setWanted(true);
      else setState("ask");
    };
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState("missing");
        return;
      }
      try {
        status = await navigator.permissions.query({ name: "camera" as PermissionName });
        // They fixed it in the settings: open straight away
        status.onchange = () => {
          if (status && status.state !== "prompt") {
            decide(status.state);
            setAttempt((n) => n + 1);
          }
        };
        decide(status.state);
      } catch {
        decide(null);
      }
    })();
    return () => {
      stop = true;
      if (status) status.onchange = null;
    };
  }, []);

  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === "visible");
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const running = active && visible && wanted;
  useEffect(() => {
    if (!running) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;
    setState("starting");

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (err) {
        if (stopped) return;
        const name = (err as { name?: string } | null)?.name ?? "";
        if (name === "NotAllowedError" || name === "SecurityError") remembered.set(false);
        setState(
          name === "NotAllowedError" || name === "SecurityError"
            ? "denied"
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? "missing"
              : "busy",
        );
        return;
      }
      const video = videoRef.current;
      if (stopped || !video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      remembered.set(true);
      // Another app took the camera, or it was unplugged
      stream.getVideoTracks()[0]?.addEventListener("ended", () => !stopped && setState("busy"));
      video.srcObject = stream;
      await video.play().catch(() => {});
      const read = await makeReader();
      if (stopped) return;
      setState("on");
      const tick = async () => {
        if (stopped) return;
        if (video.readyState >= 2 && video.videoWidth > 0) {
          const text = await read(video).catch(() => null);
          if (text && !stopped) onSeeRef.current(text);
        }
        if (!stopped) timer = window.setTimeout(() => void tick(), 150);
      };
      void tick();
    })();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      setState((s) => (s === "on" ? "starting" : s));
    };
  }, [running, attempt]);

  const open = useCallback(() => {
    setWanted(true);
    setAttempt((n) => n + 1);
  }, []);

  const problem = state === "denied" || state === "missing" || state === "busy";
  return (
    <div
      data-testid="counter-camera"
      data-camera={state}
      style={{ height: "clamp(250px, 50svh, 540px)", backgroundColor: "var(--dark-card-bg)", color: "#fff" }}
      className="relative w-full overflow-hidden rounded-[28px]"
    >
      <video ref={videoRef} muted playsInline aria-hidden className={`h-full w-full object-cover ${state === "on" ? "" : "invisible"}`} />

      {state === "on" && (
        <>
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              style={{ boxShadow: "0 0 0 100vmax rgba(20,6,32,.42)", height: "66%" }}
              className="aspect-square max-w-[78%] rounded-[32px] border-4 border-[var(--brand-yellow)]"
            />
          </div>
          <p className="pointer-events-none absolute inset-x-0 bottom-3.5 text-center text-[15px] font-bold text-white">
            {ar ? "وجّه الكاميرا على كارت الزبون" : "Point at the customer's card"}
          </p>
        </>
      )}

      {state !== "on" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
          {state === "checking" || state === "starting" ? (
            <>
              <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-white/35 border-t-white" />
              <p className="text-[15px] font-bold">{ar ? "بنفتح الكاميرا…" : "Opening the camera…"}</p>
            </>
          ) : state === "ask" ? (
            <>
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white/10">
                <Camera className="h-9 w-9 text-[var(--brand-yellow)]" />
              </span>
              <p className="text-lg font-extrabold leading-relaxed">
                {ar ? "امسح كارت الزبون يتختم على طول" : "Scan a card and it's stamped"}
              </p>
              <button
                type="button"
                onClick={open}
                data-testid="camera-allow"
                className="h-13 min-h-[52px] cursor-pointer rounded-full bg-[var(--brand-yellow)] px-8 text-base font-extrabold text-[#2a1140] active:scale-[.98]"
              >
                {ar ? "شغّل الكاميرا" : "Turn on the camera"}
              </button>
              <p className="text-sm font-semibold text-white/70">{ar ? "وهتظهرلك رسالة، دوس «سماح»" : "Then tap “Allow”"}</p>
            </>
          ) : problem ? (
            <>
              <CameraOff className="h-10 w-10 text-white/70" />
              <div>
                <p className="text-lg font-extrabold">
                  {state === "denied"
                    ? ar
                      ? "الكاميرا مقفولة على الموقع"
                      : "The camera is blocked"
                    : state === "missing"
                      ? ar
                        ? "مفيش كاميرا هنا"
                        : "No camera here"
                      : ar
                        ? "الكاميرا مش بتفتح"
                        : "The camera won't open"}
                </p>
                <p className="mx-auto mt-1.5 max-w-[280px] text-sm font-semibold leading-relaxed text-white/75">
                  {state === "denied"
                    ? ar
                      ? "اسمح بالكاميرا من إعدادات المتصفح. ولحد ما تتفتح، اختم بالرقم."
                      : "Allow it in the browser settings. Until then, stamp by number."
                    : state === "missing"
                      ? ar
                        ? "اختم بالرقم، أو بكود المحل."
                        : "Stamp by number, or with the shop code."
                      : ar
                        ? "يمكن برنامج تاني فاتحها. اقفله وجرّب."
                        : "Another app may be using it. Close it and retry."}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={onUseNumber}
                  className="h-11 cursor-pointer rounded-full bg-[var(--brand-yellow)] px-6 text-[15px] font-extrabold text-[#2a1140]"
                >
                  {ar ? "اختم بالرقم" : "Stamp by number"}
                </button>
                {state !== "missing" && (
                  <button type="button" onClick={open} className="h-11 cursor-pointer rounded-full bg-white/15 px-5 text-[15px] font-bold">
                    {ar ? "جرّب تاني" : "Try again"}
                  </button>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}
      {children}
    </div>
  );
}
