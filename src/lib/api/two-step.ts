import { getBrowserSupabase } from "@/lib/supabase-live";
import { callRpc } from "./client";

export interface AdminMe {
  admin: boolean;
  /** An authenticator app is added */
  twoStep: boolean;
  /** ...and this sign-in hasn't given its code yet */
  needsCode: boolean;
}

type Done = { ok: true } | { ok: false; code: string };

export const getAdminMe = () => callRpc<AdminMe>("admin_me");

const problem = (error: { code?: string; status?: number }): Done => ({
  ok: false,
  code: error.status === 429 ? "TOO_MANY" : error.status === 422 || error.code === "mfa_verification_failed" || error.code === "mfa_challenge_expired" ? "BAD_CODE" : "NETWORK",
});

/** Starts adding an app. Ones left half-added before are cleared first. */
export async function startTwoStep(): Promise<{ ok: true; factorId: string; uri: string; secret: string } | { ok: false; code: string }> {
  const sb = getBrowserSupabase();
  if (!sb) return { ok: false, code: "NETWORK" };
  const { data: list, error: listError } = await sb.auth.mfa.listFactors();
  if (listError) return { ok: false, code: "NETWORK" };
  for (const f of list.all) if (f.status !== "verified") await sb.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Tany", issuer: "Tany" });
  if (error || !data) return { ok: false, code: "NETWORK" };
  return { ok: true, factorId: data.id, uri: data.totp.uri, secret: data.totp.secret };
}

/** The 6 digits. With no factor named, the added app's is used (signing in). */
export async function checkCode(code: string, factorId?: string): Promise<Done> {
  const sb = getBrowserSupabase();
  if (!sb) return { ok: false, code: "NETWORK" };
  let id = factorId;
  if (!id) {
    const { data, error } = await sb.auth.mfa.listFactors();
    if (error) return { ok: false, code: "NETWORK" };
    id = data.totp[0]?.id;
  }
  if (!id) return { ok: false, code: "NETWORK" };
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: id, code });
  return error ? problem(error) : { ok: true };
}

/** Turning it off asks for a code too, so an open screen left alone isn't enough. */
export async function stopTwoStep(code: string): Promise<Done> {
  const sb = getBrowserSupabase();
  if (!sb) return { ok: false, code: "NETWORK" };
  const checked = await checkCode(code);
  if (!checked.ok) return checked;
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) return { ok: false, code: "NETWORK" };
  for (const f of data.all) {
    const { error: failed } = await sb.auth.mfa.unenroll({ factorId: f.id });
    if (failed) return problem(failed);
  }
  await sb.auth.refreshSession();
  return { ok: true };
}
