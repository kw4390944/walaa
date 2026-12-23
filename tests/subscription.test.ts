import { describe, expect, it } from "vitest";
import { daysLeft, daysLeftLabel } from "../src/lib/subscription";

describe("subscription days", () => {
  // 2026-03-10 23:30 in Cairo
  const now = new Date("2026-03-10T21:30:00Z");

  it("counts Cairo calendar days, not 24-hour blocks", () => {
    expect(daysLeft("2026-03-10T21:45:00Z", now)).toBe(0);
    expect(daysLeft("2026-03-10T22:30:00Z", now)).toBe(1);
    expect(daysLeft("2026-03-17T10:00:00Z", now)).toBe(7);
  });

  it("says it the way people do", () => {
    expect(daysLeftLabel(0, "ar")).toBe("بيخلص النهارده");
    expect(daysLeftLabel(2, "ar")).toBe("باقي يومين");
    expect(daysLeftLabel(7, "ar")).toBe("باقي 7 أيام");
    expect(daysLeftLabel(23, "ar")).toBe("باقي 23 يوم");
    expect(daysLeftLabel(1, "en")).toBe("1 day left");
  });
});
