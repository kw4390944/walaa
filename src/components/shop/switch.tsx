"use client";

import React from "react";

/** The one on/off switch of the dashboard: green is on, grey is off. */
export function Switch({
  on,
  label,
  onClick,
  testId,
  disabled,
}: {
  on: boolean;
  label: string;
  onClick: () => void;
  testId?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      style={{ backgroundColor: on ? "var(--positive)" : "var(--border-strong)" }}
      className="relative h-8 w-14 shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        className="absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all"
        style={{ insetInlineStart: on ? "calc(100% - 1.75rem)" : "0.25rem" }}
      />
    </button>
  );
}
