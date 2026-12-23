import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeAgo, describeGap } from "../src/lib/time-format";

describe("how long ago", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T10:00:00+02:00"));
  });
  afterEach(() => vi.useRealTimers());

  it("counts Cairo days, not 24 hours", () => {
    expect(describeAgo("2026-12-23T00:10:00+02:00", "ar")).toBe("النهارده");
    expect(describeAgo("2026-12-22T23:50:00+02:00", "ar")).toBe("امبارح");
  });

  it("uses the right word for each number", () => {
    expect(describeAgo("2026-12-21T12:00:00+02:00", "ar")).toBe("من يومين");
    expect(describeAgo("2026-12-20T12:00:00+02:00", "ar")).toBe("من 3 أيام");
    expect(describeAgo("2026-12-11T12:00:00+02:00", "ar")).toBe("من 12 يوم");
    expect(describeAgo("2026-08-20T12:00:00+02:00", "ar")).toBe("من 4 شهور");
    expect(describeAgo("2026-12-20T12:00:00+02:00", "en")).toBe("3 days ago");
    expect(describeGap(17, "ar")).toBe("كل 17 يوم");
    expect(describeGap(2, "ar")).toBe("كل يومين");
  });
});
