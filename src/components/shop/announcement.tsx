"use client";

import React, { useEffect, useState } from "react";
import { Megaphone, X } from "lucide-react";
import { callRpc } from "@/lib/api/client";
import { useAppState } from "@/lib/design-context";

export function AnnouncementStrip({ body, ar, onClose }: { body: string; ar: boolean; onClose?: () => void }) {
  return (
    <div role="status" data-testid="announcement" className="no-print mb-4 flex items-start gap-3 rounded-2xl bg-[var(--tile-lavender)] py-2 pe-2 ps-4 text-[var(--tile-lavender-ink)]">
      <Megaphone className="mt-3 h-5 w-5 shrink-0" />
      <p dir="auto" className="min-w-0 flex-1 whitespace-pre-line break-words py-2.5 text-start text-base font-bold leading-relaxed">
        {body}
      </p>
      {onClose ? (
        <button type="button" data-testid="announcement-close" onClick={onClose} aria-label={ar ? "إقفل الرسالة" : "Close the message"} className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
          <X className="h-5 w-5" />
        </button>
      ) : (
        <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center">
          <X className="h-5 w-5" />
        </span>
      )}
    </div>
  );
}

/** News from Tany, on top of the owner's pages until they close it */
export function Announcements() {
  const { viewer, isLiveSupabase, activeBusiness, locale } = useAppState();
  const [message, setMessage] = useState<{ id: string; body: string } | null>(null);
  const owner = viewer.kind === "owner";
  const id = activeBusiness?.id;

  useEffect(() => {
    if (!owner || !isLiveSupabase || !id) return;
    let gone = false;
    const load = () =>
      void callRpc<{ message: { id: string; body: string } | null }>("owner_get_announcement").then((res) => {
        if (!gone && res.ok) setMessage(res.data.message);
      });
    load();
    // An app left open on the counter for days hears about it when they come back to it
    let last = Date.now();
    const onShow = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 10 * 60_000) return;
      last = Date.now();
      load();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [owner, isLiveSupabase, id]);

  if (!message) return null;
  const close = async () => {
    const res = await callRpc("owner_close_announcement", { p_id: message.id });
    if (res.ok === false && res.code === "VIEW_ONLY") return;
    // Not kept (no signal)? It goes away now and comes back with the next visit
    if (!res.ok) return setMessage(null);
    const next = await callRpc<{ message: { id: string; body: string } | null }>("owner_get_announcement");
    setMessage(next.ok ? next.data.message : null);
  };
  return <AnnouncementStrip body={message.body} ar={locale === "ar"} onClose={() => void close()} />;
}
