import { getBrowserSupabase } from "@/lib/supabase-live";

export type RpcResult<T> = { ok: true; data: T } | { ok: false; code: string; data?: Record<string, unknown> };

/**
 * Call a database function and get one shape back, whatever went wrong.
 * Functions that answer {ok: false, code} and ones that raise both end up as {ok: false, code}.
 */
export async function callRpc<T = Record<string, unknown>>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<RpcResult<T>> {
  const sb = getBrowserSupabase();
  if (!sb) return { ok: false, code: "DEMO" };
  try {
    const { data, error } = await sb.rpc(name, args);
    if (error) {
      const known = /^[A-Z][A-Z_]+$/.exec(error.message ?? "");
      return { ok: false, code: known ? known[0] : "NETWORK" };
    }
    if (data && typeof data === "object" && (data as { ok?: unknown }).ok === false) {
      return { ok: false, code: String((data as { code?: unknown }).code ?? "FAILED"), data: data as Record<string, unknown> };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, code: "NETWORK" };
  }
}
