// Turns a daily copy into SQL that puts everything back into a database.
//   BACKUP_KEY=... node scripts/open-backup.mjs tany-2026-01-31.tanybackup > restore.sql
//   psql "<address of a NEW database that has all the migrations>" -v ON_ERROR_STOP=1 -f restore.sql
// restore.sql holds real customer data: delete it afterwards and never commit it.
// It stops by itself in a database that already has stamps, unless --replace is given.
import { createDecipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const [path, flag] = process.argv.slice(2);
const key = process.env.BACKUP_KEY ?? "";
if (!path || !/^[0-9a-f]{64}$/i.test(key)) {
  console.error("Usage: BACKUP_KEY=<64 hex characters> node scripts/open-backup.mjs <file> [--replace] > restore.sql");
  process.exit(1);
}
const file = readFileSync(path);
if (file.subarray(0, 8).toString() !== "TANYBK1\n") throw new Error("This is not a Tany backup");
const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), file.subarray(8, 20));
decipher.setAuthTag(file.subarray(20, 36));
let plain;
try {
  plain = Buffer.concat([decipher.update(file.subarray(36)), decipher.final()]);
} catch {
  throw new Error("Wrong key, or the file is damaged");
}
const lines = gunzipSync(plain).toString("utf8").split("\n").map((l) => JSON.parse(l));
const [head, ...rest] = lines;
const end = rest.pop();
const total = rest.reduce((n, p) => n + p.n, 0);
if (!end?.end || end.rows !== total) throw new Error("The copy is not complete");

const id = (s) => `"${s.replaceAll('"', '""')}"`;
const table = (t) => t.split(".").map(id).join(".");
const out = (s) => process.stdout.write(s + "\n");
const names = [...new Set(rest.map((p) => p.table))];

out(`-- Tany copy of ${head.at}, code ${head.code ?? "unknown"}, ${total} rows`);
out("BEGIN;");
if (flag !== "--replace")
  out(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.stamp_transactions) THEN RAISE EXCEPTION 'This database already has stamps. Nothing was changed.'; END IF; END $$;`);
// Triggers would make shops, alerts and times of their own
out("SET LOCAL session_replication_role = replica;");
for (const t of names) out(`DELETE FROM ${table(t)};`);
for (const p of rest) {
  if (!p.n) continue;
  let tag = "$tany$";
  for (let i = 0; p.rows.includes(tag); i++) tag = `$tany${i}$`;
  const cols = p.cols.map(id).join(", ");
  out(`INSERT INTO ${table(p.table)} (${cols}) OVERRIDING SYSTEM VALUE SELECT ${cols} FROM jsonb_populate_recordset(NULL::${table(p.table)}, ${tag}${p.rows}${tag}::jsonb);`);
}
out("COMMIT;");
console.error(`${total} rows in ${names.length} tables, from ${head.at}`);
