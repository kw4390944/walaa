import { describe, expect, it } from "vitest";
import { lengthOf, matchesSearch, needsFollowUp, newEnd, readAmount, receiptText, waLink } from "../src/lib/admin-text";
import type { AdminShop, Payment } from "../src/lib/api/admin";
import { makeXlsx } from "../src/lib/xlsx";

const shop = (o: Partial<AdminShop> = {}) =>
  ({ shopName: "صالون الأناقة", ownerName: "أحمد", email: "a@x.eg", phoneWa: "+201012345678", status: "ending", stage: "subscribed", snoozedUntil: null, accessExpiresAt: null, suspendedSeconds: 0, ...o }) as AdminShop;

describe("renewal end date", () => {
  const now = new Date("2027-01-10T10:00:00Z");
  it("adds to what is left, and keeps the day inside a short month", () => {
    expect(newEnd(shop({ status: "active", accessExpiresAt: "2027-01-31T20:00:00Z" }), 1, 0, now).toISOString()).toBe("2027-02-28T20:00:00.000Z");
    expect(newEnd(shop({ status: "active", accessExpiresAt: "2027-01-31T20:00:00Z" }), 12, 0, now).toISOString()).toBe("2028-01-31T20:00:00.000Z");
  });
  it("starts from now for an ended shop, and gives a stopped one its days back", () => {
    expect(newEnd(shop({ status: "expired", accessExpiresAt: "2026-12-01T00:00:00Z" }), 0, 7, now).toISOString()).toBe("2027-01-17T10:00:00.000Z");
    expect(newEnd(shop({ status: "suspended", accessExpiresAt: "2027-01-09T00:00:00Z", suspendedSeconds: 5 * 86400 }), 1, 0, now).toISOString()).toBe("2027-02-15T10:00:00.000Z");
  });
});

describe("words and numbers", () => {
  it("says a length the way people do", () => {
    expect([28, 30, 31, 59, 92, 181, 365, 7, 14, 45].map((d) => lengthOf(d, true))).toEqual(["شهر", "شهر", "شهر", "شهرين", "3 شهور", "6 شهور", "سنة", "7 أيام", "14 يوم", "45 يوم"]);
  });
  it("reads amounts typed in Arabic or English, and nothing else", () => {
    expect(["350", "٣٥٠", "1,200", "99.5", "٩٩٫٥"].map(readAmount)).toEqual([350, 350, 1200, 99.5, 99.5]);
    expect(["", "0", "-5", "abc", "12.345", "9999999"].map(readAmount)).toEqual([null, null, null, null, null, null]);
  });
  it("finds a shop by name or number however it is typed", () => {
    expect(["الاناقه", "احمد", "0101234", "٠١٠١٢٣٤", "+20 101 234", "345678"].map((q) => matchesSearch(shop(), q))).toEqual([true, true, true, true, true, true]);
    expect(["كافيه", "0111", "999"].map((q) => matchesSearch(shop(), q))).toEqual([false, false, false]);
  });
  it("opens WhatsApp with the country code", () => {
    expect(waLink("01012345678", "x")).toBe("https://wa.me/201012345678?text=x");
    expect(waLink("+201012345678", "x")).toBe("https://wa.me/201012345678?text=x");
  });
});

describe("follow-up list", () => {
  it("leaves out who was called, who is not staying and who is fine", () => {
    expect(needsFollowUp(shop(), "2027-01-10")).toBe(true);
    expect(needsFollowUp(shop({ snoozedUntil: "2027-01-13" }), "2027-01-10")).toBe(false);
    expect(needsFollowUp(shop({ snoozedUntil: "2027-01-13" }), "2027-01-13")).toBe(true);
    expect(needsFollowUp(shop({ stage: "not_interested" }), "2027-01-10")).toBe(false);
    expect(needsFollowUp(shop({ status: "active" }), "2027-01-10")).toBe(false);
  });
});

describe("receipt message", () => {
  const p = { shopName: "الركن", status: "paid", amount: 350, method: "instapay", ref: "77", days: 31, expiresAt: "2027-02-10T10:00:00Z" } as Payment;
  it("has the shop, the amount and the time", () => {
    const text = receiptText(p, true);
    for (const part of ["الركن", "350 جنيه", "InstaPay", "77", "شهر", "10 فبراير 2027"]) expect(text).toContain(part);
  });
  it("says nothing about money for a free one", () => expect(receiptText({ ...p, status: "free", amount: 0 }, true)).not.toMatch(/المبلغ|جنيه|العملية/));
});

describe("excel file", () => {
  it("is a zip that holds the rows, with text kept as text", () => {
    const file = makeXlsx("محلات: [1]", [["الاسم", "رقم"], ["A & <B>", "01012345678"], [null, 5]], true);
    const text = new TextDecoder().decode(file);
    expect(text.startsWith("PK")).toBe(true);
    expect(text).toContain("A &amp; &lt;B&gt;");
    expect(text).toContain('t="inlineStr"><is><t xml:space="preserve">01012345678');
    expect(text).toContain('<c r="B3"><v>5</v></c>');
    expect(text).toContain('rightToLeft="1"');
  });
});
