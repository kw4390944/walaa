"use client";

import React from "react";
import { Check } from "lucide-react";
import { QrCodeSvg } from "@/components/qr-code";
import { MiniCard, QR_VALUE } from "./story";
import s from "./scenes.module.css";

/** The shop's own phone reads a customer's card and the stamp is saved. Loops by itself. */
export function OwnerScene({ copy }: { copy: { point: string; shop: string; saved: string; who: string } }) {
  return (
    <div aria-hidden className={`${s.stage} ${s.ownerStage}`}>
      <div className={`${s.phone} ${s.ownerPhone}`}>
        <span className={s.point}>{copy.point}</span>
        <div className={s.finder}>
          <div className={s.theirCard}>
            <MiniCard name={copy.shop} stamps={3} />
            <span className="mx-auto mt-3 block w-fit rounded-xl bg-white p-2">
              <QrCodeSvg value={QR_VALUE} size={92} />
            </span>
          </div>
          <span className={s.finderLine} />
        </div>
      </div>
      <div className={s.saved}>
        <span className={s.savedCheck}>
          <Check className="h-6 w-6" strokeWidth={3.5} />
        </span>
        <span>
          <span className="block text-lg font-extrabold leading-tight">{copy.saved}</span>
          <span className="block text-[0.9375rem] font-semibold text-[#533d68]">{copy.who}</span>
        </span>
      </div>
    </div>
  );
}
