import { errorText, isNoise, scrub, type ErrorReport } from "./error-text";

export type { ErrorReport };

/** Which part of the app a page belongs to, for the error list in the control room. */
export function areaOf(path: string): string {
  if (path.startsWith("/admin")) return "admin";
  if (path.startsWith("/dashboard/stamp") || path.startsWith("/staff")) return "staff";
  if (path.startsWith("/dashboard")) return "owner";
  if (path.startsWith("/card") || path.startsWith("/join") || path.startsWith("/cards")) return "customer";
  if (path === "/" || path.startsWith("/start")) return "landing";
  return "system";
}

const MAX_PER_PAGE = 8;
const seen = new Set<string>();

/**
 * Send one browser error to our own list (app_errors). Never throws and never blocks:
 * the same error is sent once per page load, and phone numbers, links' secrets and
 * emails are removed here and again in the database.
 */
export function reportError(error: unknown, extra: { area?: string; detail?: string } = {}): void {
  try {
    if (typeof window === "undefined") return;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key || url.includes("YOUR_WALAA_PROJECT_REF")) return;

    const { message, stack } = errorText(error);
    if (isNoise(message, stack) || navigator.onLine === false) return;
    const path = window.location.pathname;
    const id = `${message}|${path}`;
    if (seen.has(id) || seen.size >= MAX_PER_PAGE) return;
    seen.add(id);

    let token = key;
    try {
      // The signed-in person's token tells the database which shop this happened in
      const ref = new URL(url).hostname.split(".")[0];
      const saved = JSON.parse(window.localStorage.getItem(`sb-${ref}-auth-token`) ?? "null") as {
        access_token?: string;
        expires_at?: number;
      } | null;
      if (saved?.access_token && (saved.expires_at ?? 0) * 1000 > Date.now()) token = saved.access_token;
    } catch {
      // No saved sign-in: send it without one
    }

    const body: ErrorReport = {
      p_source: "browser",
      p_area: extra.area ?? areaOf(path),
      p_message: scrub(message).slice(0, 500),
      p_detail: scrub([extra.detail, stack, navigator.userAgent].filter(Boolean).join("\n")).slice(0, 4000),
      p_path: path.slice(0, 200),
    };
    void fetch(`${url}/rest/v1/rpc/public_report_error`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: key, authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Reporting must never cause a second error
  }
}
