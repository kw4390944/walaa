import { describe, expect, it } from "vitest";
import { cardSteps } from "../src/lib/card-moments";
import { stampsLeft, visitsLeft } from "../src/lib/catalog";
import { linkFrom } from "../src/lib/domain";
import type { Business, LoyaltyCardRecord } from "../src/lib/types";

const shop = { stampsRequired: 5, stampMode: "visit" } as Business;
const points = {
  stampsRequired: 5,
  stampMode: "service",
  gifts: [
    { id: "a", title: "Tea", cost: 4 },
    { id: "b", title: "Cake", cost: 9 },
  ],
} as Business;
const card = (currentStamps: number, rewardsAvailable = 0, totalVisits = 1, stampsRequired = 5) =>
  ({ id: "c", currentStamps, rewardsAvailable, totalVisits, stampsRequired }) as LoyaltyCardRecord;

describe("cardSteps", () => {
  it("lands only the new stamps", () => {
    expect(cardSteps(card(2), card(3, 0, 2), shop)).toEqual([{ stamps: 3, required: 5, ready: false, from: 2 }]);
  });
  it("fills the card before turning it over", () => {
    expect(cardSteps(card(4), card(0, 1, 2), shop)).toEqual([
      { stamps: 5, required: 5, ready: false, from: 4 },
      { stamps: 0, required: 5, ready: true, celebrate: true },
    ]);
  });
  it("fills the number of places the card started with", () => {
    expect(cardSteps(card(5, 0, 5, 6), card(0, 1, 6, 8), shop)[0]).toMatchObject({ stamps: 6, required: 6, from: 5 });
  });
  it("stays yellow when a second gift comes", () => {
    expect(cardSteps(card(4, 1), card(0, 2, 2), shop)).toEqual([
      { stamps: 0, required: 5, ready: true, from: 0, celebrate: true },
    ]);
  });
  it("turns back quietly when the gift is taken or a stamp is undone", () => {
    expect(cardSteps(card(0, 1), card(0, 0), shop)).toEqual([{ stamps: 0, required: 5, ready: false }]);
    expect(cardSteps(card(3), card(2, 0, 0), shop)).toEqual([{ stamps: 2, required: 5, ready: false }]);
    expect(cardSteps(card(0, 0), card(0, 1), shop)).toEqual([{ stamps: 0, required: 5, ready: true }]);
  });
  it("counts gifts by balance when each service earns its own stamps", () => {
    expect(cardSteps(card(2), card(5, 0, 2), points)).toEqual([
      { stamps: 5, required: 5, ready: false, from: 2 },
      { stamps: 5, required: 5, ready: true, celebrate: true },
    ]);
    expect(cardSteps(card(5), card(6, 0, 2), points)).toEqual([
      { stamps: 6, required: 5, ready: true, from: 5, celebrate: false },
    ]);
  });
});

describe("words and links", () => {
  it("counts in Arabic the way people say it", () => {
    expect([1, 2, 5, 11].map((n) => visitsLeft(n, "ar"))).toEqual(["باقي زيارة واحدة", "باقي زيارتين", "باقي 5 زيارات", "باقي 11 زيارة"]);
    expect(stampsLeft(1, "ar")).toBe("باقي ختم واحد");
  });
  it("finds the link in what was pasted", () => {
    expect(linkFrom("صالون الأناقة https://maps.app.goo.gl/abc ")).toBe("https://maps.app.goo.gl/abc");
    expect(linkFrom("maps.app.goo.gl/abc")).toBe("https://maps.app.goo.gl/abc");
    expect(linkFrom("المعادي")).toBe("المعادي");
    expect(linkFrom("  ")).toBe("");
  });
});
