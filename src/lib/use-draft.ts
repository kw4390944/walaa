"use client";

import { useState } from "react";

/**
 * What the owner is changing, on top of what is saved. Nothing is written until they save,
 * and a refresh of the saved values doesn't wipe what they typed.
 */
export function useDraft<T extends object>(saved: T) {
  const [changes, setChanges] = useState<Partial<T>>({});
  const changed = Object.fromEntries(
    Object.entries(changes).filter(([k, v]) => v !== saved[k as keyof T]),
  ) as Partial<T>;
  return {
    draft: { ...saved, ...changes } as T,
    /** Only what differs from the saved values */
    changed,
    dirty: Object.keys(changed).length > 0,
    set: (patch: Partial<T>) => setChanges((c) => ({ ...c, ...patch })),
    reset: () => setChanges({}),
  };
}
