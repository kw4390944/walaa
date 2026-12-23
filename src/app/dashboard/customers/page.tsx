"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Gift, Loader2, Search, UserPlus } from "lucide-react";
import { NewCustomer } from "@/components/counter/new-customer";
import { Sheet } from "@/components/counter/sheet";
import { CleanupRecentSignups } from "@/components/customers/cleanup";
import { listCustomers, restoreCustomer, type CustomerFilter, type CustomerList } from "@/lib/api/customers";
import { addCustomer } from "@/lib/api/staff";
import { affordableGifts } from "@/lib/catalog";
import { cn } from "@/lib/cn";
import { stampWord } from "@/lib/counter-text";
import { CUSTOMER_FILTERS, customerStatus } from "@/lib/customer-status";
import { mapServerCard, useAppState } from "@/lib/design-context";
import { describeAgo } from "@/lib/time-format";

interface Kept {
  shop: string;
  query: string;
  filter: CustomerFilter;
  list: CustomerList;
  scroll: number;
}

/** The list as it was left, so coming back from a customer lands on the same place */
let kept: Kept | null = null;

const PAGE = 50;

export default function CustomersPage() {
  const { activeBusiness, cards, customers, locale, can, applyServerCard, isLiveSupabase } = useAppState();
  const router = useRouter();
  const ar = locale === "ar";
  const shop = activeBusiness.id;
  const service = activeBusiness.stampMode === "service";
  const canRemove = can("delete_customers");
  const canAdd = can("add_customers");

  const [start] = useState(() => (kept?.shop === shop ? kept : null));
  const [query, setQuery] = useState(start?.query ?? "");
  const [filter, setFilter] = useState<CustomerFilter>(start?.filter ?? "all");
  const [list, setList] = useState<CustomerList | null>(start?.list ?? null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const turn = useRef(0);
  const shown = useRef(start?.list.cards.length ?? 0);
  shown.current = list?.cards.length ?? 0;

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("add") === "1") setAdding(true);
  }, []);

  useLayoutEffect(() => {
    if (start?.scroll) window.scrollTo(0, start.scroll);
  }, [start]);

  /** `keep`: the same list again, as long as it was; otherwise from the top */
  const load = useCallback(
    async (keep: boolean) => {
      const mine = ++turn.current;
      setBusy(true);
      const res = await listCustomers(query.trim(), filter, 0, keep ? Math.min(100, Math.max(PAGE, shown.current)) : PAGE);
      if (mine !== turn.current) return;
      setBusy(false);
      setFailed(!res.ok && res.code !== "DEMO");
      if (res.ok) {
        setList((old) => {
          if (!keep || !old || old.cards.length <= res.data.cards.length) return res.data;
          const fresh = new Set(res.data.cards.map((c) => c.id));
          return { ...res.data, cards: [...res.data.cards, ...old.cards.slice(res.data.cards.length).filter((c) => !fresh.has(c.id))] };
        });
      }
    },
    [query, filter],
  );

  const first = useRef(true);
  useEffect(() => {
    const again = first.current && start !== null;
    const typed = !first.current && query.trim() !== "";
    first.current = false;
    const timer = window.setTimeout(() => void load(again), typed ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [load, query, start]);

  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const leave = () => {
    if (list) kept = { shop, query, filter, list, scroll: window.scrollY };
  };

  const loadMore = async () => {
    if (!list) return;
    const mine = ++turn.current;
    setBusy(true);
    const res = await listCustomers(query.trim(), filter, list.cards.length, PAGE);
    if (mine !== turn.current) return;
    setBusy(false);
    setFailed(!res.ok);
    if (res.ok) {
      const have = new Set(list.cards.map((c) => c.id));
      setList({ ...res.data, cards: [...list.cards, ...res.data.cards.filter((c) => !have.has(c.id))] });
    }
  };

  const add = async (phone: string, name: string, stamp: boolean) => {
    const res = await addCustomer(phone, name, stamp);
    const data = res.data as { card?: Record<string, unknown>; card_id?: string } | undefined;
    if (!res.ok) {
      if (res.code !== "ALREADY_EXISTS" || !data?.card_id) return res.code;
      // Already a customer: show them instead of an error
      leave();
      router.push(`/dashboard/customers/${data.card_id}`);
      return null;
    }
    if (data?.card) applyServerCard(data.card, stamp);
    setAdding(false);
    if (query || filter !== "all") {
      setQuery("");
      setFilter("all");
    } else void load(false);
    return null;
  };

  const restore = async (id: string) => {
    setRestoring(id);
    const res = await restoreCustomer(id);
    setRestoring(null);
    if (!res.ok) setFailed(true);
    else if (filter === "hidden" && (list?.counts.hidden ?? 0) <= 1) setFilter("all");
    else void load(false);
  };

  const demoRows = isLiveSupabase
    ? []
    : cards
        .filter((c) => c.businessId === shop)
        .flatMap((card) => {
          const customer = customers.find((u) => u.id === card.customerId);
          return customer ? [{ card, customer, status: card.reminderStatus === "due" ? "late" : "regular" }] : [];
        });
  const rows = isLiveSupabase
    ? (list?.cards ?? []).map((row) => ({ ...mapServerCard(row, activeBusiness.inactivityDays), status: row.status }))
    : demoRows;
  const total = isLiveSupabase ? (list?.total ?? 0) : rows.length;
  const filters = CUSTOMER_FILTERS.filter((f) => f.key !== "hidden" || filter === "hidden" || (canRemove && (list?.counts.hidden ?? 0) > 0));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold text-[var(--ink)]">{ar ? "الزباين" : "Customers"}</h1>
        {canAdd && (
          <button type="button" data-testid="add-customer" onClick={() => setAdding(true)} className="btn-primary h-11 shrink-0 px-5 text-base">
            <UserPlus className="h-5 w-5" />
            {ar ? "زبون جديد" : "New customer"}
          </button>
        )}
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--ink-muted)]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="customer-search"
          placeholder={ar ? "الاسم أو الرقم" : "Name or number"}
          aria-label={ar ? "دوّر على زبون" : "Find a customer"}
          className="field-input h-12 w-full pe-4 ps-12 text-base font-semibold"
        />
      </div>

      {isLiveSupabase && (
        <div role="group" aria-label={ar ? "مين يظهر" : "Who to show"} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          {filters.map((f) => {
            const on = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={on}
                data-testid={`filter-${f.key}`}
                onClick={(e) => {
                  setFilter(f.key);
                  e.currentTarget.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
                }}
                className={cn("btn-secondary h-11 shrink-0 px-4 text-[15px]", on && "!bg-[var(--bg-dock)] !text-white")}
              >
                {ar ? f.ar : f.en}
                {list && <span className="tnum opacity-70">{list.counts[f.key]}</span>}
              </button>
            );
          })}
        </div>
      )}

      {failed && (
        <p role="alert" className="text-[15px] font-bold text-[var(--danger)]">
          {ar ? "مفيش نت، جرّب تاني" : "No connection, try again"}{" "}
          <button type="button" onClick={() => void load(true)} className="min-h-11 cursor-pointer px-2 underline">
            {ar ? "حدّث" : "Reload"}
          </button>
        </p>
      )}

      {rows.length === 0 && !failed ? (
        <div className="py-14 text-center text-base font-semibold text-[var(--ink-muted)]" data-testid="customers-empty">
          {isLiveSupabase && !list ? (
            <Loader2 className="mx-auto h-6 w-6 animate-spin" />
          ) : query.trim() ? (
            ar ? "مفيش حد بالاسم أو الرقم ده" : "Nobody with that name or number"
          ) : filter !== "all" ? (
            ar ? "مفيش حد هنا دلوقتي" : "Nobody here right now"
          ) : ar ? (
            "لسه مفيش زباين. أول ختم هيظهر هنا."
          ) : (
            "No customers yet. The first stamp shows up here."
          )}
        </div>
      ) : (
        <ul data-testid="customer-list" className={cn("grid gap-x-10 transition-opacity xl:grid-cols-2", busy && "opacity-60")}>
          {rows.map(({ card, customer, status }) => {
            const name = (ar ? customer.fullNameAr : customer.fullName) || customer.phoneDisplay;
            const s = customerStatus(status, locale);
            const gift = card.rewardsAvailable > 0 || (service && affordableGifts(activeBusiness.gifts, card.currentStamps).length > 0);
            return (
              <li key={card.id} className="flex items-center gap-2 border-b border-[var(--border)]">
                <Link
                  href={`/dashboard/customers/${card.id}`}
                  onClick={leave}
                  data-testid="customer-row"
                  className="flex min-h-[76px] min-w-0 flex-1 items-center gap-3 py-3"
                >
                  <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--bg-dock)] text-sm font-bold text-white">
                    {name.replace(/\s/g, "").slice(0, 2)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <bdi className="block truncate text-base font-bold leading-snug text-[var(--ink)]">{name}</bdi>
                    <span className="mt-1 flex items-center gap-2 text-sm font-semibold text-[var(--ink-muted)]">
                      <span style={s.style} className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold">
                        {s.label}
                      </span>
                      <span className="truncate">{describeAgo(card.lastVisitAt, locale)}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {gift && (
                      <span title={ar ? "هديته جاهزة" : "Gift ready"} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#ffc629] text-[#2a1140]">
                        <Gift aria-label={ar ? "هديته جاهزة" : "Gift ready"} className="h-4 w-4" />
                      </span>
                    )}
                    <span className="tnum text-[15px] font-bold text-[var(--ink)]">
                      {service
                        ? stampWord(card.currentStamps, locale)
                        : `${card.currentStamps} ${ar ? "من" : "of"} ${card.stampsRequired ?? activeBusiness.stampsRequired}`}
                    </span>
                    {filter !== "hidden" && <ChevronLeft aria-hidden className="h-5 w-5 text-[var(--ink-muted)] ltr:rotate-180" />}
                  </span>
                </Link>
                {filter === "hidden" && canRemove && (
                  <button type="button" data-testid="row-restore" disabled={restoring === card.id} onClick={() => void restore(card.id)} className="btn-secondary h-11 shrink-0 px-4 text-[15px]">
                    {ar ? "رجّعه" : "Bring back"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {rows.length < total && (
        <button type="button" data-testid="customers-more" disabled={busy} onClick={() => void loadMore()} className="btn-secondary h-12 w-full text-base">
          {ar ? `كمان ${total - rows.length}` : `${total - rows.length} more`}
        </button>
      )}

      {canRemove && isLiveSupabase && <CleanupRecentSignups />}

      {adding && canAdd && (
        <Sheet title={ar ? "زبون جديد" : "New customer"} onClose={() => setAdding(false)} closeLabel={ar ? "إقفل" : "Close"} testId="add-sheet">
          <NewCustomer locale={locale} stamps={can("stamp")} askStamp onAdd={add} />
        </Sheet>
      )}
    </div>
  );
}
