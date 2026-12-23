import { z } from 'zod';

/* ───────────── RYDO Campus (school and college buses) ─────────────
   Phase 1 "Set up the institute". The same schemas validate the web forms and the API. */

/** What kind of client this is. A company holds Share and Enterprise; a school or college holds only Campus (owner, 2026-12-09). */
export const ORG_KINDS = ['COMPANY', 'SCHOOL', 'COLLEGE'] as const;
export type OrgKind = (typeof ORG_KINDS)[number];
export const ORG_KIND_LABELS: Record<OrgKind, string> = { COMPANY: 'Company', SCHOOL: 'School', COLLEGE: 'College' };

/** Which products each kind of client may hold. */
export const PRODUCTS_FOR_KIND: Record<OrgKind, readonly ('SHARE' | 'ENTERPRISE' | 'CAMPUS')[]> = {
  COMPANY: ['SHARE', 'ENTERPRISE'],
  SCHOOL: ['CAMPUS'],
  COLLEGE: ['CAMPUS'],
};
export const productAllowed = (kind: OrgKind, product: string) => (PRODUCTS_FOR_KIND[kind] as readonly string[]).includes(product);
export const productNotAllowedMessage = (product: string) =>
  product === 'CAMPUS' ? 'RYDO Campus is only for schools and colleges.' : 'This product is only for companies. A school or college can hold RYDO Campus only.';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-03-31');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 07:05');
const phone = z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, 'Enter a phone number');
const name = z.string().trim().min(1, 'Enter a name').max(100);

/* ── Institute rules (organizations.campus_settings) ── */
export const campusSettingsSchema = z.object({
  /** Classes up to and including this one are handed over only with the parent's code. 0 = no code needed. */
  handoverCodeUpToClass: z.number().int().min(0).max(12).default(5),
  /** Longest ride a child may have, in minutes. */
  maxRideMinutes: z.number().int().min(15).max(180).default(60),
  /** Alert parents this many stops before theirs. */
  alertStopsBefore: z.number().int().min(1).max(5).default(1),
  /** A woman attendant on every bus. */
  womanAttendantRequired: z.boolean().default(true),
  morningShiftStart: time.default('07:45'),
  afternoonShiftEnd: time.default('14:00'),
});
export type CampusSettings = z.infer<typeof campusSettingsSchema>;
export const DEFAULT_CAMPUS_SETTINGS: CampusSettings = campusSettingsSchema.parse({});
/** Reads the stored JSON safely; goLiveAt is kept apart because only the go-live action sets it. */
export function campusSettings(raw: unknown): CampusSettings & { goLiveAt: string | null } {
  const r = campusSettingsSchema.partial().safeParse(raw ?? {});
  const goLiveAt = raw && typeof raw === 'object' && typeof (raw as { goLiveAt?: unknown }).goLiveAt === 'string' ? (raw as { goLiveAt: string }).goLiveAt : null;
  return { ...DEFAULT_CAMPUS_SETTINGS, ...(r.success ? r.data : {}), goLiveAt };
}

/* ── Buses ── */
export const busSchema = z.object({
  number: z.string().trim().min(1, 'Enter the bus number').max(40),
  plateNumber: z.string().trim().toUpperCase().min(4, 'Enter the number plate').max(20),
  seats: z.number().int().min(1).max(100),
  hasCctv: z.boolean().default(false),
  hasGps: z.boolean().default(false),
  gpsDeviceId: z.string().trim().max(100).nullable().default(null),
  gpsToken: z.string().trim().max(200).nullable().default(null),
  inWorkshop: z.boolean().default(false),
  fitnessUntil: day.nullable().default(null),
  insuranceUntil: day.nullable().default(null),
  permitUntil: day.nullable().default(null),
  pucUntil: day.nullable().default(null),
});
export type BusInput = z.infer<typeof busSchema>;
export const BUS_DOCUMENTS = [
  { key: 'fitnessUntil', label: 'Fitness' },
  { key: 'insuranceUntil', label: 'Insurance' },
  { key: 'permitUntil', label: 'Permit' },
  { key: 'pucUntil', label: 'PUC' },
] as const;

/* ── Drivers and attendants ── */
export const STAFF_KINDS = ['DRIVER', 'ATTENDANT'] as const;
export type StaffKind = (typeof STAFF_KINDS)[number];
export const POLICE_CHECKS = ['PENDING', 'VERIFIED', 'FAILED'] as const;
export const staffSchema = z
  .object({
    kind: z.enum(STAFF_KINDS),
    name,
    phone,
    /** Optional for now: sign-in by mobile number needs a paid SMS provider (open point). With an email the person can sign in. */
    email: z.string().trim().toLowerCase().email().nullable().default(null),
    policeCheck: z.enum(POLICE_CHECKS).default('PENDING'),
    idProofType: z.enum(['AADHAAR', 'PAN', 'PASSPORT', 'VOTER_ID', 'DRIVING_LICENCE', 'OTHER']).nullable().default(null),
    idProofNumber: z.string().trim().max(50).nullable().default(null),
    licenceNumber: z.string().trim().max(30).nullable().default(null),
    licenceUntil: day.nullable().default(null),
  })
  .refine((s) => s.kind !== 'DRIVER' || (s.licenceNumber && s.licenceUntil), { message: 'A driver needs a licence number and expiry date', path: ['licenceNumber'] });
export type StaffInput = z.infer<typeof staffSchema>;
export const staffLeaveSchema = z
  .object({ from: day.nullable(), until: day.nullable() })
  .refine((l) => (l.from === null) === (l.until === null), { message: 'Give both dates, or clear both', path: ['until'] })
  .refine((l) => !l.from || !l.until || l.from <= l.until, { message: 'The last day must be on or after the first', path: ['until'] });

/* ── Routes and stops ── */
export const routeSchema = z.object({ name: z.string().trim().min(2, 'Enter a route name').max(80) });
export const routeCrewSchema = z.object({
  busId: z.string().uuid().nullable(),
  driverId: z.string().uuid().nullable(),
  attendantId: z.string().uuid().nullable(),
});
export type RouteCrew = z.infer<typeof routeCrewSchema>;

/* ── Duty roster (W-05): a one-day change for leave or breakdown ── */
export const COVER_REASONS = ['LEAVE', 'BREAKDOWN', 'OTHER'] as const;
export type CoverReason = (typeof COVER_REASONS)[number];
export const COVER_REASON_LABELS: Record<CoverReason, string> = { LEAVE: 'Leave', BREAKDOWN: 'Breakdown', OTHER: 'Other' };
/** A null bus, driver or attendant keeps the route's regular one for that day. */
export const dutyChangeSchema = z
  .object({
    date: day,
    busId: z.string().uuid().nullable(),
    driverId: z.string().uuid().nullable(),
    attendantId: z.string().uuid().nullable(),
    reason: z.enum(COVER_REASONS),
    note: z.string().trim().max(200).nullable().default(null),
  })
  .refine((c) => c.busId || c.driverId || c.attendantId, { message: 'Change the bus, the driver or the attendant', path: ['busId'] });
export type DutyChangeInput = z.infer<typeof dutyChangeSchema>;
export const rosterQuerySchema = z.object({ date: day.optional() });
/** How far ahead the office may plan cover. */
export const ROSTER_DAYS_AHEAD = 60;
export const stopSchema = z.object({
  name: z.string().trim().min(2, 'Enter a stop name').max(100),
  landmark: z.string().trim().max(120).nullable().default(null),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  pickupTime: time,
  dropTime: time,
  monthlyFee: z.number().int().min(0).max(100_000).nullable().default(null),
});
export type StopInput = z.infer<typeof stopSchema>;
/** New morning order: every stop id of the route, once. */
export const stopOrderSchema = z.object({ stopIds: z.array(z.string().uuid()).min(1).max(60) });

/* ── Students ── */
export const studentSchema = z.object({
  admissionNo: z.string().trim().min(1, 'Enter the admission number').max(30),
  name,
  className: z.string().trim().min(1, 'Enter the class').max(20),
  section: z.string().trim().max(10).nullable().default(null),
  stopId: z.string().uuid().nullable().default(null),
  staffNote: z.string().trim().max(300).nullable().default(null),
});
export type StudentInput = z.infer<typeof studentSchema>;
export const studentListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  routeId: z.string().uuid().optional(),
  transport: z.enum(['ACTIVE', 'STOPPED']).optional(),
});
export const studentTransportSchema = z.object({ transport: z.enum(['ACTIVE', 'STOPPED']) });

/** CSV import: the browser reads the file and sends rows. preview=true checks only; nothing is saved. */
export const studentImportRowSchema = z.object({
  admissionNo: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(100),
  className: z.string().trim().min(1).max(20),
  section: z.string().trim().max(10).optional().default(''),
  route: z.string().trim().max(80).optional().default(''),
  stop: z.string().trim().max(100).optional().default(''),
  parentName: z.string().trim().max(100).optional().default(''),
  parentEmail: z.string().trim().toLowerCase().max(200).optional().default(''),
  parentPhone: z.string().trim().max(20).optional().default(''),
});
export type StudentImportRow = z.infer<typeof studentImportRowSchema>;
export const studentImportSchema = z.object({ preview: z.boolean().default(true), rows: z.array(z.record(z.string(), z.unknown())).min(1).max(2000) });
export const STUDENT_IMPORT_COLUMNS = ['admissionNo', 'name', 'className', 'section', 'route', 'stop', 'parentName', 'parentEmail', 'parentPhone'] as const;

/* ── Parent access and pickup persons ── */
export const guardianInviteSchema = z.object({
  name,
  relation: z.string().trim().min(2).max(30),
  email: z.string().trim().toLowerCase().email(),
  phone: phone.nullable().default(null),
  isPrimary: z.boolean().default(false),
});
export type GuardianInvite = z.infer<typeof guardianInviteSchema>;
export const pickupPersonSchema = z.object({ name, relation: z.string().trim().min(2).max(30), phone });

/* ── Holidays ── */
export const holidaySchema = z.object({ date: day, name: z.string().trim().min(2).max(80), notifyParents: z.boolean().default(false) });

/* ── RYDO owner console: Campus add-ons (R-02 Institute licence) ── */
export const CAMPUS_ADD_ONS = ['FEES', 'SMS', 'RFID'] as const;
export type CampusAddOn = (typeof CAMPUS_ADD_ONS)[number];
export const CAMPUS_ADD_ON_INFO: Record<CampusAddOn, { label: string; hint: string }> = {
  FEES: { label: 'Transport fees', hint: 'Fee per stop, dues, reminders, offline payments' },
  SMS: { label: 'SMS alerts', hint: 'SMS when a push notification fails' },
  RFID: { label: 'RFID cards', hint: 'Students tap a card at the bus door' },
};
export const campusAddOnsSchema = z.object({ addOns: z.array(z.enum(CAMPUS_ADD_ONS)).max(CAMPUS_ADD_ONS.length) });
