import { errorText, isNoise, scrub, type ErrorReport } from "./error-text";

/**
 * Send one server error to our own list. For route handlers that catch an error and
 * answer 5xx; uncaught ones come through src/instrumentation.ts. Never throws.
 */
export async function reportServerError(
  error: unknown,
  extra: { source?: "server" | "push"; area?: string; path?: string; detail?: string } = {},
): Promise<void> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key || url.includes("YOUR_WALAA_PROJECT_REF")) return;
    const { message, stack } = errorText(error);
    if (isNoise(message, stack)) return;
    const body: ErrorReport = {
      p_source: extra.source ?? "server",
      p_area: extra.area ?? "system",
      p_message: scrub(message).slice(0, 500),
      p_detail: scrub([extra.detail, stack].filter(Boolean).join("\n")).slice(0, 4000) || null,
      p_path: extra.path ? extra.path.split("?")[0].slice(0, 200) : null,
    };
    await fetch(`${url}/rest/v1/rpc/public_report_error`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: key, authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
  } catch {
    // Reporting must never cause a second error
  }
}
