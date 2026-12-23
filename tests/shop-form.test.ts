import { describe, expect, it } from "vitest";
import { onePagePdf } from "../src/lib/pdf";
import { doubleDayText, inBothLanguages, presetGifts } from "../src/lib/shop-form";
import { logoFrom } from "../src/lib/catalog";

describe("a name or gift in both languages", () => {
  it("follows when the other side is empty, the same, or a gift we chose", () => {
    expect(inBothLanguages("حصة", "ar", { ar: "", en: "" })).toEqual({ ar: "حصة", en: "حصة" });
    expect(inBothLanguages("نادي", "ar", { ar: "Gym", en: "Gym" })).toEqual({ ar: "نادي", en: "نادي" });
    expect(inBothLanguages("غسيل شعر", "ar", { ar: "حلاقة مجانية", en: "Free Haircut" }, presetGifts())).toEqual({ ar: "غسيل شعر", en: "غسيل شعر" });
  });
  it("keeps what the owner wrote in the other language", () => {
    expect(inBothLanguages("Shave", "en", { ar: "حلاقة دقن", en: "Beard" })).toEqual({ ar: "حلاقة دقن", en: "Shave" });
  });
});

describe("two-stamp day", () => {
  it("says today by Cairo's calendar", () => {
    // 22:30 UTC on Monday is already Tuesday in Cairo
    const night = new Date("2026-12-21T22:30:00Z");
    expect(doubleDayText(2, "ar", night)).toBe("النهارده الزيارة بختمين");
    expect(doubleDayText(1, "ar", night)).toBe("يوم الاتنين الزيارة بختمين");
  });
});

describe("logo", () => {
  it("is only ever a picture made by the app", () => {
    expect(logoFrom("data:image/webp;base64,AAAA")).toBe("data:image/webp;base64,AAAA");
    expect(logoFrom("https://x.eg/a.png")).toBeNull();
    expect(logoFrom("data:image/svg+xml;base64,AAAA")).toBeNull();
  });
});

describe("one-page PDF", () => {
  it("has one page of the right size, and its table points at the objects", () => {
    const pdf = onePagePdf(new Uint8Array([255, 216, 255, 217]), { w: 10, h: 14 }, { w: 210, h: 297 });
    const s = Buffer.from(pdf).toString("latin1");
    expect(s.match(/\/Type \/Page /g)).toHaveLength(1);
    expect(s).toContain("/MediaBox [0 0 595.28 841.89]");
    const table = [...s.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    table.forEach((at, i) => expect(s.slice(at, at + 7)).toBe(`${i + 1} 0 obj`));
    expect(s.slice(Number(/startxref\n(\d+)/.exec(s)![1])).startsWith("xref")).toBe(true);
  });
});
