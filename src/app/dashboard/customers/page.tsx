"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { MessageCircle, Plus, Search, Trash2, UserPlus, X } from "lucide-react";
import { cardPath } from "@/lib/card-storage";
import { getCopy } from "@/lib/i18n";
import { springs } from "@/lib/motion";
import { useAppState } from "@/lib/design-context";

export default function CustomersPage() {
  const {
    activeBusiness,
    cards,
    customers,
    locale,
    addCustomerManuallyDemo,
    deleteCustomerCardDemo,
  } = useAppState();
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

  const rows = useMemo(() => {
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
  }, [cards, customers, activeBusiness.id, query]);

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
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3 sm:flex sm:items-center sm:justify-between sm:gap-3 sm:space-y-0">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-3xl font-bold text-[var(--ink)]">{t.dashboard.customers}</h1>
          <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setAddError(null);
            }}
            className="btn-primary h-10 shrink-0 px-4 text-sm sm:hidden"
          >
            {showAddForm ? <X className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            <span>{isRtl ? "إضافة عميل" : "Add client"}</span>
          </button>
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

          <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setAddError(null);
            }}
            className="btn-primary hidden h-11 shrink-0 px-4 text-sm sm:inline-flex"
          >
            {showAddForm ? <X className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            <span>{isRtl ? "إضافة عميل" : "Add client"}</span>
          </button>
        </div>
      </div>

      {/* Inline Manual Add Client Panel */}
      <AnimatePresence>
        {showAddForm && (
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

      {/* Customer List */}
      <div className="divide-y divide-[var(--border)]">
        {rows.length === 0 ? (
          <div className="py-12 text-center">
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
                className="flex flex-wrap items-center justify-between gap-3 py-4"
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
                        `${card.currentStamps} من ${activeBusiness.stampsRequired}`
                      ) : (
                        <span dir="ltr" className="bidi-ltr inline-block">
                          {card.currentStamps} / {activeBusiness.stampsRequired}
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
                  {isConfirming ? (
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
    </div>
  );
}
