import React from "react";
import { Clock, MapPin, Navigation, Phone } from "lucide-react";
import type { Branch, Business, Locale } from "@/lib/types";

/** Call the shop, find the way, and when it opens. Shows only what the owner filled in. */
export function ShopInfo({ business, locale }: { business: Business; locale: Locale }) {
  const ar = locale === "ar";
  const hours = ar ? business.openingHoursAr : business.openingHours;
  const place = ar ? business.neighborhoodAr : business.neighborhood;
  const { phone, mapUrl } = business;
  const branches = business.branches ?? [];
  if (branches.length > 0) return <BranchList branches={branches} hours={hours} locale={locale} />;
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

/** A shop with several places: each one with its phone and the way there. The card works in all of them. */
function BranchList({ branches, hours, locale }: { branches: Branch[]; hours?: string | null; locale: Locale }) {
  const ar = locale === "ar";
  const round = "btn-secondary h-11 w-11 shrink-0 !p-0";
  return (
    <section
      data-testid="shop-branches"
      style={{ backgroundColor: "var(--bg-sheet)", borderRadius: "24px", boxShadow: "var(--shadow-sheet)" }}
      className="mt-4 p-5"
    >
      <h2 className="text-lg font-bold text-[var(--ink)]">{ar ? "كارتك شغال في كل فروعنا" : "Your card works in all our branches"}</h2>
      <ul className="mt-2 divide-y divide-[var(--border)]">
        {branches.map((b) => (
          <li key={b.id} className="flex min-h-[60px] items-center gap-2 py-2">
            <MapPin className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]" />
            <span className="min-w-0 flex-1 text-base font-bold text-[var(--ink)] [overflow-wrap:anywhere]">
              <bdi>{b.name}</bdi>
            </span>
            {b.phone && (
              <a href={`tel:${b.phone}`} aria-label={ar ? `كلّم ${b.name}` : `Call ${b.name}`} className={round}>
                <Phone className="h-5 w-5" />
              </a>
            )}
            {b.mapUrl && (
              <a href={b.mapUrl} target="_blank" rel="noopener noreferrer" aria-label={ar ? `الطريق لـ ${b.name}` : `Directions to ${b.name}`} className={round}>
                <Navigation className="h-5 w-5" />
              </a>
            )}
          </li>
        ))}
      </ul>
      {hours && (
        <p className="mt-3 flex items-start gap-2.5 text-base font-medium text-[var(--ink-secondary)]">
          <Clock className="mt-1 h-4 w-4 shrink-0" />
          <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{hours}</span>
        </p>
      )}
    </section>
  );
}
