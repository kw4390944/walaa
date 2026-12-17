"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Eraser, MessageCircle, Plus, Search, Trash2, UserPlus, X } from "lucide-react";
import { cardPath } from "@/lib/card-storage";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { progressLabel } from "@/lib/catalog";
import { useAppState } from "@/lib/design-context";

export default function CustomersPage() {
  const {
    activeBusiness,
    cards,
    customers,
    locale,
    addCustomerManuallyDemo,
    deleteCustomerCardDemo,
    cardsPaged,
    cardsTotal,
    searchCards,
    can,
  } = useAppState();
  const canDelete = can("delete_customers");
  const canAdd = can("add_customers");
  const reduced = useReducedMotion();
  const isRtl = locale === "ar";
  const t = getCopy(locale);

  const [query, setQuery] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("add") === "1") {
      setShowAddForm(true);
    }
  }, []);
  const [newPhone, setNewPhone] = useState("");
  const [newName, setNewName] = useState("");
  const [grantFirstStamp, setGrantFirstStamp] = useState(true);
  const [addError, setAddError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Big shops: the list comes from the server, 50 at a time
  const [remoteIds, setRemoteIds] = useState<string[] | null>(null);
  const [remoteTotal, setRemoteTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!cardsPaged) {
      setRemoteIds(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchCards(query.trim(), 0).then((res) => {
        if (cancelled || !res) return;
        setRemoteIds(res.ids);
        setRemoteTotal(res.total);
      });
    }, query.trim() ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cardsPaged, query, refreshKey, searchCards]);

  const loadMore = async () => {
    if (!remoteIds) return;
    setLoadingMore(true);
    try {
      const res = await searchCards(query.trim(), remoteIds.length);
      if (res) {
        setRemoteIds((prev) => [...(prev ?? []), ...res.ids.filter((id) => !(prev ?? []).includes(id))]);
        setRemoteTotal(res.total);
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const rows = useMemo(() => {
    if (cardsPaged && remoteIds) {
      const byId = new Map(cards.map((c) => [c.id, c]));
      return remoteIds
        .map((id) => byId.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((card) => ({ card, customer: customers.find((u) => u.id === card.customerId)! }))
        .filter((row) => Boolean(row.customer));
    }
    const q = query
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .trim()
      .toLowerCase();
    return cards
      .filter((c) => c.businessId === activeBusiness.id)
      .map((card) => ({
        card,
        customer: customers.find((u) => u.id === card.customerId)!,
      }))
      .filter((row) => {
        if (!row.customer) return false;
        if (!q) return true;
        return (
          (row.customer.fullName?.toLowerCase().includes(q) ?? false) ||
          (row.customer.fullNameAr?.toLowerCase().includes(q) ?? false) ||
          row.customer.phoneDisplay.replace(/\s+/g, "").includes(q.replace(/\s+/g, ""))
        );
      });
  }, [cards, customers, activeBusiness.id, query, cardsPaged, remoteIds]);

  const cardWhatsAppLink = (phoneE164: string, name: string, token: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://walaa-tau.vercel.app";
    const url = `${origin}${cardPath(activeBusiness.slug, token)}`;
    const shop = isRtl ? activeBusiness.nameAr : activeBusiness.name;
    const text = isRtl
      ? `أهلاً ${name} 👋\nدي بطاقة الولاء بتاعتك في ${shop}. افتحها من هنا وكل أختامك محفوظة:\n${url}\n\nنصيحة: بعد ما تفتحها اختار «إضافة إلى الشاشة الرئيسية» عشان تلاقيها على طول.`
      : `Hi ${name} 👋\nHere's your loyalty card at ${shop}. Open it here — all your stamps are saved:\n${url}\n\nTip: after opening, choose "Add to Home Screen" to keep it one tap away.`;
    return `https://wa.me/${phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
  };

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    const res = addCustomerManuallyDemo({
      businessId: activeBusiness.id,
      rawPhone: newPhone,
      fullName: newName,
      grantFirstStamp,
    });
    if (!res.ok) {
      setAddError(
        res.code === "ALREADY_EXISTS"
          ? isRtl
            ? "هذا الرقم مسجل بالفعل في محلك"
            : "This phone number is already registered at your shop"
          : t.join.invalidPhone,
      );
      return;
    }
    setNewPhone("");
    setNewName("");
    setGrantFirstStamp(true);
    setShowAddForm(false);
    if (cardsPaged) {
      // Let the server confirm the new client, then show it at the top
      window.setTimeout(() => setRefreshKey((k) => k + 1), 800);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3 sm:flex sm:items-center sm:justify-between sm:gap-3 sm:space-y-0">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-3xl font-bold text-[var(--ink)]">{t.dashboard.customers}</h1>
          {canAdd && <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setAddError(null);
            }}
            className="btn-primary h-10 shrink-0 px-4 text-sm sm:hidden"
          >
            {showAddForm ? <X className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            <span>{isRtl ? "إضافة عميل" : "Add client"}</span>
          </button>}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
            <Search className="pointer-events-none absolute start-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.staff.searchPlaceholder}
              className="field-input h-11 w-full pe-4 ps-11 text-sm font-medium"
            />
          </div>

          {canAdd && <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setAddError(null);
            }}
            className="btn-primary hidden h-11 shrink-0 px-4 text-sm sm:inline-flex"
          >
            {showAddForm ? <X className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            <span>{isRtl ? "إضافة عميل" : "Add client"}</span>
          </button>}
        </div>
      </div>

      {/* Inline Manual Add Client Panel */}
      <AnimatePresence>
        {showAddForm && canAdd && (
          <motion.form
            onSubmit={handleManualAdd}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={springs.snappy}
            style={{
              backgroundColor: "var(--tile-sky)",
              borderRadius: "var(--radius-tile)",
            }}
            className="space-y-4 p-5"
          >
            <div className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label htmlFor="manual-phone" className="mb-1.5 block text-xs font-bold text-[var(--ink)]">
                  {t.join.phoneLabel}
                </label>
                <input
                  id="manual-phone"
                  type="tel"
                  inputMode="numeric"
                  dir="ltr"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  style={{ backgroundColor: "var(--bg-sheet)" }}
                  className="field-input tnum h-12 w-full px-4 text-base font-medium"
                />
              </div>

              <div className="sm:col-span-4">
                <label htmlFor="manual-name" className="mb-1.5 block text-xs font-bold text-[var(--ink)]">
                  {t.join.nameLabel}
                </label>
                <input
                  id="manual-name"
                  type="text"
                  maxLength={50}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  style={{ backgroundColor: "var(--bg-sheet)" }}
                  className="field-input h-12 w-full px-4 text-base font-medium"
                />
              </div>

              <div className="flex items-end sm:col-span-3">
                <button type="submit" className="btn-primary h-12 w-full px-4 text-sm">
                  <Plus className="h-4 w-4" />
                  <span>{isRtl ? "حفظ العميل" : "Save client"}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  checked={grantFirstStamp}
                  onChange={(e) => setGrantFirstStamp(e.target.checked)}
                  className="h-4 w-4 rounded accent-[var(--bg-dock)]"
                />
                <span>
                  {isRtl ? "تسجيل ختم أول زيارة تلقائياً " : "Include first visit stamp "}
                  <span dir="ltr" className="bidi-ltr inline-block font-bold">
                    (+1)
                  </span>
                </span>
              </label>

              {addError && (
                <p role="alert" style={{ color: "var(--danger)" }} className="text-sm font-bold">
                  {addError}
                </p>
              )}
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Customer List (two columns on wide screens) */}
      <div data-testid="customer-list" className="grid gap-x-10 xl:grid-cols-2">
        {rows.length === 0 ? (
          <div className="py-12 text-center xl:col-span-2">
            <p style={{ color: "var(--ink-muted)" }} className="text-base font-medium">
              {query.trim()
                ? t.staff.noMatches
                : isRtl
                  ? "لا يوجد عملاء مسجلون بعد — أضف أول عميل يدوياً أو عبر الكود"
                  : "No clients registered yet — add your first client manually or via QR"}
            </p>
          </div>
        ) : (
          rows.map(({ card, customer }) => {
            const name = isRtl
              ? (customer.fullNameAr ?? customer.fullName ?? customer.phoneDisplay)
              : (customer.fullName ?? customer.phoneDisplay);
            const statusLabel =
              card.reminderStatus === "due"
                ? t.dashboard.statusDue
                : card.reminderStatus === "sent"
                  ? t.dashboard.statusSent
                  : card.reminderStatus === "muted"
                    ? t.dashboard.statusMuted
                    : t.dashboard.statusScheduled;
            const isConfirming = confirmDeleteId === card.id;

            return (
              <div
                key={card.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] py-4"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <span
                    style={{ backgroundColor: "var(--bg-dock)", color: "#FFFFFF" }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-bold"
                  >
                    {name.slice(0, 2)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-bold text-[var(--ink)]">{name}</p>
                    <p
                      dir="ltr"
                      style={{ color: "var(--ink-muted)" }}
                      className="bidi-ltr tnum inline-block text-sm"
                    >
                      {customer.phoneDisplay}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3 sm:gap-4">
                  <div className="text-end">
                    <p className="tnum text-base font-bold text-[var(--ink)]">
                      {isRtl ? (
                        progressLabel(activeBusiness, card.currentStamps, "ar")
                      ) : (
                        <span dir="ltr" className="bidi-ltr inline-block">
                          {progressLabel(activeBusiness, card.currentStamps, "en")}
                        </span>
                      )}
                    </p>
                    <p style={{ color: "var(--ink-muted)" }} className="text-xs font-medium">
                      {t.dashboard.daysAgo.replace("{n}", String(card.daysSinceLastVisit))}
                    </p>
                  </div>

                  <span
                    style={{
                      backgroundColor:
                        card.reminderStatus === "due"
                          ? "var(--warning-soft)"
                          : card.reminderStatus === "sent"
                            ? "var(--positive-soft)"
                            : "var(--bg-subtle)",
                      color:
                        card.reminderStatus === "due"
                          ? "var(--warning)"
                          : card.reminderStatus === "sent"
                            ? "var(--positive)"
                            : "var(--ink-muted)",
                    }}
                    className="hidden rounded-full px-3 py-1 text-xs font-bold sm:inline-block"
                  >
                    {statusLabel}
                  </span>

                  {/* Send the client their own card link (restores it on any phone / home-screen app) */}
                  {/^[0-9a-f]{32}$/i.test(card.qrToken) && (
                    <a
                      href={cardWhatsAppLink(customer.phoneE164, name, card.qrToken)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={isRtl ? `ابعت البطاقة لـ ${name} على واتساب` : `Send card to ${name} on WhatsApp`}
                      title={isRtl ? "ابعت رابط البطاقة على واتساب" : "Send card link on WhatsApp"}
                      style={{ color: "var(--positive)" }}
                      className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-[var(--positive-soft)]"
                    >
                      <MessageCircle className="h-4 w-4" />
                    </a>
                  )}

                  {/* Fast 2-Tap Inline Delete (No Harsh Browser Alert) */}
                  {!canDelete ? null : isConfirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          deleteCustomerCardDemo(card.id);
                          setConfirmDeleteId(null);
                        }}
                        style={{
                          backgroundColor: "var(--danger)",
                          color: "#FFFFFF",
                        }}
                        className="h-9 cursor-pointer rounded-full px-3 text-xs font-bold transition-opacity hover:opacity-90"
                      >
                        {isRtl ? "حذف" : "Delete"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="btn-secondary h-9 px-3 text-xs"
                      >
                        {isRtl ? "إلغاء" : "Cancel"}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={isRtl ? `حذف ${name}` : `Delete ${name}`}
                      onClick={() => setConfirmDeleteId(card.id)}
                      style={{ color: "var(--ink-muted)" }}
                      className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {cardsPaged && remoteIds && (
        <div className="flex flex-col items-center gap-3 pt-2">
          <p style={{ color: "var(--ink-muted)" }} className="tnum text-xs font-bold" data-testid="paged-count">
            {isRtl
              ? `معروض ${rows.length} من ${remoteTotal}${query.trim() ? "" : ` (إجمالي ${cardsTotal} عميل)`}`
              : `Showing ${rows.length} of ${remoteTotal}${query.trim() ? "" : ` (${cardsTotal} clients in total)`}`}
          </p>
          {rows.length < remoteTotal && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              className="btn-secondary h-11 px-6 text-sm disabled:opacity-50"
            >
              {loadingMore ? (isRtl ? "جاري التحميل…" : "Loading…") : isRtl ? "عرض المزيد" : "Load more"}
            </button>
          )}
        </div>
      )}

      {canDelete && <CleanupRecentSignups />}
    </div>
  );
}

/** Undo a flood of fake sign-ups: clients who joined recently and never got a stamp. */
function CleanupRecentSignups() {
  const { locale, deleteRecentCustomers } = useAppState();
  const isRtl = locale === "ar";
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(24);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const check = async (h: number) => {
    setBusy(true);
    setDone(null);
    try {
      setCount(await deleteRecentCustomers(h, true));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const n = await deleteRecentCustomers(hours, false);
      if (n !== null) {
        setDone(n);
        setCount(null);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="pt-4 text-center">
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            void check(hours);
          }}
          style={{ color: "var(--ink-muted)" }}
          className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold hover:text-[var(--ink)]"
          data-testid="open-cleanup"
        >
          <Eraser className="h-3.5 w-3.5" />
          <span>{isRtl ? "حذف تسجيلات وهمية حديثة" : "Remove recent fake sign-ups"}</span>
        </button>
      </div>
    );
  }

  return (
    <section
      style={{ backgroundColor: "var(--bg-subtle)", borderRadius: "var(--radius-tile)" }}
      className="space-y-3 p-5"
      data-testid="cleanup-panel"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[var(--ink)]">
            {isRtl ? "حذف تسجيلات وهمية" : "Remove fake sign-ups"}
          </h2>
          <p style={{ color: "var(--ink-secondary)" }} className="mt-1 text-xs font-medium leading-relaxed">
            {isRtl
              ? "بيحذف بس العملاء اللي سجلوا في الفترة دي ومخدوش ولا ختم. العملاء الحقيقيين اللي عندهم أختام مش هيتأثروا."
              : "Only removes clients who signed up in this period and never got a stamp. Real clients with stamps are not touched."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={isRtl ? "إغلاق" : "Close"}
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-sheet)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {[1, 6, 24, 72].map((h) => (
          <button
            key={h}
            type="button"
            onClick={() => {
              setHours(h);
              void check(h);
            }}
            style={{
              backgroundColor: hours === h ? "var(--bg-dock)" : "var(--bg-sheet)",
              color: hours === h ? "#FFFFFF" : "var(--ink)",
            }}
            className="h-9 cursor-pointer rounded-full px-4 text-xs font-bold"
          >
            {isRtl
              ? h === 1 ? "آخر ساعة" : h === 24 ? "آخر يوم" : h === 72 ? "آخر ٣ أيام" : `آخر ${h} ساعات`
              : h === 1 ? "Last hour" : h === 24 ? "Last day" : h === 72 ? "Last 3 days" : `Last ${h} hours`}
          </button>
        ))}
      </div>

      {done !== null ? (
        <p role="status" style={{ color: "var(--positive)" }} className="text-sm font-bold">
          {isRtl ? `تم حذف ${done} عميل ✓` : `Removed ${done} clients ✓`}
        </p>
      ) : count === null ? (
        <p style={{ color: "var(--ink-muted)" }} className="text-sm font-medium">
          {busy ? (isRtl ? "جاري العد…" : "Counting…") : ""}
        </p>
      ) : count === 0 ? (
        <p style={{ color: "var(--ink-muted)" }} className="text-sm font-medium" data-testid="cleanup-count">
          {isRtl ? "مفيش تسجيلات بدون أختام في الفترة دي" : "No sign-ups without stamps in this period"}
        </p>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          style={{ backgroundColor: "var(--danger)", color: "#FFFFFF" }}
          className="h-11 cursor-pointer rounded-full px-5 text-sm font-bold disabled:opacity-50"
          data-testid="cleanup-delete"
        >
          {isRtl ? `حذف ${count} عميل` : `Delete ${count} clients`}
        </button>
      )}
    </section>
  );
}
