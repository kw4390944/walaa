import { areaOf } from "./lib/report-error";
import { reportServerError } from "./lib/report-error-server";

/** Next.js calls this for every error a page or route on the server didn't catch. */
export async function onRequestError(error: unknown, request: { path?: string }) {
  const path = (request?.path ?? "/").split("?")[0];
  await reportServerError(error, { path, area: path.startsWith("/api") ? "system" : areaOf(path) });
}
