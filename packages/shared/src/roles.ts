/** Roles in a company (RYDO Share and Enterprise). The company Employees screen offers only these. */
export const ORG_ROLES = ['ORG_ADMIN', 'HR_ADMIN', 'OPS_ADMIN', 'SUPPORT_AGENT', 'RIDER', 'DRIVER'] as const;
/** Roles in a school or college (RYDO Campus). ORG_ADMIN is also the institute admin. */
export const CAMPUS_ROLES = ['TRANSPORT_INCHARGE', 'PRINCIPAL', 'FRONT_OFFICE', 'ACCOUNTS', 'BUS_DRIVER', 'ATTENDANT', 'PARENT', 'STUDENT'] as const;
export type CampusRoleName = (typeof CAMPUS_ROLES)[number];
export type OrgRoleName = (typeof ORG_ROLES)[number] | CampusRoleName;

/** Plain-English names for every role, for web and mobile. */
export const ROLE_LABELS: Record<OrgRoleName, string> = {
  ORG_ADMIN: 'Org Admin',
  HR_ADMIN: 'HR Admin',
  OPS_ADMIN: 'Ops Admin',
  SUPPORT_AGENT: 'Support',
  RIDER: 'Rider',
  DRIVER: 'Driver',
  TRANSPORT_INCHARGE: 'Transport In-charge',
  PRINCIPAL: 'Principal',
  FRONT_OFFICE: 'Front Office',
  ACCOUNTS: 'Accounts',
  BUS_DRIVER: 'Bus Driver',
  ATTENDANT: 'Attendant',
  PARENT: 'Parent',
  STUDENT: 'Student',
};

/** Campus office roles that use the web console. */
export const CAMPUS_OFFICE_ROLES: OrgRoleName[] = ['ORG_ADMIN', 'TRANSPORT_INCHARGE', 'PRINCIPAL', 'FRONT_OFFICE', 'ACCOUNTS'];

/** Roles that may use the web admin app. */
export const ADMIN_ROLES: OrgRoleName[] = ['ORG_ADMIN', 'HR_ADMIN', 'OPS_ADMIN', 'SUPPORT_AGENT'];

/**
 * The company's own support team. HR gives this role to the people who handle issues, safety reports and feedback.
 * While nobody has it, HR handles support (and the Org admin if there is no HR).
 */
export const SUPPORT_ROLE: OrgRoleName = 'SUPPORT_AGENT';

/** Roles for people who ride or drive. */
export const EMPLOYEE_ROLES: OrgRoleName[] = ['RIDER', 'DRIVER'];

/** An admin account runs the company; it does not ride or drive. Riding and driving belong to separate employee accounts. */
export const isAdminAccount = (roles: readonly string[]) => roles.some((r) => (ADMIN_ROLES as string[]).includes(r));
export const ADMIN_ACCOUNT_MESSAGE = "This is an admin account. Riding and driving are for employee accounts. Sign in with your employee account for that.";

/** Header that selects the company (tenant) for a request. */
export const ORG_HEADER = 'x-org-id';