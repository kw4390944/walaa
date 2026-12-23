import { describe, expect, it } from "vitest";
import { SECTIONS, nextVisit, sourceOf } from "../src/lib/landing-visit";
import { personWord, placeText, postLink, pressText, shareText, sinceText } from "../src/lib/visitors-text";

const from = (o: Partial<Parameters<typeof sourceOf>[0]>) => sourceOf({ referrer: "", userAgent: "Mozilla/5.0", search: "", host: "tany.example", ...o });

describe("where a visitor came from", () => {
  it("knows the app they are inside", () => {
    expect(from({ userAgent: "Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/450.0]" })).toBe("facebook");
    expect(from({ userAgent: "Mozilla/5.0 (iPhone) Instagram 300.0", referrer: "https://l.facebook.com/" })).toBe("instagram");
    expect(from({ userAgent: "Mozilla/5.0 (Linux) musical_ly_2023" })).toBe("tiktok");
  });
  it("knows the page before", () => {
    expect(from({ referrer: "https://lm.facebook.com/l.php" })).toBe("facebook");
    expect(from({ referrer: "https://www.google.com.eg/" })).toBe("google");
    expect(from({ referrer: "android-app://com.google.android.googlequicksearchbox/" })).toBe("google");
    expect(from({ referrer: "https://t.co/abc" })).toBe("x");
    expect(from({ referrer: "https://notfacebook.com/" })).toBe("other");
    expect(from({ referrer: "https://tany.example/login" })).toBe("direct");
  });
  it("falls back on the marks in the address", () => {
    expect(from({ search: "?fbclid=1" })).toBe("facebook");
    expect(from({ search: "?fbclid=1&utm_source=ig" })).toBe("instagram");
    expect(from({ search: "?p=ab2cd" })).toBe("direct");
  });
});

describe("one visit or two", () => {
  let n = 0;
  const id = () => `id${++n}`;
  const first = nextVisit(null, { source: "facebook", link: "ab2cd" }, 0, id);
  it("goes on after a reload", () => {
    const again = nextVisit(first, { source: "direct", link: null }, 10 * 60_000, id);
    expect(again).toMatchObject({ visit: first.visit, visitor: first.visitor, source: "facebook", link: "ab2cd" });
  });
  it("is new after half an hour, for the same person", () => {
    const later = nextVisit(first, { source: "direct", link: null }, 31 * 60_000, id);
    expect(later.visitor).toBe(first.visitor);
    expect(later.visit).not.toBe(first.visit);
    expect(later.link).toBeNull();
  });
  it("is new when another post brought them", () => {
    expect(nextVisit(first, { source: "tiktok", link: "zz9yy" }, 1000, id)).toMatchObject({ visitor: first.visitor, link: "zz9yy", source: "tiktok" });
  });
});

describe("words on the visitors page", () => {
  it("names every section and press", () => {
    for (let i = 0; i < SECTIONS.length; i++) expect(placeText(i, true)).toBeTruthy();
    expect(new Set(SECTIONS.map((_, i) => placeText(i, true))).size).toBe(SECTIONS.length);
    expect(pressText("demo-car_wash", true)).toContain("مغسلة عربيات");
    expect(pressText("faq-1", false)).toBe("Does the customer need an app?");
    expect(pressText("faq-99", true)).toBeNull();
    expect(pressText("made-up", true)).toBeNull();
  });
  it("counts people and minutes", () => {
    expect([1, 2, 3, 11].map((n) => personWord(n, true))).toEqual(["واحد", "اتنين", "3 أشخاص", "11 شخص"]);
    expect(sinceText("2026-01-01T00:00:00Z", true, Date.parse("2026-01-01T00:02:30Z"))).toBe("من دقيقتين");
    expect([shareText(1, 420), shareText(0, 420), shareText(0, 0), shareText(1, 3)]).toEqual(["<1%", "0%", "0%", "33%"]);
    expect(postLink("https://x.example", "ab2cd")).toBe("https://x.example/?p=ab2cd");
  });
});
