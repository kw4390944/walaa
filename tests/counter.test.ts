import { describe, expect, it } from "vitest";
import { ScanGate, extractStampCode } from "../src/lib/scan-gate";
import { forName, stampWord } from "../src/lib/counter-text";

describe("ScanGate", () => {
  it("handles a code once while it is being saved", () => {
    const g = new ScanGate();
    expect(g.take("A", 0)).toBe(true);
    expect(g.take("A", 5000)).toBe(false);
    expect(g.take("B", 5000)).toBe(true);
  });
  it("reads the same code again 2 seconds after a mistake, without leaving the picture", () => {
    const g = new ScanGate();
    g.take("A", 0);
    g.settle("A", "failed", 100);
    expect(g.take("A", 1500)).toBe(false);
    expect(g.take("A", 2100)).toBe(true);
  });
  it("does not stamp twice when the phone stays in front of the camera", () => {
    const g = new ScanGate();
    g.take("A", 0);
    g.settle("A", "done", 300);
    for (let t = 400; t < 9000; t += 200) expect(g.take("A", t)).toBe(false);
    g.touch("A", 9500);
    expect(g.take("A", 10_000)).toBe(false);
    expect(g.take("A", 12_100)).toBe(true);
  });
});

describe("counter words", () => {
  it("reads codes from the card and from typing", () => {
    expect(extractStampCode("walaa:card:K74QXZ")).toBe("K74QXZ");
    expect(extractStampCode("k74-qxz")).toBe("K74QXZ");
    expect(extractStampCode("https://example.com")).toBeNull();
  });
  it("puts the name on the button", () => {
    expect(forName("مصطفى", "ar")).toBe("لمصطفى");
    expect(forName("الحاج سيد", "ar")).toBe("للحاج سيد");
    expect(forName("Mona", "ar")).toBe("لـ Mona");
    expect(forName("Mona", "en")).toBe("Mona");
  });
  it("counts stamps the way people say it", () => {
    expect([1, 2, 3, 10, 11].map((n) => stampWord(n, "ar"))).toEqual(["ختم", "ختمين", "3 أختام", "10 أختام", "11 ختم"]);
  });
});
