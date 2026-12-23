import { describe, expect, it } from "vitest";
import { busiestHour, hourBars } from "../src/lib/report-hours";

describe("busy hours", () => {
  it("draws nothing without visits", () => {
    expect(hourBars({})).toEqual([]);
    expect(busiestHour([])).toBeNull();
  });
  it("keeps hours after midnight at the end of the day", () => {
    const bars = hourBars({ "18": 3, "23": 5, "1": 2 });
    expect(bars.map((b) => b.hour)).toEqual([18, 19, 20, 21, 22, 23, 0, 1]);
    expect(busiestHour(bars)?.hour).toBe(23);
  });
  it("widens a single hour, also at the ends of the day", () => {
    for (const h of ["5", "13", "4"]) {
      const bars = hourBars({ [h]: 1 });
      expect(bars).toHaveLength(8);
      expect(bars.filter((b) => b.visits)).toEqual([{ hour: Number(h), visits: 1 }]);
    }
  });
});
