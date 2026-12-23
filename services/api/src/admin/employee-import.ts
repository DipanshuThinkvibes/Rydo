import ExcelJS from 'exceljs';
import { EMPLOYEE_IMPORT_COLUMNS, EMPLOYEE_IMPORT_MAX_ROWS, type EmployeeImportKey } from '@rydo/shared';
import { AppError } from '../common/app-error';

/** A spreadsheet as plain text cells: the header row, then the data rows. */
export interface Sheet {
  header: string[];
  rows: string[][];
}

/** Reads a CSV (comma, semicolon or tab; quotes allowed) or an Excel .xlsx file. Old .xls files are refused with a hint. */
export async function readSheet(file: { originalname: string; buffer: Buffer }): Promise<Sheet> {
  const name = file.originalname.toLowerCase();
  let table: string[][];
  if (name.endsWith('.xlsx')) table = await readXlsx(file.buffer);
  else if (name.endsWith('.csv') || name.endsWith('.txt')) table = readCsv(file.buffer.toString('utf8'));
  else if (name.endsWith('.xls')) throw new AppError('VALIDATION_ERROR', 'Old Excel (.xls) files are not supported. In Excel choose File → Save As → .xlsx or .csv.', 400, { file: '.xlsx or .csv' });
  else throw new AppError('VALIDATION_ERROR', 'Upload a .csv or .xlsx file.', 400, { file: '.xlsx or .csv' });
  const rows = table.filter((r) => r.some((c) => c.trim() !== ''));
  if (rows.length < 2) throw new AppError('VALIDATION_ERROR', 'The file has no employees. Put the column names in the first row and one employee per row below.', 400, { file: 'No rows' });
  if (rows.length - 1 > EMPLOYEE_IMPORT_MAX_ROWS) throw new AppError('VALIDATION_ERROR', `Up to ${EMPLOYEE_IMPORT_MAX_ROWS} employees per file. Split it into smaller files.`, 400, { file: 'Too many rows' });
  return { header: rows[0], rows: rows.slice(1) };
}

/** Which column of the file holds each field (by header name). */
export function mapColumns(header: string[]): Partial<Record<EmployeeImportKey, number>> {
  const norm = (s: string) => s.toLowerCase().replace(/[_*:.]/g, ' ').replace(/\s+/g, ' ').trim();
  const found: Partial<Record<EmployeeImportKey, number>> = {};
  header.forEach((h, i) => {
    const n = norm(h);
    const col = EMPLOYEE_IMPORT_COLUMNS.find((c) => (c.headers as readonly string[]).includes(n));
    if (col && found[col.key] === undefined) found[col.key] = i;
  });
  return found;
}

function readCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const delim = [',', ';', '\t'].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ',');
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) row.push(cell), (cell = '');
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell), out.push(row), (row = []), (cell = '');
    } else cell += ch;
  }
  if (cell !== '' || row.length) row.push(cell), out.push(row);
  return out.map((r) => r.map((c) => c.trim()));
}

async function readXlsx(buf: Buffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'This Excel file could not be read. Save it again as .xlsx or .csv.', 400, { file: 'Unreadable' });
  }
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const text = (v: ExcelJS.CellValue): string => {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === 'object') {
      if ('text' in v && typeof v.text === 'string') return v.text; // hyperlink (emails are often links)
      if ('richText' in v) return v.richText.map((t) => t.text).join('');
      if ('result' in v) return text(v.result as ExcelJS.CellValue); // formula
      return '';
    }
    return String(v);
  };
  const out: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (r) => {
    const cells: string[] = [];
    for (let c = 1; c <= ws.columnCount; c++) cells.push(text(r.getCell(c).value).trim());
    out.push(cells);
  });
  return out;
}
