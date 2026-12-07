import { z } from 'zod';
import type { OrgRoleName } from './roles';

/**
 * Adding many employees at once from a CSV file (saved from Excel). The browser reads the file and sends the rows;
 * the server checks every row first (a preview), then creates the accounts that are fine. No passwords: each person
 * gets an email and signs in with an email code, then may set a password with "Forgot password".
 */

/** Most rows in one file. */
export const IMPORT_MAX_ROWS = 1000;

/** The role words the file may use, and the role each gives. "employee" rides and may later apply to drive. */
export const IMPORT_ROLES = { employee: 'RIDER', support: 'SUPPORT_AGENT', hr: 'HR_ADMIN', ops: 'OPS_ADMIN', 'org admin': 'ORG_ADMIN' } as const satisfies Record<string, OrgRoleName>;
export type ImportRoleWord = keyof typeof IMPORT_ROLES;

/** Who may give which role by import. HR may only add employees and support people, as elsewhere in RYDO. */
export const IMPORT_ROLES_FOR = {
  HR_ADMIN: ['employee', 'support'],
  ORG_ADMIN: ['employee', 'support', 'hr', 'ops'],
  PLATFORM: ['employee', 'support', 'hr', 'ops', 'org admin'],
} as const satisfies Record<string, readonly ImportRoleWord[]>;

/** The columns of the template, in order, with the header text HR sees. */
export const IMPORT_COLUMNS = [
  { key: 'name', header: 'Name', required: true, example: 'Rahul Sharma' },
  { key: 'email', header: 'Work email', required: true, example: 'rahul@company.com' },
  { key: 'employeeId', header: 'Employee ID', required: false, example: 'EMP1023' },
  { key: 'team', header: 'Team', required: false, example: 'Engineering' },
  { key: 'designation', header: 'Designation', required: false, example: 'Software Engineer' },
  { key: 'office', header: 'Office', required: false, example: 'Head office' },
  { key: 'phone', header: 'Phone', required: false, example: '9876543210' },
  { key: 'managerName', header: 'Manager name', required: false, example: 'Anita Rao' },
  { key: 'managerEmail', header: 'Manager email', required: false, example: 'anita@company.com' },
  { key: 'role', header: 'Role', required: false, example: 'employee' },
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number]['key'];

/** Other header words people use for the same column (compared in lower case, without spaces, dots, dashes or underscores). */
export const IMPORT_HEADER_ALIASES: Record<string, ImportColumn> = {
  name: 'name', fullname: 'name', employeename: 'name',
  email: 'email', workemail: 'email', emailid: 'email', officialemail: 'email',
  employeeid: 'employeeId', empid: 'employeeId', employeecode: 'employeeId', empcode: 'employeeId',
  team: 'team', department: 'team', dept: 'team',
  designation: 'designation', jobtitle: 'designation', title: 'designation',
  office: 'office', location: 'office', officelocation: 'office',
  phone: 'phone', mobile: 'phone', phonenumber: 'phone', mobilenumber: 'phone',
  managername: 'managerName', reportingmanager: 'managerName', manager: 'managerName',
  manageremail: 'managerEmail', reportingmanageremail: 'managerEmail',
  role: 'role', accesstype: 'role',
};

/** One row as read from the file: plain text, anything may be empty. */
export const importRowSchema = z.object(Object.fromEntries(IMPORT_COLUMNS.map((c) => [c.key, z.string().max(300).optional()])) as Record<ImportColumn, z.ZodOptional<z.ZodString>>);
export type ImportRow = z.infer<typeof importRowSchema>;

export const employeeImportSchema = z.object({
  rows: z.array(importRowSchema).min(1, 'The file has no rows.').max(IMPORT_MAX_ROWS, `At most ${IMPORT_MAX_ROWS} rows per file.`),
  /** true = only check and show what would happen. */
  dryRun: z.boolean().default(true),
  /** Super admin only: create teams named in the file that the company does not have yet. */
  createTeams: z.boolean().default(false),
});
export type EmployeeImport = z.infer<typeof employeeImportSchema>;

/** What happens to one row. `line` is the line in the file (the header is line 1). */
export interface ImportRowResult {
  line: number;
  name: string;
  email: string;
  team: string | null;
  role: ImportRoleWord;
  status: 'READY' | 'ADDED' | 'SKIPPED' | 'ERROR';
  problems: string[];
}

export interface ImportResult {
  dryRun: boolean;
  rows: ImportRowResult[];
  counts: { ready: number; added: number; skipped: number; errors: number };
  /** Teams named in the file that the company does not have (created when the super admin asked for it). */
  newTeams: string[];
  /** Teams named in the file that the company does not have and that will not be made (so those rows cannot be added). */
  missingTeams: string[];
  seats: { limit: number | null; active: number };
}
