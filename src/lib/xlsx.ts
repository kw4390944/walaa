/** A small Excel file: one sheet, a bold first row. No library, so nothing extra to download. */
export type Cell = string | number | null;

const esc = (s: string) =>
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function column(i: number): string {
  return i < 26 ? String.fromCharCode(65 + i) : column(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26));
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Files side by side without compression, the way a zip holds them */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder();
  const parts: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let at = 0;
  const numbers = (list: [number, 2 | 4][]) => {
    const out = new DataView(new ArrayBuffer(list.reduce((n, [, size]) => n + size, 0)));
    let i = 0;
    for (const [value, size] of list) {
      if (size === 2) out.setUint16(i, value, true);
      else out.setUint32(i, value, true);
      i += size;
    }
    return new Uint8Array(out.buffer);
  };
  for (const [name, body] of files) {
    const n = text.encode(name);
    const data = text.encode(body);
    // version, UTF-8 names, stored, time, date (1 January 2026), checksum, sizes, name length, extra length
    const about: [number, 2 | 4][] = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x5c21, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [n.length, 2], [0, 2]];
    const head = numbers([[0x04034b50, 4], ...about]);
    index.push(numbers([[0x02014b50, 4], [20, 2], ...about, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), n);
    parts.push(head, n, data);
    at += head.length + n.length + data.length;
  }
  const size = index.reduce((n, p) => n + p.length, 0);
  const all = [...parts, ...index, numbers([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2]])];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of all) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}

export function makeXlsx(title: string, rows: Cell[][], rtl: boolean): Uint8Array<ArrayBuffer> {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const widths = (rows[0] ?? []).map((_, c) => Math.min(40, Math.max(10, ...rows.map((r) => String(r[c] ?? "").length + 3))));
  const sheet = rows
    .map((row, r) => {
      const cells = row.map((v, c) => {
        if (v === null || v === "") return "";
        const where = `r="${column(c)}${r + 1}"${r === 0 ? ' s="1"' : ""}`;
        return typeof v === "number" ? `<c ${where}><v>${v}</v></c>` : `<c ${where} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      });
      return `<row r="${r + 1}">${cells.join("")}</row>`;
    })
    .join("");
  return zip([
    [
      "[Content_Types].xml",
      `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`,
    ],
    ["_rels/.rels", `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    // Excel allows 31 characters in a sheet's name, and not these
    ["xl/workbook.xml", `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="${esc(title.replace(/[\\/?*[\]:]/g, " ").slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `${head}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    [
      "xl/worksheets/sheet1.xml",
      `${head}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"${rtl ? ' rightToLeft="1"' : ""}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${sheet}</sheetData></worksheet>`,
    ],
  ]);
}

export function downloadXlsx(fileName: string, title: string, rows: Cell[][], rtl: boolean) {
  const url = URL.createObjectURL(new Blob([makeXlsx(title, rows, rtl)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
