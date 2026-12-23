import { callRpc } from "./client";
import type { Source } from "@/lib/landing-visit";

/** Someone whose landing page is open right now */
export interface LiveVisitor {
  id: string;
  source: Source;
  /** The post or ad that brought them */
  link: string | null;
  section: number;
  since: string;
  whatsapp: boolean;
}

export interface VisitorsNow {
  now: LiveVisitor[];
  today: number;
}

/** All in people, not in visits */
export interface VisitorStats {
  before: number;
  steps: { entered: number; scrolled: number; price: number; whatsapp: number; signup: number };
  stopped: { section: number; people: number }[];
  sources: { source: Source; people: number; whatsapp: number }[];
  clicks: { key: string; people: number }[];
  hours: Record<string, number>;
  days: { day: string; people: number }[];
}

export interface PostLink {
  id: string;
  code: string;
  name: string;
  createdAt: string;
  people: number;
  whatsapp: number;
  signups: number;
}

export const getVisitorsNow = () => callRpc<VisitorsNow>("admin_get_visitors_now");
export const getVisitors = (days: number) => callRpc<VisitorStats>("admin_get_visitors", { p_days: days });
export const getLinks = () => callRpc<PostLink[]>("admin_get_links");
export const addLink = (name: string) => callRpc<{ id: string; code: string }>("admin_add_link", { p_name: name });
export const removeLink = (id: string, removed: boolean) => callRpc("admin_remove_link", { p_id: id, p_removed: removed });
