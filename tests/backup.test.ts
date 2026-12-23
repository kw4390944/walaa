import { describe, expect, it } from "vitest";
import { backupKey, copiesToDrop, openBackup, sealBackup } from "../src/lib/backup-file";
import { mergeRows } from "../src/lib/workspace";

const key = backupKey("ab".repeat(32))!;

describe("a copy of the database", () => {
  it("opens with its key and with nothing else", () => {
    const lines = ['{"name":"محمد"}', '{"n":12345678901234567890}'];
    const file = sealBackup(lines, key);
    expect(openBackup(file, key)).toEqual(lines);
    expect(file.includes("محمد")).toBe(false);
    expect(() => openBackup(file, backupKey("cd".repeat(32))!)).toThrow();
    const broken = Buffer.from(file);
    broken[broken.length - 1] ^= 1;
    expect(() => openBackup(broken, key)).toThrow();
  });
  it("takes only a full key", () => {
    expect(backupKey(undefined)).toBeNull();
    expect(backupKey("abc")).toBeNull();
    expect(backupKey("zz".repeat(32))).toBeNull();
  });
  it("keeps 30 days, the newest 3 always, and never fills the store", () => {
    const now = Date.parse("2026-06-30T00:00:00Z");
    const copy = (days: number, size = 10) => ({ pathname: `d${days}`, size, uploadedAt: new Date(now - days * 86_400_000) });
    expect(copiesToDrop([copy(0), copy(1), copy(2), copy(29), copy(31)], now)).toEqual(["d31"]);
    expect(copiesToDrop([copy(40), copy(41), copy(42), copy(43)], now)).toEqual(["d43"]);
    expect(copiesToDrop([copy(0, 40), copy(1, 40), copy(2, 40), copy(3, 40)], now, 30, 100)).toEqual(["d3"]);
  });
});

describe("the list after a change", () => {
  it("puts what changed first and takes out what is gone", () => {
    const before = [{ id: "a", n: 1 }, { id: "b", n: 1 }, { id: "c", n: 1 }];
    expect(mergeRows(before, [{ id: "c", n: 2 }, { id: "d", n: 1 }], ["a"])).toEqual([{ id: "c", n: 2 }, { id: "d", n: 1 }, { id: "b", n: 1 }]);
  });
});
