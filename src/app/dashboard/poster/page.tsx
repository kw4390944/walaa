"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, Printer } from "lucide-react";
import { getShopInfo, markSetup } from "@/lib/api/shop";
import { logoFrom } from "@/lib/catalog";
import { useAppState } from "@/lib/design-context";
import { onePagePdf } from "@/lib/pdf";
import { drawPoster, PAPER, type PaperSize, type PosterLook } from "@/lib/poster";
import { reportError } from "@/lib/report-error";
import { useInstallPrompt } from "@/lib/use-install";

const LOOKS: PosterLook[] = ["yellow", "purple"];
const SIZES: PaperSize[] = ["A4", "A5"];

/** The shop's code on one sheet, ready to print or to send to a print shop. */
export default function PosterPage() {
  const { activeBusiness, locale, isLiveSupabase } = useAppState();
  const ar = locale === "ar";
  const { isStandalone, isIos } = useInstallPrompt();
  const [size, setSize] = useState<PaperSize>("A4");
  const [look, setLook] = useState<PosterLook>("yellow");
  const [logoUrl, setLogoUrl] = useState<string | null | undefined>(isLiveSupabase ? undefined : null);
  const [poster, setPoster] = useState<{ url: string; jpeg: Blob; size: PaperSize } | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [joinUrl, setJoinUrl] = useState("");
  const urlRef = useRef<string | null>(null);

  useEffect(() => setJoinUrl(`${window.location.origin}/join/${activeBusiness.slug}`), [activeBusiness.slug]);

  useEffect(() => {
    // Without an answer the poster is still good, only without the logo
    void getShopInfo().then((res) => setLogoUrl(res.ok ? logoFrom(res.data.logoUrl) : null));
  }, []);

  const businessRef = useRef(activeBusiness);
  businessRef.current = activeBusiness;
  const words = [activeBusiness.name, activeBusiness.nameAr, activeBusiness.rewardTitle, activeBusiness.rewardTitleAr, activeBusiness.stampsRequired, activeBusiness.stampMode, activeBusiness.gifts?.map((g) => `${g.cost}${g.title}`).join()].join("|");

  useEffect(() => {
    if (!joinUrl || logoUrl === undefined) return;
    let gone = false;
    setFailed(false);
    const canvas = document.createElement("canvas");
    void (async () => {
      try {
        await drawPoster(canvas, { business: { ...businessRef.current, logoUrl }, joinUrl, locale, look, size });
        const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.93));
        if (gone) return;
        if (!jpeg) throw new Error("POSTER_EMPTY");
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = URL.createObjectURL(jpeg);
        setPoster({ url: urlRef.current, jpeg, size });
      } catch (e) {
        if (gone) return;
        setFailed(true);
        reportError(e, { area: "poster" });
      } finally {
        // Phones keep little memory for big pictures
        canvas.width = canvas.height = 0;
      }
    })();
    return () => {
      gone = true;
    };
  }, [joinUrl, logoUrl, locale, look, size, words]);

  useEffect(() => () => void (urlRef.current && URL.revokeObjectURL(urlRef.current)), []);

  const ready = poster?.size === size ? poster : null;

  const download = async () => {
    if (!ready) return;
    void markSetup("poster");
    const paper = PAPER[size];
    const pdf = onePagePdf(new Uint8Array(await ready.jpeg.arrayBuffer()), paper.px, paper);
    const name = `tany-${activeBusiness.slug}-${size}.pdf`;
    const file = new File([pdf], name, { type: "application/pdf" });
    // An iPhone's home-screen app has no downloads: the share sheet saves or sends the file
    if (isIos && isStandalone && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] }).catch(() => undefined);
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  const choice = (on: boolean): React.CSSProperties => (on ? { backgroundColor: "var(--ink)", color: "var(--bg-sheet)" } : { backgroundColor: "var(--bg-subtle)", color: "var(--ink)" });

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold text-[var(--ink)]">{ar ? "البوستر" : "Poster"}</h1>

      <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start">
        <div
          style={{ aspectRatio: `${PAPER[size].w} / ${PAPER[size].h}`, boxShadow: "var(--shadow-sheet)" }}
          className={`mx-auto w-full max-w-[270px] overflow-hidden rounded-xl bg-[var(--bg-subtle)] md:max-w-[400px] ${ready || failed ? "" : "animate-pulse"}`}
        >
          {ready && (
            // Made in this browser, so there is nothing for next/image to do
            // eslint-disable-next-line @next/next/no-img-element
            <img src={ready.url} alt={ar ? "شكل البوستر" : "Your poster"} data-testid="poster-preview" data-look={look} className="h-full w-full object-contain" />
          )}
          {failed && (
            <p role="alert" className="flex h-full items-center justify-center p-6 text-center text-base font-bold text-[var(--ink)]">
              {ar ? "البوستر ماطلعش. اقفل الصفحة وافتحها تاني." : "The poster didn't load. Close the page and open it again."}
            </p>
          )}
        </div>

        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-1">
            <div role="radiogroup" aria-label={ar ? "المقاس" : "Size"} className="flex gap-2">
              {SIZES.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={size === s} data-testid={`size-${s}`} onClick={() => setSize(s)} style={choice(size === s)} className="tnum h-12 flex-1 cursor-pointer rounded-2xl text-base font-bold">
                  {s}
                </button>
              ))}
            </div>
            <div role="radiogroup" aria-label={ar ? "اللون" : "Colour"} className="flex items-center justify-end gap-3 md:justify-start">
              {LOOKS.map((l) => (
                <button
                  key={l}
                  type="button"
                  role="radio"
                  aria-checked={look === l}
                  aria-label={l === "yellow" ? (ar ? "أصفر" : "Yellow") : ar ? "بنفسجي" : "Purple"}
                  data-testid={`look-${l}`}
                  onClick={() => setLook(l)}
                  style={{ backgroundColor: l === "yellow" ? "#ffc629" : "#2a1140", boxShadow: look === l ? "0 0 0 3px var(--bg-sheet), 0 0 0 6px var(--ink)" : "0 0 0 1.5px var(--border-strong)" }}
                  className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full"
                >
                  {look === l && <Check className="h-5 w-5" style={{ color: l === "yellow" ? "#2a1140" : "#ffc629" }} />}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <button type="button" data-testid="poster-pdf" disabled={!ready} onClick={() => void download()} className="btn-primary h-14 w-full text-lg disabled:opacity-50">
              <Download className="h-5 w-5" />
              <span>{ar ? "نزّل PDF" : "Download PDF"}</span>
            </button>
            <button
              type="button"
              data-testid="poster-print"
              disabled={!ready}
              onClick={() => {
                void markSetup("poster");
                window.print();
              }}
              className="btn-secondary h-14 w-full text-lg disabled:opacity-50"
            >
              <Printer className="h-5 w-5" />
              <span>{ar ? "اطبع" : "Print"}</span>
            </button>
            <button
              type="button"
              data-testid="copy-join"
              onClick={() => {
                void markSetup("poster");
                void navigator.clipboard?.writeText(joinUrl).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                });
              }}
              className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 text-base font-bold text-[var(--ink)] underline"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              <span role="status">{copied ? (ar ? "اتنسخ" : "Copied") : ar ? "انسخ رابط التسجيل" : "Copy the sign-up link"}</span>
            </button>
          </div>
        </div>
      </div>

      {ready &&
        createPortal(
          <>
            <style>{`@page { size: ${size} portrait; margin: 0; }`}</style>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ready.url} alt="" className="print-sheet" />
          </>,
          document.body,
        )}
    </div>
  );
}
