"use client";

import React, { useEffect, useState } from "react";
import { Eye, X } from "lucide-react";
import { closeShopView, VIEW_ONLY_EVENT, type ShopView } from "@/lib/shop-view";

/** Always on top while the admin looks at a shop's dashboard */
export function ViewBanner({ view, ar }: { view: ShopView; ar: boolean }) {
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    let timer = 0;
    const on = () => {
      setRefused(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setRefused(false), 4000);
    };
    window.addEventListener(VIEW_ONLY_EVENT, on);
    return () => {
      window.removeEventListener(VIEW_ONLY_EVENT, on);
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div
      role="status"
      data-testid="view-banner"
      style={{ paddingTop: "var(--safe-top)", backgroundColor: refused ? "#dc2626" : "#ffc629", color: refused ? "#fff" : "#2a1140" }}
      className="no-print fixed inset-x-0 top-0 z-[70] transition-colors"
    >
      <div className="flex h-12 items-center gap-2.5 ps-4 pe-1">
        <Eye className="h-5 w-5 shrink-0" />
        <p className="min-w-0 flex-1 truncate text-[15px] font-bold">
          {refused ? (ar ? "للفرجة بس، مفيش حاجة اتغيّرت" : "View only, nothing was changed") : ar ? `بتتفرج على ${view.shopName}` : `Viewing ${view.shopName}`}
        </p>
        <button type="button" data-testid="view-close" onClick={closeShopView} className="flex h-11 shrink-0 cursor-pointer items-center gap-1.5 px-3 text-[15px] font-bold">
          {ar ? "ارجع" : "Back"}
          <X className="h-4.5 w-4.5" />
        </button>
      </div>
    </div>
  );
}
