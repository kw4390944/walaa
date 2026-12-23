"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FileDown, Megaphone, Plus, Search } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-context";
import { Loading, LoadFailed, PageTitle, StatusPill, TILE } from "@/components/admin/ui";
import { IndustryEmblem } from "@/components/industry-icons";
import { matchesSearch, standing, STATUS } from "@/lib/admin-text";
import type { AdminShop } from "@/lib/api/admin";
import { CATEGORY_PRESETS } from "@/lib/domain";
import { cairoDay, describeAgo } from "@/lib/time-format";
import { downloadXlsx } from "@/lib/xlsx";

type Filter = "all" | "active" | "ending" | "expired" | "new" | "suspended" | "idle";
type Sort = "stamp" | "paid" | "end" | "joined";

const fits: Record<Filter, (s: AdminShop) => boolean> = {
  all: () => true,
  // A shop that ends this week still works
  active: (s) => s.status === "active" || s.status === "ending",
  ending: (s) => s.status === "ending",
  expired: (s) => s.status === "expired",
  new: (s) => s.status === "new",
  suspended: (s) => s.status === "suspended",
  idle: (s) => s.idle,
};
const latest = (a: string | null, b: string | null) => (b ?? "").localeCompare(a ?? "");
const sorts: Record<Sort, (a: AdminShop, b: AdminShop) => number> = {
  stamp: (a, b) => latest(a.lastStampAt, b.lastStampAt),
  paid: (a, b) => latest(a.lastPaidAt, b.lastPaidAt),
  end: (a, b) => (a.accessExpiresAt ?? "9999").localeCompare(b.accessExpiresAt ?? "9999"),
  joined: (a, b) => latest(a.createdAt, b.createdAt),
};

function ShopList() {
  const { ar, home, failed, reload, addShop } = useAdmin();
  const wanted = useSearchParams().get("f");
  const [filter, setFilter] = useState<Filter>(wanted && wanted in fits ? (wanted as Filter) : "all");
  const [sort, setSort] = useState<Sort>("stamp");
  const [query, setQuery] = useState("");
  if (!home) return failed ? <LoadFailed ar={ar} onRetry={() => void reload()} /> : <Loading />;

  const all = home.shops;
  const count = (f: Filter) => all.filter(fits[f]).length;
  const word = (s: keyof typeof STATUS) => (ar ? STATUS[s].ar : STATUS[s].en);
  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: ar ? "الكل" : "All" },
    { key: "active", label: word("active") },
    { key: "ending", label: word("ending") },
    { key: "expired", label: word("expired") },
    { key: "new", label: word("new") },
    // Only when there are some
    ...(count("suspended") || filter === "suspended" ? [{ key: "suspended" as const, label: word("suspended") }] : []),
    ...(count("idle") || filter === "idle" ? [{ key: "idle" as const, label: ar ? "مابيختمش" : "Not stamping" }] : []),
  ];
  const shown = all.filter((s) => fits[filter](s) && matchesSearch(s, query)).sort(sorts[sort]);

  const toExcel = () =>
    downloadXlsx(
      `tany-shops-${cairoDay(new Date())}`,
      ar ? "المحلات" : "Shops",
      [
        ar
          ? ["المحل", "صاحبه", "الموبايل", "الإيميل", "النوع", "الحالة", "لحد يوم", "الزباين", "أختام الأسبوع", "آخر ختم", "آخر دفع", "عليه", "سجّل يوم"]
          : ["Shop", "Owner", "Phone", "Email", "Type", "Status", "Until", "Customers", "Stamps this week", "Last stamp", "Last payment", "Owes", "Joined"],
        ...shown.map((s) => [
          s.shopName,
          s.ownerName,
          s.phoneWa,
          s.email,
          CATEGORY_PRESETS[s.category]?.[ar ? "labelAr" : "labelEn"] ?? s.category,
          word(s.status),
          s.accessExpiresAt && cairoDay(s.accessExpiresAt),
          s.clientCount,
          s.stampsWeek,
          s.lastStampAt && cairoDay(s.lastStampAt),
          s.lastPaidAt && cairoDay(s.lastPaidAt),
          Number(s.owed),
          cairoDay(s.createdAt),
        ]),
      ],
      ar,
    );

  return (
    <div data-testid="admin-shops">
      <PageTitle
        action={
          <div className="flex gap-2">
            <Link href="/admin/message" data-testid="open-message" aria-label={ar ? "رسالة لكل المحلات" : "Message to every shop"} className="btn-secondary h-12 px-4 text-base">
              <Megaphone className="h-5 w-5" />
              <span className="hidden sm:inline">{ar ? "رسالة للكل" : "Message all"}</span>
            </Link>
            <button type="button" onClick={addShop} data-testid="add-shop" className="btn-primary h-12 px-5 text-base">
              <Plus className="h-5 w-5" />
              {ar ? "محل جديد" : "New shop"}
            </button>
          </div>
        }
      >
        {ar ? "المحلات" : "Shops"}
      </PageTitle>

      <div className="relative">
        <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--ink-muted)]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={ar ? "اسم أو رقم" : "Name or number"}
          aria-label={ar ? "دوّر على محل" : "Find a shop"}
          data-testid="shop-search"
          className="field-input h-14 w-full pe-4 ps-12 text-lg font-semibold"
        />
      </div>

      <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" data-testid="shop-filters">
        {filters.map((f) => {
          const on = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={on}
              data-filter={f.key}
              onClick={() => setFilter(f.key)}
              style={on ? { backgroundColor: "var(--accent)", color: "var(--accent-fg)" } : { backgroundColor: "var(--bg-subtle)", color: "var(--ink)" }}
              className="h-11 shrink-0 cursor-pointer rounded-full px-4 text-[15px] font-bold"
            >
              {f.label} <span className="tnum opacity-65">{count(f.key)}</span>
            </button>
          );
        })}
      </div>

      <div className="mb-3 mt-5 flex items-center justify-between gap-3">
        <label className="flex min-w-0 items-center gap-2 text-[15px] font-semibold text-[var(--ink-secondary)]">
          <span className="hidden whitespace-nowrap sm:inline">{ar ? "رتّب بـ" : "Sort by"}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} data-testid="shop-sort" aria-label={ar ? "رتّب بـ" : "Sort by"} className="field-input h-11 px-3 text-[15px] font-bold">
            <option value="stamp">{ar ? "آخر ختم" : "Last stamp"}</option>
            <option value="paid">{ar ? "آخر دفع" : "Last payment"}</option>
            <option value="end">{ar ? "اللي هيخلص الأول" : "Ending first"}</option>
            <option value="joined">{ar ? "الأحدث" : "Newest"}</option>
          </select>
        </label>
        <button type="button" onClick={toExcel} disabled={!shown.length} data-testid="shops-excel" className="btn-secondary h-11 shrink-0 px-4 text-[15px]">
          <FileDown className="h-4.5 w-4.5" />
          {ar ? "نزّل Excel" : "Excel"}
        </button>
      </div>

      {shown.length === 0 ? (
        <p className={`${TILE} px-5 py-12 text-center text-base font-semibold text-[var(--ink-muted)]`}>{ar ? "مفيش محلات هنا" : "No shops here"}</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {shown.map((s) => (
            <li key={s.ownerId}>
              <Link
                href={`/admin/shops/${s.ownerId}`}
                data-testid="shop-row"
                style={s.idle ? { boxShadow: "inset 0 0 0 2px var(--danger)" } : undefined}
                className={`${TILE} flex h-full items-center gap-3.5 p-4`}
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--tile-lavender)] text-[var(--tile-lavender-ink)]">
                  <IndustryEmblem category={s.category} className="h-6 w-6" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-lg font-bold text-[var(--ink)]">{s.shopName}</span>
                    <StatusPill status={s.status} ar={ar} />
                  </span>
                  <span className="block text-[15px] font-semibold text-[var(--ink-secondary)]">{standing(s, ar)}</span>
                  <span className={`mt-0.5 block text-[15px] font-semibold ${s.idle ? "text-[var(--danger)]" : "text-[var(--ink-muted)]"}`}>
                    {s.lastStampAt
                      ? `${ar ? "آخر ختم" : "Last stamp"} ${describeAgo(s.lastStampAt, ar ? "ar" : "en")} · ${ar ? "الأسبوع ده" : "this week"} ${s.stampsWeek}`
                      : ar ? "ماختمش خالص" : "No stamps yet"}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AdminShopsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ShopList />
    </Suspense>
  );
}
