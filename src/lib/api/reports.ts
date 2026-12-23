import type { DayNumbers } from "@/lib/types";
import { callRpc } from "./client";

export type ReportKind = "week" | "month";

export interface PeriodNumbers {
  /** One per customer per day */
  visits: number;
  newClients: number;
  /** Customers who had been in on an earlier day too */
  returned: number;
}

export interface Report {
  /** First and last day, YYYY-MM-DD in Cairo */
  from: string;
  to: string;
  now: PeriodNumbers;
  /** The period before; null when the shop is newer than that */
  before: PeriodNumbers | null;
  /** There is an earlier period to look at */
  more: boolean;
  staff: { id: string; name: string; owner: boolean; stamps: number }[];
  /** Visits by hour of the day (0-23, Cairo); hours without any are left out */
  hours: Record<string, number>;
}

/** A week (from Saturday) or a month, `back` periods ago, for the shop or one branch */
export function getReport(kind: ReportKind, back: number, branch: string | null) {
  return callRpc<Report>("owner_get_report", { p_kind: kind, p_back: back, p_branch: branch });
}

export function getBranchDay(branch: string) {
  return callRpc<{ today: DayNumbers; lastWeek: DayNumbers }>("owner_get_branch_day", { p_branch: branch });
}
