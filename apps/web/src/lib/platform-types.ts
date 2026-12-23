import type { BadgeTone } from "@/components/ui";
import type { OrgFeatures, OrgSettings } from "@rydo/shared";

export interface ClientStats {
  activeMembers: number;
  pendingMembers: number;
  verifiedDrivers: number;
  pendingDrivers: number;
  ridesNext7: number;
  ridesLast7: number;
  bookingsLast7: number;
  lastActivityAt: string | null;
}

export interface Client {
  id: string;
  name: string;
  slug: string;
  emailDomains: string[];
  status: "PENDING" | "ACTIVE" | "SUSPENDED";
  timezone: string;
  createdAt: string;
  features: OrgFeatures;
  maxEmployees: number | null;
  contact: { name: string | null; email: string | null; phone: string | null };
  plan: { name: string | null; seatPrice: number | null; billingCycle: import("@rydo/shared").BillingCycle };
  stats: ClientStats | null;
}

export interface ClientDetail extends Client {
  settings: OrgSettings;
  notes: string | null;
  /** Legal details from onboarding (PAN, registration ID, owner…). */
  details: Partial<import("@rydo/shared").OrgDetails>;
  admins: { membershipId: string; name: string; email: string; status: string; roles: string[]; hasPassword: boolean }[];
  offices: { id: string; name: string; address: string; lat: number; lng: number; isDefault: boolean }[];
  series: { day: string; rides: number; bookings: number }[];
  recent: { id: string; action: string; entityType: string; before: unknown; after: unknown; createdAt: string; actor: { name: string; email: string } | null }[];
  /** First-setup steps, worked out from live data. */
  setup: { key: string; label: string; done: boolean }[];
  support: { grantId: string; expiresAt: string; reason: string } | null;
}

export interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  createdAt: string;
  organization: { id: string; name: string | null } | null;
  actor: { name: string | null; email: string | null } | null;
}

/** "MEMBER_APPROVED" → "Member approved" */
export const actionLabel = (a: string) => a.charAt(0) + a.slice(1).toLowerCase().replace(/_/g, " ");

/** Client status colours: active green, on hold amber, waiting for setup blue. */
export const statusTone = (s: string): BadgeTone => (s === "ACTIVE" ? "success" : s === "SUSPENDED" ? "warning" : s === "PENDING" ? "info" : "neutral");
export const statusLabel = (s: string) => (s === "ACTIVE" ? "Active" : s === "SUSPENDED" ? "On hold" : s === "PENDING" ? "Waiting for setup" : s.charAt(0) + s.slice(1).toLowerCase());
