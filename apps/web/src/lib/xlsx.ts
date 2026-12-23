/**
 * Reads one sheet of an Excel (.xlsx) file in the browser, as rows of text, with no extra library.
 * An .xlsx file is a zip of XML files: we unzip it (the browser's own DecompressionStream), then read the sheet's XML.
 * Index 0 of the result is row 1 of the sheet; empty rows and cells are empty strings, so row numbers stay true.
 */

const MAX_ROWS = 5000;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files inside a zip, unpacked on demand. */
async function unzip(buf: ArrayBuffer): Promise<Map<string, () => Promise<string>>> {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  // The end-of-central-directory record sits in the last 64 KB.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("This does not look like an Excel (.xlsx) file.");
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const files = new Map<string, () => Promise<string>>();
  const text = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error("The Excel file is damaged.");
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = text.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    files.set(name, async () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = bytes.subarray(start, start + size);
      if (method === 0) return text.decode(raw);
      if (method === 8) return text.decode(await inflate(raw));
      throw new Error("The Excel file uses a packing RYDO cannot read. Save it again in Excel, or as CSV.");
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const textOf = (el: Element) => Array.from(el.getElementsByTagName("t")).map((t) => t.textContent ?? "").join("");

/** "C12" → column 2 (0-based), row 11 (0-based). */
function cellRef(ref: string): [number, number] {
  const m = /^([A-Z]+)(\d+)$/.exec(ref) ?? ["", "A", "1"];
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return [col - 1, Number(m[2]) - 1];
}

/** Reads the sheet called `prefer` (any case) if there is one, otherwise the first sheet. */
export async function readXlsx(buf: ArrayBuffer, prefer?: string): Promise<{ sheet: string; rows: string[][] }> {
  const files = await unzip(buf);
  const get = async (name: string) => {
    const f = files.get(name);
    if (!f) throw new Error("This Excel file has no sheet RYDO can read.");
    return f();
  };
  const book = xml(await get("xl/workbook.xml"));
  const sheets = Array.from(book.getElementsByTagName("sheet")).map((s) => ({ name: s.getAttribute("name") ?? "", rid: s.getAttribute("r:id") ?? "" }));
  if (!sheets.length) throw new Error("This Excel file has no sheets.");
  const pick = sheets.find((s) => prefer && s.name.toLowerCase() === prefer.toLowerCase()) ?? sheets[0];
  const rels = xml(await get("xl/_rels/workbook.xml.rels"));
  const target = Array.from(rels.getElementsByTagName("Relationship")).find((r) => r.getAttribute("Id") === pick.rid)?.getAttribute("Target") ?? "";
  const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;

  const shared = files.has("xl/sharedStrings.xml") ? Array.from(xml(await get("xl/sharedStrings.xml")).getElementsByTagName("si")).map(textOf) : [];
  const doc = xml(await get(path));
  const rows: string[][] = [];
  for (const row of Array.from(doc.getElementsByTagName("row"))) {
    for (const c of Array.from(row.getElementsByTagName("c"))) {
      const [col, r] = cellRef(c.getAttribute("r") ?? "");
      if (r >= MAX_ROWS) throw new Error(`The sheet has more than ${MAX_ROWS} rows. Split it into smaller files.`);
      const type = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      const value = type === "s" ? (shared[Number(v)] ?? "") : type === "inlineStr" ? textOf(c) : type === "b" ? (v === "1" ? "TRUE" : "FALSE") : /^-?[\d.]+E[+-]?\d+$/i.test(v) ? String(Number(v)) : v; // 9.87E+9 → 9870000000
      while (rows.length <= r) rows.push([]);
      const line = rows[r];
      while (line.length < col) line.push("");
      line[col] = value;
    }
  }
  return { sheet: pick.name, rows: rows.map((r) => Array.from(r, (x) => x ?? "")) };
}
