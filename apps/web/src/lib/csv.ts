import { IMPORT_COLUMNS, IMPORT_HEADER_ALIASES, type ImportColumn, type ImportRow } from "@rydo/shared";

/** Splits CSV text into rows of cells. Handles quotes ("a, b"), doubled quotes, line breaks inside quotes, and ; or tab separators (Excel in some regions). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t"].reduce((best, s) => (first.split(s).length > first.split(best).length ? s : best), ",");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const key = (h: string) => h.toLowerCase().replace(/[\s._\-()*]/g, "");
const HEADERS: Record<string, ImportColumn> = { ...IMPORT_HEADER_ALIASES, ...Object.fromEntries(IMPORT_COLUMNS.map((c) => [key(c.header), c.key])) };

/**
 * Reads an employee table (from a CSV file or an Excel sheet) into rows for the import API. `lines` gives each row's
 * line number in the file (blank lines are left out, so the numbers can jump). Throws a plain-English message when the
 * file cannot be used.
 */
export function readEmployeeTable(all: string[][]): { rows: ImportRow[]; lines: number[]; unknown: string[] } {
  const head = all[0];
  if (!head || head.every((h) => !h.trim())) throw new Error("The file is empty.");
  const cols = head.map((h) => HEADERS[key(h)] ?? null);
  if (!cols.includes("name") || !cols.includes("email")) throw new Error('The first line must name the columns, with at least "Name" and "Work email". Download the template to see the layout.');
  const rows: ImportRow[] = [];
  const lines: number[] = [];
  all.slice(1).forEach((cells, i) => {
    if (cells.every((c) => !c?.trim())) return;
    const r: ImportRow = {};
    cols.forEach((c, j) => { if (c && cells[j]?.trim()) r[c] = cells[j].trim(); });
    rows.push(r);
    lines.push(i + 2);
  });
  if (!rows.length) throw new Error("The file has column names but no people under them.");
  return { rows, lines, unknown: head.filter((h, j) => h.trim() && !cols[j]) };
}

/** Reads a CSV file's text. */
export const readEmployeeFile = (text: string) => readEmployeeTable(parseCsv(text));

/** The template: column names and two example people. */
export function employeeTemplate(domain: string, roles: readonly string[]): string {
  const cell = (v: string) => (/[",;\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const ex = [
    { name: "Rahul Sharma", email: `rahul@${domain}`, employeeId: "EMP1023", team: "Engineering", designation: "Software Engineer", office: "", phone: "9876543210", managerName: "Anita Rao", managerEmail: `anita@${domain}`, role: roles[0] ?? "employee" },
    { name: "Meera Iyer", email: `meera@${domain}`, employeeId: "EMP1188", team: "Sales", designation: "Sales Manager", office: "", phone: "", managerName: "", managerEmail: "", role: roles.includes("support") ? "support" : (roles[0] ?? "employee") },
  ];
  return [IMPORT_COLUMNS.map((c) => c.header).join(","), ...ex.map((r) => IMPORT_COLUMNS.map((c) => cell(r[c.key])).join(","))].join("\r\n") + "\r\n";
}
