/**
 * The admin looking at a shop's dashboard. While it is on, every call for the shop's data in this
 * tab goes through admin_view, which answers as that shop and can't change anything.
 * It counts only under /dashboard and only in this tab.
 */
export interface ShopView {
  ownerId: string;
  shopName: string;
}

const KEY = "walaa_shop_view";
export const VIEW_ONLY_EVENT = "walaa-view-only";

export function currentView(): ShopView | null {
  if (typeof window === "undefined" || !window.location.pathname.startsWith("/dashboard")) return null;
  try {
    const v = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as ShopView | null;
    return v?.ownerId ? v : null;
  } catch {
    return null;
  }
}

/** A full page load, so nothing of the admin's own data stays in memory */
export function openShopView(view: ShopView): void {
  window.sessionStorage.setItem(KEY, JSON.stringify(view));
  window.location.assign("/dashboard");
}

export function closeShopView(): void {
  const view = currentView();
  window.sessionStorage.removeItem(KEY);
  window.location.assign(view ? `/admin/shops/${view.ownerId}` : "/admin");
}

function refuse(): Response {
  window.dispatchEvent(new Event(VIEW_ONLY_EVENT));
  return new Response(JSON.stringify({ message: "VIEW_ONLY", code: "VIEW_ONLY" }), { status: 403, headers: { "content-type": "application/json" } });
}

/** `fetch` for the shop's data and for changes to accounts, as the view allows */
export async function viewFetch(view: ShopView, url: string, init: RequestInit | undefined): Promise<Response> {
  const method = (init?.method ?? "GET").toUpperCase();
  // The password box on the account page would change the admin's own password
  if (/\/auth\/v1\/(user|factors)/.test(url) && method !== "GET") return refuse();
  if (url.startsWith("/api/")) return refuse();
  const name = /\/rest\/v1\/rpc\/(owner_\w+)/.exec(url)?.[1];
  if (!name) return fetch(url, init);
  let args: unknown = {};
  try {
    args = JSON.parse(String(init?.body || "{}"));
  } catch {
    return refuse();
  }
  const res = await fetch(url.replace(name, "admin_view"), { ...init, body: JSON.stringify({ p_owner_id: view.ownerId, p_fn: name, p_args: args }) });
  if (res.status >= 400) {
    const body = (await res.clone().json().catch(() => null)) as { message?: string } | null;
    if (body?.message === "VIEW_ONLY") window.dispatchEvent(new Event(VIEW_ONLY_EVENT));
  }
  return res;
}
