import { z } from 'zod';
import { GENDERS } from './auth';

/**
 * HR adds employees from a spreadsheet (CSV or Excel). The server reads the file and checks every row first (preview);
 * HR then imports the good rows. Imported people are active straight away, joined "Added by an admin".
 */
export const EMPLOYEE_IMPORT_MAX_ROWS = 1000;
export const EMPLOYEE_IMPORT_MAX_BYTES = 2 * 1024 * 1024;

/** The columns, and the header spellings that are understood for each (case and spaces ignored). */
export const EMPLOYEE_IMPORT_COLUMNS = [
  { key: 'name', label: 'Name', required: true, headers: ['name', 'full name', 'employee name', 'fullname'] },
  { key: 'email', label: 'Email', required: true, headers: ['email', 'work email', 'email id', 'email address', 'official email'] },
  { key: 'phone', label: 'Phone', required: false, headers: ['phone', 'mobile', 'phone number', 'mobile number', 'contact'] },
  { key: 'employeeId', label: 'Employee ID', required: false, headers: ['employee id', 'emp id', 'employee code', 'emp code', 'id'] },
  { key: 'department', label: 'Department', required: false, headers: ['department', 'dept', 'team'] },
  { key: 'gender', label: 'Gender', required: false, headers: ['gender', 'sex'] },
] as const;
export type EmployeeImportKey = (typeof EMPLOYEE_IMPORT_COLUMNS)[number]['key'];

/** One employee to add (after reading the file). */
export const employeeImportRowSchema = z.object({
  name: z.string().trim().min(2, 'Enter the name').max(80, 'Name is too long'),
  email: z.string().trim().toLowerCase().email('Not a valid email').max(200),
  phone: z
    .string()
    .trim()
    .transform((s) => s.replace(/\D/g, '').slice(-10))
    .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Phone must be a 10-digit mobile number'))
    .optional()
    .or(z.literal('').transform(() => undefined)),
  employeeId: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9\-_/.]{0,29}$/, 'Employee ID: letters, numbers, - _ / . only').optional().or(z.literal('').transform(() => undefined)),
  department: z.string().trim().max(80).optional().or(z.literal('').transform(() => undefined)),
  gender: z.enum(GENDERS).optional(),
});
export type EmployeeImportRow = z.infer<typeof employeeImportRowSchema>;

export const employeeFileImportSchema = z.object({
  rows: z.array(employeeImportRowSchema).min(1).max(EMPLOYEE_IMPORT_MAX_ROWS),
  /** Email each new person that their company added them to RYDO. */
  sendWelcome: z.boolean().default(true),
});
export type EmployeeFileImport = z.infer<typeof employeeFileImportSchema>;

/** One line of the preview: what will happen to it. */
export interface EmployeeImportPreviewRow {
  /** Line in the file (the header is line 1). */
  line: number;
  input: Partial<Record<EmployeeImportKey, string>>;
  /** NEW = will be added; MEMBER = already an employee here (skipped); ERROR = fix the file (see errors). */
  status: 'NEW' | 'MEMBER' | 'ERROR';
  errors: string[];
  row?: EmployeeImportRow;
}

export interface EmployeeImportPreview {
  rows: EmployeeImportPreviewRow[];
  counts: { total: number; new: number; member: number; error: number };
  /** Columns found in the file, and required ones missing. */
  columns: EmployeeImportKey[];
  missingColumns: EmployeeImportKey[];
}

/** "F", "female", "Woman" → FEMALE …; anything else → undefined (left as not said). */
export function parseGender(v: string | undefined): (typeof GENDERS)[number] | undefined {
  const s = (v ?? '').trim().toLowerCase();
  if (!s) return undefined;
  if (['f', 'female', 'woman', 'w'].includes(s)) return 'FEMALE';
  if (['m', 'male', 'man'].includes(s)) return 'MALE';
  if (['o', 'other', 'non-binary', 'nonbinary'].includes(s)) return 'OTHER';
  return undefined;
}
