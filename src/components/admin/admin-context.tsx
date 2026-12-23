"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { NewShopSheet } from "@/components/admin/new-shop-sheet";
import { PaymentSheet } from "@/components/admin/payment-sheet";
import { RenewSheet } from "@/components/admin/renew-sheet";
import { getAdminHome, type AdminHome, type AdminShop, type Payment } from "@/lib/api/admin";
import { useAppState } from "@/lib/design-context";

type Undo = { label: string; run: () => void };

interface AdminState {
  ar: boolean;
  /** Every shop and the money summary; null until it arrives */
  home: AdminHome | null;
  failed: boolean;
  loading: boolean;
  /** Goes up after every change, so a page can read its own part again */
  version: number;
  reload: () => Promise<void>;
  changed: () => void;
  say: (text: string, undo?: Undo) => void;
  renew: (shop: AdminShop) => void;
  openPayment: (p: Payment) => void;
  addShop: () => void;
}

const Context = createContext<AdminState | null>(null);

export function useAdmin(): AdminState {
  const state = useContext(Context);
  if (!state) throw new Error("useAdmin outside AdminProvider");
  return state;
}

export function AdminProvider({ children }: { children: React.ReactNode }) {
  const { locale } = useAppState();
  const ar = locale === "ar";
  const [home, setHome] = useState<AdminHome | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [note, setNote] = useState<{ text: string; undo?: Undo } | null>(null);
  const [renewing, setRenewing] = useState<AdminShop | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [adding, setAdding] = useState(false);
  const timer = useRef(0);
  const asked = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true);
    const res = await getAdminHome();
    // Only the newest answer counts
    if (mine !== asked.current) return;
    setLoading(false);
    setFailed(!res.ok);
    if (res.ok) setHome(res.data);
  }, []);

  const changed = useCallback(() => {
    setVersion((v) => v + 1);
    void reload();
  }, [reload]);

  useEffect(() => {
    void reload();
    // Coming back from WhatsApp or another tab
    let last = Date.now();
    const onShow = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 60_000) return;
      last = Date.now();
      void reload();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [reload]);

  const say = useCallback((text: string, undo?: Undo) => {
    window.clearTimeout(timer.current);
    setNote({ text, undo });
    timer.current = window.setTimeout(() => setNote(null), undo ? 7000 : 3000);
  }, []);

  const value = useMemo<AdminState>(
    () => ({ ar, home, failed, loading, version, reload, changed, say, renew: setRenewing, openPayment: setPayment, addShop: () => setAdding(true) }),
    [ar, home, failed, loading, version, reload, changed, say],
  );

  return (
    <Context.Provider value={value}>
      {children}
      {renewing && <RenewSheet key={renewing.ownerId} shop={renewing} onClose={() => setRenewing(null)} />}
      {payment && <PaymentSheet key={payment.id} payment={payment} onClose={() => setPayment(null)} />}
      {adding && <NewShopSheet onClose={() => setAdding(false)} />}
      <AnimatePresence>
        {note && (
          <motion.div
            role="status"
            data-testid="admin-note"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed inset-x-4 bottom-[calc(5.75rem+var(--safe-bottom))] z-[60] lg:bottom-6 mx-auto flex min-h-13 w-fit max-w-[calc(100vw-2rem)] items-center gap-4 rounded-2xl bg-[#2a1140] px-5 py-2 text-[15px] font-bold text-white shadow-xl"
          >
            {note.text}
            {note.undo && (
              <button
                type="button"
                data-testid="admin-undo"
                onClick={() => {
                  note.undo?.run();
                  setNote(null);
                }}
                className="min-h-11 shrink-0 cursor-pointer px-1 text-[#ffc629] underline underline-offset-4"
              >
                {note.undo.label}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Context.Provider>
  );
}
