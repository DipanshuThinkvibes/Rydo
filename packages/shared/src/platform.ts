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
  campus: { label: 'RYDO Campus', hint: 'School and college buses', module: true, soon: true },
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
  CAMPUS: { label: 'RYDO Campus', hint: 'School and college buses', feature: 'campus', soon: true },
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
});
export type LicenseIssue = z.infer<typeof licenseIssueSchema>;
export const licenseReasonSchema = z.object({ reason: z.string().trim().min(5, 'Give a short reason (at least 5 characters).').max(300) });
