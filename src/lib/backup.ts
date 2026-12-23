import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { del, get, list, put } from "@vercel/blob";
import { backupKey, copiesToDrop, sealBackup, type StoredCopy } from "@/lib/backup-file";
import { reportServerError } from "@/lib/report-error-server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

/**
 * Server only. A daily encrypted copy of the whole database, kept in a private file store that
 * is separate from the database. Off until BACKUP_KEY and the store are set up (README).
 */
interface Shelf {
  put(name: string, file: Buffer): Promise<void>;
  list(): Promise<StoredCopy[]>;
  get(name: string): Promise<ReadableStream | Buffer | null>;
  drop(names: string[]): Promise<void>;
}

const FOLDER = "backups/";

const blobShelf: Shelf = {
  put: async (name, file) => void (await put(name, file, { access: "private", contentType: "application/octet-stream", allowOverwrite: true })),
  list: async () => (await list({ prefix: FOLDER, limit: 1000 })).blobs,
  get: async (name) => {
    const res = await get(name, { access: "private", useCache: false });
    return res?.statusCode === 200 ? res.stream : null;
  },
  drop: async (names) => void (await del(names)),
};

/** BACKUP_DIR: a folder on this machine, for trying it out without the online store */
const folderShelf = (dir: string): Shelf => ({
  put: async (name, file) => {
    await mkdir(join(dir, FOLDER), { recursive: true });
    await writeFile(join(dir, name), file);
  },
  list: async () =>
    Promise.all(
      (await readdir(join(dir, FOLDER)).catch(() => [] as string[])).map(async (f) => {
        const s = await stat(join(dir, FOLDER, f));
        return { pathname: FOLDER + f, size: s.size, uploadedAt: s.mtime };
      }),
    ),
  get: (name) => readFile(join(dir, name)).catch(() => null),
  drop: async (names) => void (await Promise.all(names.map((n) => unlink(join(dir, n))))),
});

function shelf(): Shelf | null {
  if (process.env.BACKUP_DIR) return folderShelf(process.env.BACKUP_DIR);
  return process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN ? blobShelf : null;
}

export const backupIsOn = () => Boolean(shelf() && backupKey(process.env.BACKUP_KEY));

interface TablePlan {
  table: string;
  cols: string[];
  keys: string[];
}

interface Page {
  rows: string;
  n: number;
  after: unknown[] | null;
  more: boolean;
}

/** Makes today's copy if it is time for it. Safe to call often: the database says when. Never throws. */
export async function dailyBackup(): Promise<void> {
  const store = shelf();
  const key = backupKey(process.env.BACKUP_KEY);
  if (!store || !key || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  const db = createAdminSupabaseClient();
  const { data, error } = await db.rpc("service_backup_start");
  if (error) return reportServerError(error, { area: "system", detail: "service_backup_start" });
  if (!data) return;
  try {
    const at = new Date();
    const lines = [JSON.stringify({ tany: 1, at: at.toISOString(), code: process.env.VERCEL_GIT_COMMIT_SHA ?? null })];
    let rows = 0;
    for (const t of data as TablePlan[]) {
      let after: unknown[] | null = null;
      for (;;) {
        const { data: page, error: failed }: { data: Page | null; error: { message: string } | null } = await db.rpc("service_backup_page", { p_table: t.table, p_after: after });
        if (failed || !page) throw new Error(`${t.table}: ${failed?.message ?? "no answer"}`);
        // An empty table is written too, so a restored copy ends up with it empty
        lines.push(JSON.stringify({ table: t.table, cols: t.cols, n: page.n, rows: page.rows }));
        rows += page.n;
        if (!page.more) break;
        after = page.after;
      }
    }
    lines.push(JSON.stringify({ end: true, rows }));
    const file = sealBackup(lines, key);
    await store.put(`${FOLDER}tany-${at.toISOString().slice(0, 10)}.tanybackup`, file);
    const { error: notNoted } = await db.rpc("service_backup_done", { p_bytes: file.length, p_rows: rows });
    if (notNoted) throw new Error(`service_backup_done: ${notNoted.message}`);
    const old = copiesToDrop(await store.list(), at.getTime());
    if (old.length) await store.drop(old);
  } catch (err) {
    await db.rpc("service_backup_done", { p_bytes: 0, p_rows: 0, p_error: err instanceof Error ? err.message : "failed" });
    await reportServerError(err, { area: "system", detail: "daily backup" });
  }
}

/** The newest copy, still encrypted */
export async function newestBackup(): Promise<{ name: string; body: ReadableStream | Buffer } | null> {
  const store = shelf();
  if (!store) return null;
  const [newest] = (await store.list()).sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
  const body = newest && (await store.get(newest.pathname));
  return body ? { name: newest.pathname.slice(FOLDER.length), body } : null;
}
