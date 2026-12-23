/**
 * Documents people download from the web app: CSV files that open well in Excel, and print-ready pages
 * that the browser saves as a PDF ("Save as PDF" in the print dialog). No PDF package is needed.
 */

/** One part of a document: a heading, then either label/value lines or a table. */
export interface DocSection {
  title: string;
  /** Label and value pairs, shown as two columns. */
  pairs?: [string, string | number | null | undefined][];
  /** A table: column names and rows. */
  head?: string[];
  rows?: (string | number | null | undefined)[][];
  /** Shown when the table has no rows. */
  empty?: string;
}

export interface Doc {
  title: string;
  subtitle?: string;
  sections: DocSection[];
}

const text = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

/** CSV cell: quoted, and safe to open in Excel (no formula injection). */
function cell(v: unknown) {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** The document as CSV: a title block, then each section with its heading, a blank line between sections. */
export function toCsv(doc: Doc) {
  const lines: unknown[][] = [[doc.title], ...(doc.subtitle ? [[doc.subtitle]] : []), []];
  for (const s of doc.sections) {
    lines.push([s.title.toUpperCase()]);
    for (const [k, v] of s.pairs ?? []) lines.push([k, text(v)]);
    if (s.head) {
      lines.push(s.head);
      if (!s.rows?.length) lines.push([s.empty ?? "None"]);
      for (const r of s.rows ?? []) lines.push(r.map((x) => (x === null || x === undefined ? "" : x)));
    }
    lines.push([]);
  }
  // BOM so Excel shows ₹ and Indian names correctly.
  return "﻿" + lines.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Save a text file in the browser. */
export function saveFile(name: string, body: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const esc = (v: unknown) => text(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The document as a styled A4 page (always light, for paper). */
export function toHtml(doc: Doc) {
  const made = new Date().toLocaleString("en-IN", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  const sections = doc.sections
    .map((s) => {
      const pairs = s.pairs?.length
        ? `<dl class="pairs">${s.pairs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`
        : "";
      const table = s.head
        ? s.rows?.length
          ? `<table><thead><tr>${s.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${s.rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>`
          : `<p class="empty">${esc(s.empty ?? "None")}</p>`
        : "";
      return `<section><h2>${esc(s.title)}</h2>${pairs}${table}</section>`;
    })
    .join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>
@page { size: A4; margin: 16mm 14mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Manrope, "Segoe UI", system-ui, sans-serif; color: #0b1426; font-size: 11pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
header { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; padding: 18px 20px; border-radius: 14px; background: #0b1426; color: #fff; }
header .brand { font-weight: 800; letter-spacing: .08em; font-size: 10pt; color: #c8f560; }
header h1 { margin: 4px 0 0; font-size: 19pt; }
header p { margin: 4px 0 0; color: #b8c2d6; font-size: 10pt; }
header .made { text-align: right; color: #b8c2d6; font-size: 9pt; }
section { margin-top: 18px; break-inside: avoid-page; }
h2 { margin: 0 0 8px; font-size: 12.5pt; padding-bottom: 5px; border-bottom: 2px solid #c8f560; }
dl.pairs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 18px; margin: 0; }
dl.pairs div { display: flex; justify-content: space-between; gap: 12px; padding: 7px 10px; border-radius: 8px; background: #f5f7fa; }
dt { color: #5a6578; font-weight: 600; } dd { margin: 0; font-weight: 800; text-align: right; }
table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
th { text-align: left; background: #eef1f5; padding: 6px 8px; font-weight: 800; }
td { padding: 6px 8px; border-bottom: 1px solid #e5e9f0; vertical-align: top; }
tr { break-inside: avoid; }
.empty { color: #5a6578; margin: 0; }
footer { margin-top: 24px; color: #5a6578; font-size: 8.5pt; text-align: center; }
</style></head><body>
<header><div><div class="brand">RYDO</div><h1>${esc(doc.title)}</h1>${doc.subtitle ? `<p>${esc(doc.subtitle)}</p>` : ""}</div><div class="made">Made ${esc(made)}</div></header>
${sections}
<footer>RYDO · carpool with your colleagues</footer>
</body></html>`;
}

/** Open the print dialog for the document, so it can be saved as a PDF. Uses a hidden frame: no pop-up. */
export function printDoc(doc: Doc) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const w = frame.contentWindow!;
  w.document.open();
  w.document.write(toHtml(doc));
  w.document.close();
  const done = () => setTimeout(() => frame.remove(), 1000);
  w.addEventListener("afterprint", done);
  setTimeout(() => {
    w.focus();
    w.print();
    // Some browsers do not fire afterprint for frames.
    setTimeout(done, 60_000);
  }, 250);
}
