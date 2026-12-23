"use client";

import React, { useEffect, useState } from "react";
import { Sheet } from "@/components/counter/sheet";
import { forName } from "@/lib/counter-text";
import { useAppState } from "@/lib/design-context";
import { closeAsk, onWhatsAppOpened, waitingAsk, type WaAsk } from "@/lib/wa-ask";

/** Waiting behind WhatsApp for the person to come back: did the message go out? */
export function WhatsAppAsk() {
  const { locale, activeBusiness, markWhatsappReminded } = useAppState();
  const ar = locale === "ar";
  const [ask, setAsk] = useState<WaAsk | null>(null);

  useEffect(() => {
    setAsk(waitingAsk(activeBusiness.id));
    let timer = 0;
    const off = onWhatsAppOpened((a) => {
      window.clearTimeout(timer);
      // A moment later, so it doesn't flash before WhatsApp opens
      timer = window.setTimeout(() => setAsk(a), 700);
    });
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, [activeBusiness.id]);

  if (!ask) return null;
  const answer = (sent: boolean) => {
    setAsk(null);
    closeAsk(sent ? ask.cardId : undefined);
    if (sent) void markWhatsappReminded(ask.cardId, ask.kind);
  };

  return (
    <Sheet title={ar ? `بعتها ${forName(ask.name, locale)}؟` : `Did you send it to ${ask.name}?`} onClose={() => answer(false)} closeLabel={ar ? "إقفل" : "Close"} testId="wa-ask">
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => answer(true)} data-testid="wa-yes" className="btn-primary h-14 text-lg">
          {ar ? "أيوه" : "Yes"}
        </button>
        <button type="button" onClick={() => answer(false)} data-testid="wa-no" className="btn-secondary h-14 text-lg">
          {ar ? "لأ" : "No"}
        </button>
      </div>
    </Sheet>
  );
}
