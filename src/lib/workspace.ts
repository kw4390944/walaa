/** What owner_get_workspace answers, as far as the sign-in screens need it */
export interface Workspace {
  profile: {
    kind?: "owner" | "staff";
    role: string;
    access_expires_at: string | null;
    shop_name?: string | null;
    email?: string | null;
    phone_wa?: string | null;
  } | null;
  emailWaiting?: boolean;
}

type Row = Record<string, unknown>;

/** The list of cards after a change: new and changed ones first, as the server orders them, without the removed ones */
export function mergeRows(before: Row[], changed: Row[], gone: string[]): Row[] {
  const skip = new Set([...changed.map((r) => String(r.id)), ...gone]);
  return [...changed, ...before.filter((r) => !skip.has(String(r.id)))];
}
