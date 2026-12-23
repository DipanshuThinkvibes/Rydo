import { COMPANY_ISSUE_LABEL, LICENSE_INFO } from "@rydo/shared";
import { fmtDay } from "@/lib/format";

/** One activity record, as the owner console receives it. */
export interface ActivityLike {
  action: string;
  before?: unknown;
  after?: unknown;
}

/** Plain-English sentence for each action. Anything not listed falls back to a cleaned-up version of its name. */
const TEXT: Record<string, string> = {
  CLIENT_ONBOARDED: "Added this company to RYDO",
  ORG_CREATED: "Created the company",
  ORG_UPDATED: "The company changed its settings",
  ORG_LOGO_CHANGED: "Changed the company logo",
  ORG_ADMIN_ADDED: "Added an org admin",
  ORG_STATUS_CHANGED: "Changed the company status",
  ONBOARDING_FORM_SUBMITTED: "The company sent its onboarding form",
  ONBOARDING_FORM_FILLED_BY_RYDO: "RYDO filled in the onboarding form",
  INQUIRY_RECEIVED: "A company asked about RYDO",
  INQUIRY_UPDATED: "Updated an enquiry",
  LICENSE_ISSUED: "Issued a licence",
  LICENSE_RENEWED: "Renewed a licence",
  LICENSE_UPDATED: "Updated a licence",
  LICENSE_SUSPENDED: "Put a licence on hold",
  LICENSE_RESUMED: "Resumed a licence",
  LICENSE_REVOKED: "Revoked a licence",
  LICENSE_REMINDER_SENT: "Reminded the org admin that a licence is ending",
  PLAN_CHANGED: "Changed the plan and price",
  INVOICE_SENT: "Sent a bill",
  INVOICE_PAID: "Marked a bill paid",
  INVOICE_CANCELLED: "Cancelled a bill",
  POLICY_TEMPLATE_APPLIED: "Applied a ride rules template",
  MONTHLY_REPORT_SENT: "Emailed the monthly report to the org admins",
  BROADCAST_SENT: "Sent a message to org admins",
  CLIENT_DATA_EXPORTED: "Downloaded the company's data",
  CLIENT_DELETED: "Deleted a company and its data",
  COMPANY_ISSUE_RAISED: "Raised a company issue with RYDO",
  COMPANY_ISSUE_UPDATED: "Worked on a company issue",
  COMPANY_ISSUE_RESOLVED: "Solved a company issue",
  COMPANY_ISSUE_REPLIED: "Replied on a company issue",
  COMPANY_ISSUE_REOPENED: "Opened a solved company issue again",
  SETUP_REMINDER_SENT: "Reminded the org admin to finish setup",
  SUPPORT_STARTED: "RYDO support opened the company's screens",
  SUPPORT_ENDED: "RYDO support closed the company's screens",
  SUPPORT_MEMBER_ADDED: "Added a support person",
  MEMBER_APPROVED: "Approved an employee",
  MEMBER_REJECTED: "Turned down an employee",
  MEMBER_SUSPENDED: "Suspended an employee",
  MEMBER_REACTIVATED: "Let an employee back in",
  MEMBER_DEPARTMENT_CHANGED: "Moved an employee to another department",
  ROLES_CHANGED: "Changed someone's roles",
  REGISTRATION_SUBMITTED: "An employee signed up",
  EMPLOYEE_JOINED_BY_INVITE: "An employee joined with an invite link",
  EMAIL_VERIFIED: "An employee confirmed their email",
  PROFILE_DETAILS_UPDATED: "An employee updated their profile",
  INVITE_CREATED: "Created an invite link",
  INVITE_REVOKED: "Turned off an invite link",
  SESSIONS_REVOKED: "Signed someone out on all devices",
  USER_BLOCKED: "Blocked someone",
  PLATFORM_MEMBER_BLOCKED: "RYDO blocked someone",
  PLATFORM_MEMBER_UNBLOCKED: "RYDO unblocked someone",
  OFFICE_CREATED: "Added an office",
  OFFICE_UPDATED: "Changed an office",
  OFFICE_DELETED: "Removed an office",
  DEPARTMENT_CREATED: "Added a department",
  DEPARTMENT_RENAMED: "Renamed a department",
  DEPARTMENT_DELETED: "Removed a department",
  DRIVER_PROFILE_STARTED: "Someone started a driver application",
  DRIVER_APPLIED: "Someone applied to drive",
  DRIVER_GUIDELINES_ACCEPTED: "A driver accepted the guidelines",
  DRIVER_APPLICATION_NEEDS_FIXES: "Asked a driver to fix their application",
  DRIVER_REUPLOAD_REQUESTED: "Asked a driver to upload a document again",
  DRIVER_VERIFIED: "Approved a driver",
  DRIVER_EXPIRED: "A driver's papers ran out",
  DOCUMENT_UPLOADED: "A driver uploaded a document",
  DOCUMENT_VIEWED: "Looked at a driver's document",
  VEHICLE_ADDED: "A driver added a vehicle",
  RIDE_PLAN_PUBLISHED: "A driver published a ride",
  RIDE_PLAN_STOPPED: "A driver stopped a ride plan",
  RIDE_REQUESTED: "Someone asked for a seat",
  RIDE_REQUEST_ACCEPTED: "A driver accepted a rider",
  RIDE_REQUEST_DECLINED: "A driver turned down a rider",
  RIDE_STARTED: "A ride started",
  RIDE_COMPLETED: "A ride finished",
  RIDE_CANCELLED: "A ride was cancelled",
  BOOKING_CANCELLED: "A seat was cancelled",
  RIDER_BOARDED: "A rider got in",
  RIDER_NO_SHOW: "A rider did not show up",
  TRIP_SHARED_TO_CONTACTS: "A trip was shared with emergency contacts",
  SOS_RAISED: "Someone sent a safety alert",
  SOS_ACKNOWLEDGED: "Picked up a safety alert",
  SOS_RESOLVED: "Closed a safety alert",
  ISSUE_REPORTED: "An employee reported an issue",
  ISSUE_UPDATED: "Worked on an employee's issue",
  MISMATCH_REPORTED: "Someone said the driver or car did not match",
  FEEDBACK_UPDATED: "Worked on feedback",
  FEEDBACK_EXPORTED: "Downloaded feedback",
  REPORT_EXPORTED: "Downloaded a report",
  SURVEY_CREATED: "Created a survey",
  SURVEY_PUBLISHED: "Sent out a survey",
  SURVEY_CLOSED: "Closed a survey",
  SURVEY_DELETED: "Deleted a survey",
  ANNOUNCEMENT_SENT: "Sent an announcement",
  CALENDAR_CONNECTED: "Connected Google Calendar",
  CALENDAR_DISCONNECTED: "Disconnected Google Calendar",
};

/** Readable names for the fields we keep in a change. */
const FIELD: Record<string, string> = {
  name: "Company name",
  emailDomains: "Email domains",
  timezone: "Time zone",
  maxEmployees: "Seat limit",
  contactName: "Contact name",
  contactEmail: "Contact email",
  contactPhone: "Contact phone",
  notes: "Notes",
  status: "Status",
  product: "Product",
  startsAt: "Starts",
  expiresAt: "Valid until",
  reason: "Reason",
  state: "State",
  type: "Type",
  resolution: "How it was solved",
  missing: "Steps still open",
  to: "Emails sent",
  minutes: "Minutes",
  email: "Email",
  roles: "Roles",
  offices: "Offices",
  admin: "Org admin",
  features: "Options",
  details: "Company details",
  kind: "Document",
  number: "Number",
  priority: "Priority",
  planName: "Plan",
  seatPrice: "Price per seat (₹ a month)",
  billingCycle: "Billed",
  amount: "Amount (₹)",
  seats: "Seats",
  dueOn: "Pay by",
  month: "Month",
  daysLeft: "Days left",
  template: "Template",
  subject: "Subject",
  clients: "Clients",
  people: "People",
  peopleErased: "People erased",
  pickupRadiusMeters: "Pickup distance (m)",
  freeCancelHours: "Free cancel (hours before)",
  requestTimeoutMinutes: "Driver answers within (min)",
  waitFreeMinutes: "Free wait (min)",
  noShowAfterMinutes: "No-show after (min)",
  maxDetourMinutes: "Longest detour (min)",
  longStopMinutes: "Long stop alert (min)",
  womenOnlyEnabled: "Women-only rides",
};
/** Internal flags that mean nothing to a reader. */
const HIDE = new Set(["bothSides", "client", "slug", "membershipId"]);

const STATUS_WORD: Record<string, string> = { MONTHLY: "Every month", QUARTERLY: "Every 3 months", YEARLY: "Every year", SENT: "Waiting for payment", PAID: "Paid", CANCELLED: "Cancelled", HIGH: "High", NORMAL: "Normal", LOW: "Low", SUSPENDED: "On hold", ACTIVE: "Active", PENDING: "Waiting", OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Resolved", REVOKED: "Revoked", EXPIRED: "Expired", SCHEDULED: "Starts later" };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v);
const words = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

/** "MEMBER_APPROVED" → "Member approved", for actions we have no sentence for. */
export const actionName = (a: string) => TEXT[a] ?? words(a);

function show(key: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return key === "expiresAt" ? "No end date" : "none";
  if (key === "product" && typeof v === "string" && v in LICENSE_INFO) return LICENSE_INFO[v as keyof typeof LICENSE_INFO].label;
  if (key === "type" && typeof v === "string" && v in COMPANY_ISSUE_LABEL) return COMPANY_ISSUE_LABEL[v as keyof typeof COMPANY_ISSUE_LABEL];
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (isDate(v)) return fmtDay(v as string);
  if (Array.isArray(v)) return v.map((x) => show(key, x)).join(", ") || "none";
  if (typeof v === "string" && /^[A-Z][A-Z_]+$/.test(v)) return STATUS_WORD[v] ?? words(v);
  if (isObj(v)) return Object.entries(v).filter(([, x]) => !isObj(x)).map(([k, x]) => `${FIELD[k] ?? words(k.replace(/([A-Z])/g, "_$1").toUpperCase())}: ${show(k, x)}`).join(" · ");
  return String(v);
}

/** The sentence for one record, with the product or company issue type where that helps. */
export function activityTitle(r: ActivityLike): string {
  const a = isObj(r.after) ? r.after : {};
  const product = typeof a.product === "string" && a.product in LICENSE_INFO ? LICENSE_INFO[a.product as keyof typeof LICENSE_INFO].label : "";
  if (r.action === "ORG_STATUS_CHANGED") return a.status === "SUSPENDED" ? "Put the company on hold" : a.status === "ACTIVE" ? "Activated the company" : TEXT.ORG_STATUS_CHANGED;
  if (r.action === "ORG_UPDATED_BY_RYDO") {
    const keys = Object.keys(a);
    return keys.length === 1 && keys[0] === "details" ? "Updated the company details" : keys.length === 1 && keys[0] === "features" ? "Changed the company's options" : "Changed the company's plan or contact";
  }
  if (r.action.startsWith("LICENSE_") && product) return `${(TEXT[r.action] ?? words(r.action)).replace("a licence", `the ${product} licence`)}`;
  return actionName(r.action);
}

/** What changed, one readable line per field: "Seat limit: 200 → 250". Ids and internal keys are left out. */
export function activityChanges(r: ActivityLike): string[] {
  const b = isObj(r.before) ? r.before : {};
  const a = isObj(r.after) ? r.after : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !/id$/i.test(k) && k !== "product" && !HIDE.has(k));
  return keys
    .map((k) => {
      const label = FIELD[k] ?? words(k.replace(/([A-Z])/g, "_$1").toUpperCase());
      const was = k in b ? show(k, b[k]) : null;
      const now = k in a ? show(k, a[k]) : null;
      if (was !== null && now !== null) return was === now ? "" : `${label}: ${was} → ${now}`;
      return `${label}: ${now ?? was}`;
    })
    .filter(Boolean);
}
