import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * How a copy of the database is written: one line of JSON per page of rows, gzipped, then
 * encrypted with AES-256-GCM. scripts/open-backup.mjs reads the same format on its own.
 */
const MAGIC = Buffer.from("TANYBK1\n");

/** BACKUP_KEY is 64 hex characters (openssl rand -hex 32). null when it is missing or wrong. */
export function backupKey(hex: string | undefined): Buffer | null {
  return hex && /^[0-9a-f]{64}$/i.test(hex) ? Buffer.from(hex, "hex") : null;
}

export function sealBackup(lines: string[], key: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(gzipSync(lines.join("\n"), { level: 9 })), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

/** Throws when the key is wrong or a single byte was changed */
export function openBackup(file: Buffer, key: Buffer): string[] {
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("NOT_A_BACKUP");
  const at = MAGIC.length;
  const decipher = createDecipheriv("aes-256-gcm", key, file.subarray(at, at + 12));
  decipher.setAuthTag(file.subarray(at + 12, at + 28));
  return gunzipSync(Buffer.concat([decipher.update(file.subarray(at + 28)), decipher.final()])).toString("utf8").split("\n");
}

const DAY = 86_400_000;

export interface StoredCopy {
  pathname: string;
  size: number;
  uploadedAt: Date;
}

/**
 * Which copies to throw away: older than 30 days, then the oldest while all of them together
 * pass the limit (the free storage locks when it is full). The newest 3 always stay.
 */
export function copiesToDrop(copies: StoredCopy[], now: number, keepDays = 30, maxBytes = 700 * 1024 * 1024): string[] {
  const newest = [...copies].sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
  let total = 0;
  return newest
    .filter((c, i) => {
      total += c.size;
      return i >= 3 && (now - c.uploadedAt.getTime() > keepDays * DAY || total > maxBytes);
    })
    .map((c) => c.pathname);
}
