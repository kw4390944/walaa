"use client";

import React, { useEffect, useState } from "react";

interface NumberFieldProps {
  id: string;
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
  className?: string;
  style?: React.CSSProperties;
  /** Report every allowed number while typing, for forms with their own save button */
  live?: boolean;
}

const toNumber = (text: string) => Number.parseInt(text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).trim(), 10);

/**
 * Number input that lets people type freely (clear the box, type "10")
 * and only clamps + saves when they leave the field or press Enter.
 */
export function NumberField({ id, value, min, max, onCommit, className, style, live }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const n = toNumber(draft);
    const next = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : value;
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      value={draft}
      onChange={(e) => {
        const text = e.target.value.replace(/[^0-9٠-٩]/g, "").slice(0, 3);
        setDraft(text);
        const n = toNumber(text);
        if (live && n >= min && n <= max && n !== value) onCommit(n);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
      className={className}
      style={style}
    />
  );
}
