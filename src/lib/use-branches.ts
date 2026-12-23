"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { listBranches } from "@/lib/api/branches";
import { useAppState } from "@/lib/design-context";
import type { Branch } from "@/lib/types";

interface State {
  /** Whose branches these are: shop and person */
  key: string;
  /** null until they are known */
  branches: Branch[] | null;
  /** Where this person's stamps count */
  mine: string | null;
  /** The branch whose numbers are on screen; null is the whole shop */
  view: string | null;
  failed: boolean;
}

const EMPTY: State = { key: "", branches: null, mine: null, view: null, failed: false };
let state = EMPTY;
const listeners = new Set<() => void>();
function put(patch: Partial<State>) {
  const next = { ...state, ...patch };
  if (next.view && next.branches && !next.branches.some((b) => b.id === next.view)) next.view = null;
  state = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** The shop's branches, shared by every page so a choice made on one holds on the next. */
export function useBranches() {
  const { activeBusiness, viewer, isLiveSupabase } = useAppState();
  const key = `${activeBusiness.id}:${viewer.kind}:${viewer.name}`;
  const all = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  const now = all.key === key ? all : EMPTY;

  const load = useCallback(async () => {
    if (!isLiveSupabase) return;
    if (state.key !== key) put({ ...EMPTY, key });
    const res = await listBranches();
    if (state.key !== key) return;
    if (res.ok) put({ branches: res.data.branches, mine: res.data.mine, failed: false });
    else put({ failed: true });
  }, [isLiveSupabase, key]);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    branches: now.branches ?? [],
    ready: now.branches !== null,
    failed: now.failed && now.branches === null,
    mine: now.mine,
    view: now.view,
    reload: load,
    setView: (view: string | null) => put({ view }),
    setMine: (mine: string) => put({ mine }),
    setBranches: (branches: Branch[]) => put({ branches }),
  };
}
