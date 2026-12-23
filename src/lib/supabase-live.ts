import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isKnownCode } from "./error-text";
import { reportError } from "./report-error";
import { currentView, viewFetch } from "./shop-view";

let browserClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("YOUR_WALAA_PROJECT_REF"),
  );
}

/**
 * Watches every database call. A failed one that isn't one of our own answers
 * (ACCESS_REQUIRED and the like) is a real fault, so it is reported.
 */
const watchedFetch: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const view = currentView();
  const res = view ? await viewFetch(view, url, init) : await fetch(input, init);
  if (res.status >= 400) {
    const name = /\/rest\/v1\/rpc\/(\w+)/.exec(url)?.[1];
    if (name && name !== "public_report_error") {
      void res
        .clone()
        .json()
        .catch(() => ({}))
        .then((body: { message?: string; code?: string; hint?: string }) => {
          const message = String(body?.message ?? `HTTP ${res.status}`);
          // PGRST301-303: the sign-in expired; the app asks them to sign in again
          if (isKnownCode(message) || /^PGRST30\d$/.test(body?.code ?? "")) return;
          reportError(`${name}: ${message}`, { detail: `rpc ${name} · ${res.status} · ${body?.code ?? ""}` });
        });
    } else if (/\/auth\/v1\//.test(url) && res.status >= 500) {
      reportError(`auth: HTTP ${res.status}`, { detail: new URL(url).pathname });
    }
  }
  return res;
};

export function getBrowserSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!browserClient) {
    browserClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
        global: { fetch: watchedFetch },
      },
    );
  }
  return browserClient;
}
