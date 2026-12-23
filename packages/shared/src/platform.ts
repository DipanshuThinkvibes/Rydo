import { z } from 'zod';
import { createOrgSchema, officeSchema, orgSettingsSchema } from './admin';

/**
 * RYDO owner (platform) side. Thinkvibes runs RYDO; each client company manages only its own space.
 * Features are switched on per client by RYDO, never by the client.
 */
export const orgFeaturesSchema = z.object({
  /** RYDO Share (carpool). Off = riders and drivers can't search, request or publish. */
  share: z.boolean().default(true),
  womenOnly: z.boolean().default(true),
  autoAcceptTeam: z.boolean().default(true),
  costShare: z.boolean().default(true),
  /** Later modules; stored now so a client's plan can be recorded. */
  enterprise: z.boolean().default(false),
  campus: z.boolean().default(false),
});
export type OrgFeatures = z.infer<typeof orgFeaturesSchema>;
export const DEFAULT_ORG_FEATURES: OrgFeatures = orgFeaturesSchema.parse({});

export const ORG_FEATURE_INFO: Record<keyof OrgFeatures, { label: string; hint: string; module?: boolean; soon?: boolean }> = {
  share: { label: 'RYDO Share', hint: 'Carpool between colleagues', module: true },
  enterprise: { label: 'RYDO Enterprise', hint: 'Company cabs and shuttles', module: true, soon: true },
  campus: { label: 'RYDO Campus', hint: 'School and college buses', module: true },
  womenOnly: { label: 'Women-only rides', hint: 'Drivers can offer rides for women only' },
  autoAcceptTeam: { label: 'Auto-accept my team', hint: 'Drivers can auto-accept riders from their department' },
  costShare: { label: 'Cost-share estimate', hint: 'Show riders an estimated share of fuel cost' },};

/** Reads the stored JSON safely: unknown keys dropped, missing keys get defaults. */
export function orgFeatures(raw: unknown): OrgFeatures {
  const r = orgFeaturesSchema.partial().safeParse(raw ?? {});
  return { ...DEFAULT_ORG_FEATURES, ...(r.success ? r.data : {}) };
}

const phone = z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, 'Enter a phone number');

/** The company's legal details, collected at onboarding and shown to RYDO staff on the client page. */
export const orgDetailsSchema = z.object({
  legalName: z.string().trim().min(2, 'Enter the registered company name').max(160),
  registrationId: z.string().trim().toUpperCase().min(5, 'Enter the company registration ID (CIN or similar)').max(40),
  registrationYear: z.number({ message: 'Enter the year the company was registered' }).int().min(1850, 'Check the year').max(new Date().getFullYear(), 'That year is in the future'),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a PAN like ABCDE1234F'),
  gstin: z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z0-9]{13}$/, 'Enter a 15-character GSTIN').optional().or(z.literal('').transform(() => undefined)),
  ownerName: z.string().trim().min(2, "Enter the owner's or director's name").max(100),
  ownerPhone: phone,
  registeredAddress: z.string().trim().min(5, 'Enter the registered address').max(300),
  website: z.string().trim().max(200).optional().or(z.literal('').transform(() => undefined)),
});
export type OrgDetails = z.infer<typeof orgDetailsSchema>;
export const ORG_DETAIL_LABEL: Record<keyof OrgDetails, string> = {
  legalName: 'Registered name',
  registrationId: 'Registration ID (CIN)',
  registrationYear: 'Year registered',
  pan: 'PAN',
  gstin: 'GSTIN',
  ownerName: 'Owner / director',
  ownerPhone: "Owner's phone",
  registeredAddress: 'Registered address',
  website: 'Website',
};

/**
 * The onboarding form a company fills from the link RYDO emails (or RYDO staff fill for them). Offices are names and addresses here;
 * RYDO pins them on the map when it creates the client.
 */
export const onboardingFormSchema = z.object({
  company: z.object({
    name: z.string().trim().min(2, 'Enter the company name').max(120),
    emailDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Enter a domain like acme.com')).min(1, 'Add your work email domain').max(10),
    employeeCount: z.number({ message: 'Enter how many employees' }).int().min(1).max(1_000_000),
  }),
  details: orgDetailsSchema,
  contact: z.object({ name: z.string().trim().min(2, 'Enter a contact name').max(100), designation: z.string().trim().max(80).optional().or(z.literal('').transform(() => undefined)), email: z.string().trim().toLowerCase().email('Enter a valid email'), phone }),
  admin: z.object({ name: z.string().trim().min(2, "Enter the admin's name").max(100), email: z.string().trim().toLowerCase().email("Enter the admin's work email") }),
  offices: z.array(z.object({ name: z.string().trim().min(2, 'Enter the office name').max(100), address: z.string().trim().min(5, 'Enter the office address').max(300) })).min(1, 'Add at least one office').max(20),
});
export type OnboardingForm = z.infer<typeof onboardingFormSchema>;

/** One-step client onboarding: company, contact, first admin, offices, rules, features. */
export const clientSetupSchema = z.object({
  /** Company (Share, Enterprise) or school / college (Campus only). */
  kind: z.enum(['COMPANY', 'SCHOOL', 'COLLEGE']).default('COMPANY'),
  company: createOrgSchema.extend({ timezone: z.string().trim().min(3).max(60).default('Asia/Kolkata') }),
  contact: z.object({ name: z.string().trim().min(1).max(100), email: z.string().trim().toLowerCase().email(), phone: phone.optional() }),
  admin: z.object({
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(8).max(200).regex(/[A-Za-z]/).regex(/\d/).optional(),
  }),
  offices: z.array(officeSchema).max(20).default([]),
  /** Teams (departments) to create with the company. */
  departments: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  settings: orgSettingsSchema.partial().default({}),
  features: orgFeaturesSchema.partial().default({}),
  maxEmployees: z.number().int().min(1).max(1_000_000).nullable().default(null),
  /** Licences are issued for every module switched on in `features`. null = no end date. */
  licenseEndsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-03-31').nullable().default(null),
  sendWelcome: z.boolean().default(true),
  /** The company's legal details (from the onboarding form). */
  details: orgDetailsSchema.partial().default({}),
  /** The enquiry this client came from: it is marked onboarded. */
  inquiryId: z.string().uuid().optional(),
});
export type ClientSetup = z.infer<typeof clientSetupSchema>;

/** What RYDO can change on a client after setup. */
export const platformUpdateOrgSchema = z.object({
  status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  emailDomains: createOrgSchema.shape.emailDomains.optional(),
  timezone: z.string().trim().min(3).max(60).optional(),
  features: orgFeaturesSchema.partial().optional(),
  maxEmployees: z.number().int().min(1).max(1_000_000).nullable().optional(),
  contactName: z.string().trim().max(100).nullable().optional(),
  contactEmail: z.string().trim().toLowerCase().email().nullable().optional(),
  contactPhone: phone.nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  details: orgDetailsSchema.partial().optional(),
});
export type PlatformUpdateOrg = z.infer<typeof platformUpdateOrgSchema>;

/** RYDO support asks for read-only access to one client's admin screens. */
export const supportGrantSchema = z.object({
  reason: z.string().trim().min(5, 'Say why you need access').max(300),
  minutes: z.number().int().min(15).max(240).default(60),
});
export const SUPPORT_HEADER = 'x-rydo-support';

export const auditQuerySchema = z.object({
  organizationId: z.string().uuid().optional(),
  action: z.string().trim().max(60).optional(),
  /** Platform-only actions (no company). */
  platformOnly: z.coerce.boolean().optional(),
  /** Company log only: changes about one employee (their membership and driver profile). */
  memberId: z.string().uuid().optional(),
  before: z.string().regex(/^\d+$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/* ---------------- Licences ----------------
   RYDO issues a licence per product to each client. A product works only while its licence is valid. */
export const LICENSE_PRODUCTS = ['SHARE', 'ENTERPRISE', 'CAMPUS'] as const;
export type LicenseProduct = (typeof LICENSE_PRODUCTS)[number];
export type LicenseStoredStatus = 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
/** What a licence is right now, from its stored status and dates. */
export type LicenseState = 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'SUSPENDED' | 'REVOKED';

export const LICENSE_INFO: Record<LicenseProduct, { label: string; hint: string; feature: keyof OrgFeatures; soon?: boolean }> = {
  SHARE: { label: 'RYDO Share', hint: 'Carpool between colleagues: find, offer and book rides', feature: 'share' },
  ENTERPRISE: { label: 'RYDO Enterprise', hint: 'Company cabs and shuttles', feature: 'enterprise', soon: true },
  CAMPUS: { label: 'RYDO Campus', hint: 'School and college buses', feature: 'campus' },
};

/** What each licence gives the company's people, shown to the client's Org admin. */
export const LICENSE_INCLUDES: Record<LicenseProduct, string[]> = {
  SHARE: [
    "Find a ride and book seats in colleagues' cars",
    'Offer rides with a car checked by RYDO and a driver verified by HR',
    'Live trip map, PIN boarding, SOS and a trip link for family',
    'Ride chat, ratings and safety reports to HR',
    'My week commute planner, waitlist and preferred drivers',
    'Google Calendar reminders for rides',
    'Admin screens: employees, drivers, teams, issues, feedback, surveys, announcements',
    'Reports with CSV exports and a monthly report by email',
  ],
  ENTERPRISE: ['Company cabs and shuttles on fixed routes', 'Seat booking and boarding for shuttles', 'Vendor and driver management'],
  CAMPUS: ['School and college bus routes', 'Live bus tracking for parents and students', 'Boarding and drop alerts'],
};

export interface LicenseLike {
  product: LicenseProduct | string;
  status: LicenseStoredStatus | string;
  startsAt: Date | string;
  expiresAt: Date | string | null;
}

export function licenseState(l: LicenseLike, now: Date = new Date()): LicenseState {
  if (l.status === 'REVOKED') return 'REVOKED';
  if (l.status === 'SUSPENDED') return 'SUSPENDED';
  if (new Date(l.startsAt) > now) return 'SCHEDULED';
  if (l.expiresAt && new Date(l.expiresAt) <= now) return 'EXPIRED';
  return 'ACTIVE';
}

/** Whole days left, rounded up. null = no end date; negative = ended. */
export function licenseDaysLeft(l: Pick<LicenseLike, 'expiresAt'>, now: Date = new Date()): number | null {
  return l.expiresAt ? Math.ceil((new Date(l.expiresAt).getTime() - now.getTime()) / 86_400_000) : null;
}

/** The three products are on only with a valid licence (and not switched off by RYDO); the rest are plain switches. */
export function applyLicenses(features: OrgFeatures, licenses: LicenseLike[], now: Date = new Date()): OrgFeatures {
  const out = { ...features };
  for (const p of LICENSE_PRODUCTS) {
    const key = LICENSE_INFO[p].feature;
    const valid = licenses.some((l) => l.product === p && licenseState(l, now) === 'ACTIVE');
    out[key] = features[key] && valid;
  }
  return out;
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-03-31');
/** Issue or renew a licence. No expiresAt (null) = no end date. */
export const licenseIssueSchema = z.object({
  startsAt: day.optional(),
  expiresAt: day.nullable(),
  notes: z.string().trim().max(300).optional(),
  /** What the licence counts (Campus: students and buses). null = no limit; left out = unchanged. */
  seatLimit: z.number().int().min(0).max(1_000_000).nullable().optional(),
  vehicleLimit: z.number().int().min(0).max(100_000).nullable().optional(),
});
export type LicenseIssue = z.infer<typeof licenseIssueSchema>;
export const licenseReasonSchema = z.object({ reason: z.string().trim().min(5, 'Give a short reason (at least 5 characters).').max(300) });

/** Change a licence without renewing it: its dates or its notes. A paused or revoked licence stays paused or revoked. */
export const licenseUpdateSchema = z
  .object({
    startsAt: day.optional(),
    expiresAt: day.nullable().optional(),
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'Change at least one thing.');
export type LicenseUpdate = z.infer<typeof licenseUpdateSchema>;

// ── Company issues: an org admin asks RYDO for help with the company's account (not ride or safety issues) ──

export const COMPANY_ISSUE_TYPES = ['LICENCE', 'EMPLOYEE_LIMIT', 'SIGN_IN', 'COMPANY_DETAILS', 'APP_PROBLEM', 'OTHER'] as const;
export type CompanyIssueType = (typeof COMPANY_ISSUE_TYPES)[number];
export const COMPANY_ISSUE_LABEL: Record<CompanyIssueType, string> = {
  LICENCE: 'Licence',
  EMPLOYEE_LIMIT: 'Employee limit',
  SIGN_IN: 'Sign-in',
  COMPANY_DETAILS: 'Company details',
  APP_PROBLEM: 'App problem',
  OTHER: 'Other',
};
export const COMPANY_ISSUE_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED'] as const;
export type CompanyIssueStatus = (typeof COMPANY_ISSUE_STATUSES)[number];

/** How fast RYDO answers a company issue, by priority. */
export const COMPANY_ISSUE_PRIORITIES = ['HIGH', 'NORMAL', 'LOW'] as const;
export type CompanyIssuePriority = (typeof COMPANY_ISSUE_PRIORITIES)[number];
export const COMPANY_ISSUE_PRIORITY_INFO: Record<CompanyIssuePriority, { label: string; answerHours: number }> = {
  HIGH: { label: 'High', answerHours: 4 },
  NORMAL: { label: 'Normal', answerHours: 24 },
  LOW: { label: 'Low', answerHours: 72 },
};
/** When RYDO must have answered: created time plus the priority's hours. */
export const issueAnswerDue = (createdAt: Date | string, priority: CompanyIssuePriority) =>
  new Date(new Date(createdAt).getTime() + COMPANY_ISSUE_PRIORITY_INFO[priority].answerHours * 3_600_000);

export const companyIssueRaiseSchema = z.object({
  type: z.enum(COMPANY_ISSUE_TYPES),
  description: z.string().trim().min(10, 'Tell RYDO a little more (at least 10 characters).').max(2000),
  priority: z.enum(COMPANY_ISSUE_PRIORITIES).default('NORMAL'),
});
/** A message in an issue's conversation, from RYDO or from the org admin. */
export const companyIssueReplySchema = z.object({ body: z.string().trim().min(2, 'Write a reply.').max(2000) });
export type CompanyIssueRaise = z.infer<typeof companyIssueRaiseSchema>;

/** RYDO works an issue: take it, change its status, and say how it was solved (needed to resolve it). */
export const companyIssueUpdateSchema = z
  .object({
    status: z.enum(COMPANY_ISSUE_STATUSES).optional(),
    takeIt: z.literal(true).optional(),
    priority: z.enum(COMPANY_ISSUE_PRIORITIES).optional(),
    resolution: z.string().trim().max(1000).optional(),
  })
  .superRefine((b, ctx) => {
    if (b.status === undefined && !b.takeIt && b.resolution === undefined && b.priority === undefined) ctx.addIssue({ code: 'custom', message: 'Change at least one thing.' });
    if (b.status === 'RESOLVED' && (b.resolution ?? '').length < 3) ctx.addIssue({ code: 'custom', path: ['resolution'], message: 'Say how it was solved.' });
  });
export type CompanyIssueUpdate = z.infer<typeof companyIssueUpdateSchema>;

/** The steps a new client goes through before carpool really starts. */
export const SETUP_STEPS = {
  ADMIN_ADDED: 'Org admin added',
  ADMIN_SIGNED_IN: 'Org admin has signed in',
  OFFICE_ADDED: 'Main office added',
  SHARE_LICENCE: 'RYDO Share licence is active',
  EMPLOYEES_JOINED: 'First employees joined',
  FIRST_RIDE: 'First ride offered',
} as const;
export type SetupStep = keyof typeof SETUP_STEPS;

/* ---------------- Plans and billing ----------------
   RYDO bills each client per active seat. Amounts are whole rupees. */
export const BILLING_CYCLES = ['MONTHLY', 'QUARTERLY', 'YEARLY'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];
export const BILLING_CYCLE_INFO: Record<BillingCycle, { label: string; months: number }> = {
  MONTHLY: { label: 'Every month', months: 1 },
  QUARTERLY: { label: 'Every 3 months', months: 3 },
  YEARLY: { label: 'Every year', months: 12 },
};
export const planSchema = z.object({
  planName: z.string().trim().min(2).max(60),
  seatPrice: z.number().int().min(0).max(100_000),
  billingCycle: z.enum(BILLING_CYCLES),
});
export type Plan = z.infer<typeof planSchema>;

export const INVOICE_STATUSES = ['SENT', 'PAID', 'CANCELLED'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** A new bill. Seats default to the active employees today; the amount is seats × seat price × months. */
export const invoiceCreateSchema = z
  .object({
    periodStart: day,
    periodEnd: day,
    dueOn: day,
    seats: z.number().int().min(1).max(1_000_000).optional(),
    notes: z.string().trim().max(500).optional(),
    send: z.boolean().default(true),
  })
  .refine((b) => b.periodEnd >= b.periodStart, { path: ['periodEnd'], message: 'The period must end after it starts.' });
export type InvoiceCreate = z.infer<typeof invoiceCreateSchema>;
export const invoiceUpdateSchema = z.object({ status: z.enum(['PAID', 'CANCELLED']) });
/** "Overdue" is not stored: a sent bill past its due date. */
export const invoiceOverdue = (i: { status: string; dueAt: Date | string }, now = new Date()) => i.status === 'SENT' && new Date(i.dueAt) < now;

/* ---------------- Ride policy templates ----------------
   Ready-made sets of ride rules RYDO applies to a client in one click. The org admin can still fine-tune them. */
export const POLICY_TEMPLATES = {
  STANDARD: {
    label: 'Standard',
    hint: 'RYDO defaults. Works for most offices.',
    settings: { freeCancelHours: 2, requestTimeoutMinutes: 15, waitFreeMinutes: 3, noShowAfterMinutes: 3, pickupRadiusMeters: 1000, maxDetourMinutes: 10, womenOnlyEnabled: true },
  },
  STRICT: {
    label: 'Strict timing',
    hint: 'Short waits and early cancel cut-off, for shift offices and factories.',
    settings: { freeCancelHours: 6, requestTimeoutMinutes: 10, waitFreeMinutes: 2, noShowAfterMinutes: 2, pickupRadiusMeters: 500, maxDetourMinutes: 5, womenOnlyEnabled: true },
  },
  FLEXIBLE: {
    label: 'Flexible',
    hint: 'Longer waits and wider pickups, for hybrid teams and small towns.',
    settings: { freeCancelHours: 1, requestTimeoutMinutes: 30, waitFreeMinutes: 5, noShowAfterMinutes: 5, pickupRadiusMeters: 2000, maxDetourMinutes: 15, womenOnlyEnabled: true },
  },
  SAFETY_FIRST: {
    label: 'Safety first',
    hint: 'Women-only rides on, short detours and stops flagged early.',
    settings: { freeCancelHours: 2, requestTimeoutMinutes: 15, waitFreeMinutes: 3, noShowAfterMinutes: 3, pickupRadiusMeters: 1000, maxDetourMinutes: 5, longStopMinutes: 2, womenOnlyEnabled: true },
  },
} as const satisfies Record<string, { label: string; hint: string; settings: Partial<z.infer<typeof orgSettingsSchema>> }>;
export type PolicyTemplate = keyof typeof POLICY_TEMPLATES;
export const POLICY_TEMPLATE_KEYS = Object.keys(POLICY_TEMPLATES) as PolicyTemplate[];
export const applyPolicySchema = z.object({ template: z.enum(POLICY_TEMPLATE_KEYS as [PolicyTemplate, ...PolicyTemplate[]]) });

/* ---------------- Messages to org admins ---------------- */
export const broadcastSchema = z
  .object({
    subject: z.string().trim().min(3).max(120),
    body: z.string().trim().min(10, 'Write a little more (at least 10 characters).').max(5000),
    /** Every active client, or only the ones picked. */
    audience: z.enum(['ALL', 'SELECTED']),
    organizationIds: z.array(z.string().uuid()).max(500).default([]),
  })
  .refine((b) => b.audience === 'ALL' || b.organizationIds.length > 0, { path: ['organizationIds'], message: 'Pick at least one client.' });
export type Broadcast = z.infer<typeof broadcastSchema>;

/** Monthly report for one client: which calendar month (YYYY-MM). Left out: last month. */
export const reportMonthSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Pick a month (YYYY-MM).')
    .optional(),
});
export type ReportMonth = z.infer<typeof reportMonthSchema>;

/** Deleting a client: type its exact name to confirm. */
export const deleteClientSchema = z.object({ confirmName: z.string().trim().min(1) });

/** Licence reminder stages: days before the end date. */
export const LICENSE_REMINDER_DAYS = [30, 7, 1] as const;
