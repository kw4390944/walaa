/** What public_report_error() takes. */
export interface ErrorReport {
  p_source: "browser" | "server" | "push" | "db";
  p_area: string | null;
  p_message: string;
  p_detail: string | null;
  p_path: string | null;
}

export function errorText(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) {
    return { message: `${error.name}: ${error.message}`.slice(0, 1000), stack: String(error.stack ?? "") };
  }
  if (error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string") {
    return { message: (error as { message: string }).message, stack: "" };
  }
  return { message: typeof error === "string" ? error : "Unknown error", stack: "" };
}

/** Remove anything that could name or open somebody: emails, phones, tokens, ids, query strings. */
export function scrub(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/eyJ[\w-]+(?:\.[\w-]+){1,2}/g, "[token]")
    .replace(/\?[^\s)"']*/g, "")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]")
    .replace(/\+?[\d٠-٩][\d٠-٩ \-]{7,}[\d٠-٩]/g, "[number]")
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{20,}\b/gi, "[token]");
}

const NOISE = [
  /AbortError|aborted/i,
  /ResizeObserver loop/i,
  /^(TypeError: )?(Failed to fetch|Load failed|NetworkError|network error|The Internet connection appears|The network connection was lost|cancelled|fetch failed)/i,
  /NotAllowedError|Permission denied by user/i,
  /^(Error: )?Script error\.?$/i,
  /ChunkLoadError|Loading chunk|Importing a module script failed|error loading dynamically imported module|Loading CSS chunk/i,
  /NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK/,
];

/** Bad signal, a closed tab, a refused permission or somebody's browser extension: not our bugs. */
export function isNoise(message: string, stack = ""): boolean {
  return NOISE.some((r) => r.test(message)) || /(?:chrome|moz|safari-web)-extension:\/\//.test(stack);
}

/** Our database functions answer with codes like ACCESS_REQUIRED. Those are answers, not faults. */
export function isKnownCode(message: string): boolean {
  return /^[A-Z][A-Z0-9_]+$/.test(message.trim());
}
