import type { OrgFeatures } from './platform';
import { z } from 'zod';
import type { OrgRoleName } from './roles';

/** Request body for POST /auth/otp/request */
export const otpRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});
export type OtpRequest = z.infer<typeof otpRequestSchema>;

/** Request body for POST /auth/otp/verify */
export const otpVerifySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  client: z.enum(['MOBILE', 'WEB']),
});
export type OtpVerify = z.infer<typeof otpVerifySchema>;

/** Parent/mobile sign-in step 1: the code is sent to the registered phone number. */
export const phoneOtpRequestSchema = z.object({
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid mobile number'),
});
export type PhoneOtpRequest = z.infer<typeof phoneOtpRequestSchema>;

/** Parent/mobile sign-in step 2. Tokens are returned for the mobile client. */
export const phoneOtpVerifySchema = z.object({
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid mobile number'),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  client: z.enum(['MOBILE', 'WEB']),
});
export type PhoneOtpVerify = z.infer<typeof phoneOtpVerifySchema>;

const password = z.string().min(8, 'At least 8 characters').max(200).regex(/[A-Za-z]/, 'Add a letter').regex(/\d/, 'Add a number');

/** Request body for POST /auth/password/login */
export const passwordLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1, 'Enter your password').max(200),
  client: z.enum(['MOBILE', 'WEB']),
});
export type PasswordLogin = z.infer<typeof passwordLoginSchema>;

/** Request body for POST /auth/password/reset (code comes from POST /auth/otp/request) */
export const passwordResetSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  newPassword: password,
});
export type PasswordReset = z.infer<typeof passwordResetSchema>;

/** Request body for POST /me/password */
export const setPasswordSchema = z.object({
  currentPassword: z.string().max(200).optional(),
  newPassword: password,
});
export type SetPassword = z.infer<typeof setPasswordSchema>;

/** Request body for POST /auth/refresh (mobile; web sends the cookie) */
export const refreshSchema = z.object({ refreshToken: z.string().min(20).optional() });

/** Genders a person can give at sign-up. Used only for women-only rides. */
export const GENDERS = ['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED'] as const;
export type GenderName = (typeof GENDERS)[number];
export const GENDER_LABEL: Record<GenderName, string> = { FEMALE: 'Female', MALE: 'Male', OTHER: 'Other', UNDISCLOSED: 'Prefer not to say' };

/**
 * PATCH /me. Name, phone and gender come from sign-up and cannot be changed here afterwards (HR knows who people are);
 * a phone or gender that was never given can still be added once.
 */
export const updateMeSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  gender: z.enum(GENDERS).optional(),
  /** Never shown to other people. null clears it. */
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number').nullable().optional(),
  /** An extra number, private like the phone. Can be added, changed or removed (null) any time. */
  additionalPhone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number').nullable().optional(),
});
export type UpdateMe = z.infer<typeof updateMeSchema>;

export interface MembershipSummary {
  id: string;
  /** `features` already reflects the licences: a product is on only while its licence is valid. */
  /** kind: COMPANY (Share, Enterprise) or SCHOOL / COLLEGE (Campus). Optional so older clients keep working. */
  organization: { id: string; name: string; slug: string; kind?: 'COMPANY' | 'SCHOOL' | 'COLLEGE'; features: OrgFeatures; licenses?: { product: string; state: string; expiresAt: string | null; daysLeft: number | null }[] };
  status: 'PENDING' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED' | 'LEFT';
  roles: OrgRoleName[];
  /** The employee ID in this company, if HR or the sign-up gave one. */
  employeeCode?: string | null;
}

export interface AuthResult {
  /** Mobile only. The web app gets httpOnly cookies instead. */
  accessToken?: string;
  refreshToken?: string;
  /** `platformRole` is set for RYDO staff: SUPER_ADMIN runs the owner console, SUPPORT is the support team. */
  user: { id: string; email: string; name: string; emailVerified?: boolean; isPlatformAdmin: boolean; platformRole?: 'SUPER_ADMIN' | 'SUPPORT' | null; /** Every account needs a profile photo. */ hasPhoto?: boolean; /** false when REQUIRE_PROFILE_PHOTO is switched off (testing). */ photoRequired?: boolean };
  memberships: MembershipSummary[];
}

// ---------- Sign-up: find your company (public) ----------

/** GET /public/companies?q= ("Find your company", active companies only, at most 8): a company and what its sign-up form offers. */
export interface CompanyInfo {
  id: string;
  name: string;
  /** Work email domains employees must use, e.g. ["thinkvibes.com"]. */
  domains: string[];
  /** Department and office names (POST /me/registration takes them as text). */
  departments: string[];
  offices: string[];
}
