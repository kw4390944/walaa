import { describe, expect, it } from "vitest";
import { addDays, followDay, isDue, readCode, shopCount } from "../src/lib/admin-text";

describe("follow-up days", () => {
  it("says the day the way people do", () => {
    expect(followDay("2027-01-10", true, "2027-01-10")).toBe("النهارده");
    expect(followDay("2027-01-11", true, "2027-01-10")).toBe("بكره");
    expect(followDay("2027-01-09", true, "2027-01-10")).toBe("كان امبارح");
    expect(followDay("2027-01-07", true, "2027-01-10")).toBe("فات عليه 3 أيام");
    expect(followDay("2027-01-14", false, "2027-01-10")).toContain("14 January");
  });
  it("moves over the end of a month and the clock change", () => {
    expect(addDays("2027-01-31", 1)).toBe("2027-02-01");
    expect(addDays("2027-04-29", 1)).toBe("2027-04-30");
  });
  it("is due from that day on", () => {
    expect(isDue({ followUpOn: "2027-01-10" }, "2027-01-10")).toBe(true);
    expect(isDue({ followUpOn: "2027-01-11" }, "2027-01-10")).toBe(false);
    expect(isDue({ followUpOn: null }, "2027-01-10")).toBe(false);
  });
});

it("reads a code typed any way", () => {
  expect(readCode("١٢٣ 456")).toBe("123456");
  expect(readCode("12-34-56-78")).toBe("123456");
});

it("counts shops", () => {
  expect([1, 2, 5, 20].map((n) => shopCount(n, true))).toEqual(["محل واحد", "محلين", "5 محلات", "20 محل"]);
});
