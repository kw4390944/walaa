import React from "react";
import { Clock, MapPin, Navigation, Phone } from "lucide-react";
import type { Business, Locale } from "@/lib/types";

/** Call the shop, find the way, and when it opens. Shows only what the owner filled in. */
export function ShopInfo({ business, locale }: { business: Business; locale: Locale }) {
  const ar = locale === "ar";
  const hours = ar ? business.openingHoursAr : business.openingHours;
  const place = ar ? business.neighborhoodAr : business.neighborhood;
  const { phone, mapUrl } = business;
  if (!phone && !mapUrl && !hours) return null;

  return (
    <section
      data-testid="shop-info"
      style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
      className="mt-4 p-5"
    >
      {(phone || mapUrl) && (
        <div className="flex gap-2.5">
          {phone && (
            <a href={`tel:${phone}`} data-testid="call-shop" className="btn-secondary h-13 flex-1 text-base">
              <Phone className="h-5 w-5" />
              <span>{ar ? "كلّمنا" : "Call us"}</span>
            </a>
          )}
          {mapUrl && (
            <a
              href={mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="shop-map"
              className="btn-secondary h-13 flex-1 text-base"
            >
              <Navigation className="h-5 w-5" />
              <span>{ar ? "الطريق" : "Directions"}</span>
            </a>
          )}
        </div>
      )}
      {(place || hours) && (
      <div className="space-y-2.5 text-base font-medium text-[var(--ink-secondary)] [&:not(:first-child)]:mt-4">
        {place && (
          <p className="flex items-start gap-2.5">
            <MapPin className="mt-1 h-4 w-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{place}</span>
          </p>
        )}
        {hours && (
          <p className="flex items-start gap-2.5">
            <Clock className="mt-1 h-4 w-4 shrink-0" />
            <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{hours}</span>
          </p>
        )}
      </div>
      )}
    </section>
  );
}
