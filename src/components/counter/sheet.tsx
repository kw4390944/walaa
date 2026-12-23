"use client";

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { X } from "lucide-react";
import { springs } from "@/lib/motion";

/** Bottom sheet on phones, centred box on wider screens. */
export function Sheet({
  title,
  onClose,
  closeLabel,
  children,
  testId,
}: {
  title: string;
  onClose: () => void;
  closeLabel: string;
  children: React.ReactNode;
  testId?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!boxRef.current?.contains(document.activeElement)) boxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // Only the sheet on top closes
      const open = document.querySelectorAll("[data-counter-sheet]");
      if (e.key === "Escape" && open[open.length - 1] === boxRef.current) closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15 }}
      onClick={onClose}
      style={{ paddingTop: "calc(var(--safe-top) + 1rem)" }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-6"
    >
      <motion.div
        ref={boxRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-counter-sheet
        data-testid={testId}
        initial={{ y: 36 }}
        animate={{ y: 0 }}
        transition={springs.gentle}
        onClick={(e) => e.stopPropagation()}
        style={{ backgroundColor: "var(--bg-sheet)", paddingBottom: "calc(1.25rem + var(--safe-bottom))" }}
        className="flex max-h-full w-full max-w-md flex-col overflow-y-auto rounded-t-[28px] px-5 pt-4 outline-none sm:rounded-[28px]"
      >
        <div className="mb-4 flex shrink-0 items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-xl font-extrabold text-[var(--ink)]">{title}</h2>
          <button type="button" onClick={onClose} aria-label={closeLabel} className="btn-secondary h-11 w-11 shrink-0">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </motion.div>
    </motion.div>,
    document.body,
  );
}
