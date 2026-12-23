import React from "react";
import { IndustryEmblem } from "@/components/industry-icons";
import type { Business } from "@/lib/types";

/** What stands for the shop in its round-cornered box: its own logo, or the icon of its trade. */
export function ShopMark({ business, className, animate }: { business: Pick<Business, "category" | "logoUrl">; className?: string; animate?: boolean }) {
  if (business.logoUrl) {
    return (
      // A small picture that comes with the shop's data
      // eslint-disable-next-line @next/next/no-img-element
      <img src={business.logoUrl} alt="" data-testid="shop-logo" className="h-full w-full rounded-[inherit] bg-white object-contain" />
    );
  }
  return <IndustryEmblem category={business.category} className={className} animate={animate} />;
}
