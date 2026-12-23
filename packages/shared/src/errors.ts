/** Error codes returned as { error: { code, message, fields } }. Clients switch on code, never on message. */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'INVALID_CREDENTIALS',
  'OTP_INVALID',
  'OTP_EXPIRED',
  'OTP_TOO_MANY_ATTEMPTS',
  'COMPANY_NOT_ON_RYDO',
  'ORG_REQUIRED',
  'MEMBERSHIP_NOT_ACTIVE',
  'MAPS_UNAVAILABLE',
  'FEATURE_OFF',
  'LICENSE_INACTIVE',
  'ADMIN_ACCOUNT',
  'PHOTO_REQUIRED',
  'INVITE_EXPIRED',
  'DOMAIN_MISMATCH',
  'GOOGLE_UNAVAILABLE',
  'SEAT_LIMIT',
  'FEATURE_PAUSED',
  'SUPPORT_READ_ONLY',
  'PIN_WRONG',
  'TOO_EARLY',
  'RIDE_NOT_LIVE',
  'CALENDAR_UNAVAILABLE',
  'CALENDAR_NOT_CONNECTED',
  'CALENDAR_STATE_INVALID',
  'CALENDAR_DENIED',
  // Government records did not match a driver document; HR can verify anyway after looking (ignoreFailedChecks).
  'CHECK_FAILED',
  // RYDO Campus
  'PRODUCT_NOT_ALLOWED', // e.g. Campus for a company, Share for a school
  'NOT_A_CAMPUS',        // a Campus route called in a company
  'CREW_BLOCKED',        // a bus or person can't go on duty (expired paper, leave, police check...)
  'ROUTE_FULL',          // more students than bus seats
  'STOP_IN_USE',         // a stop with students can't be deleted
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiError {
  error: { code: ErrorCode; message: string; fields?: Record<string, string> };
}