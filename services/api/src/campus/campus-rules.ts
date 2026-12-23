import { applyDecorators } from '@nestjs/common';
import { BUS_DOCUMENTS, type OrgRoleName } from '@rydo/shared';
import { OrgScoped, RequireFeature } from '../tenancy/decorators';

/* RYDO Campus rules that several screens share. Plain functions, so they are easy to read and test. */

/** Institute admin and transport in-charge: routes, buses, staff, roster, settings. */
export const TRANSPORT_ROLES: OrgRoleName[] = ['ORG_ADMIN', 'TRANSPORT_INCHARGE'];
/** May change students and parent access (front office too). */
export const STUDENT_ROLES: OrgRoleName[] = ['ORG_ADMIN', 'TRANSPORT_INCHARGE', 'FRONT_OFFICE'];
/** May look at the office screens; the principal only looks. */
export const VIEW_ROLES: OrgRoleName[] = ['ORG_ADMIN', 'TRANSPORT_INCHARGE', 'PRINCIPAL', 'FRONT_OFFICE'];

/** A Campus office route: inside one institute (X-Org-Id), with a valid Campus licence, for these roles. */
export const CampusOffice = (roles: OrgRoleName[]) => applyDecorators(OrgScoped(...roles), RequireFeature('campus'));

/** Today's date (YYYY-MM-DD) where the institute is. */
export const todayIn = (timeZone: string, now: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
/** A DATE column comes back as midnight UTC; this gives back "YYYY-MM-DD". */
export const isoDay = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const dbDay = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00.000Z`) : null);
/** Whole days from `from` to `to` (both YYYY-MM-DD). Negative = already past. */
export const daysUntil = (to: string, from: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** Reminders go out 30, 15 and 7 days before a paper ends; the dashboard lists anything inside 30 days. */
export const DUE_SOON_DAYS = 30;

export interface BusFacts {
  number: string;
  seats: number;
  inWorkshop: boolean;
  fitnessUntil: Date | null;
  insuranceUntil: Date | null;
  permitUntil: Date | null;
  pucUntil: Date | null;
}
export interface StaffFacts {
  name: string;
  kind: 'DRIVER' | 'ATTENDANT';
  active: boolean;
  policeCheck: 'PENDING' | 'VERIFIED' | 'FAILED';
  licenceUntil: Date | null;
  onLeaveFrom: Date | null;
  onLeaveUntil: Date | null;
}

/** Each bus paper with its end date and what that means today. */
export function busPapers(bus: BusFacts, today: string) {
  return BUS_DOCUMENTS.map(({ key, label }) => {
    const until = isoDay(bus[key]);
    const daysLeft = until ? daysUntil(until, today) : null;
    const state = until === null ? 'MISSING' : daysLeft! < 0 ? 'EXPIRED' : daysLeft! <= DUE_SOON_DAYS ? 'DUE_SOON' : 'OK';
    return { key, label, until, daysLeft, state } as const;
  });
}

/** Why this bus can't run today (empty = it can). A paper ending today is still valid today. */
export function busProblems(bus: BusFacts, today: string, studentsOnRoute = 0): string[] {
  const out: string[] = [];
  if (bus.inWorkshop) out.push(`${bus.number} is in the workshop`);
  for (const p of busPapers(bus, today)) {
    if (p.state === 'MISSING') out.push(`${bus.number} has no ${p.label.toLowerCase()} date`);
    if (p.state === 'EXPIRED') out.push(`${bus.number}'s ${p.label.toLowerCase()} ended on ${p.until}`);
  }
  if (studentsOnRoute > bus.seats) out.push(`${bus.number} has ${bus.seats} seats but the route has ${studentsOnRoute} students`);
  return out;
}

export function onLeave(s: Pick<StaffFacts, 'onLeaveFrom' | 'onLeaveUntil'>, today: string) {
  const from = isoDay(s.onLeaveFrom);
  const until = isoDay(s.onLeaveUntil);
  return !!from && !!until && from <= today && today <= until;
}

/** Why this person can't be on duty today (empty = they can). No duty without police verification; drivers also need a valid licence. */
export function staffProblems(s: StaffFacts, today: string): string[] {
  const out: string[] = [];
  if (!s.active) out.push(`${s.name} is no longer active`);
  if (s.policeCheck !== 'VERIFIED') out.push(s.policeCheck === 'FAILED' ? `${s.name} did not pass the police check` : `${s.name}'s police check is pending`);
  if (s.kind === 'DRIVER') {
    const until = isoDay(s.licenceUntil);
    if (!until) out.push(`${s.name} has no driving licence date`);
    else if (until < today) out.push(`${s.name}'s driving licence ended on ${until}`);
  }
  if (onLeave(s, today)) out.push(`${s.name} is on leave until ${isoDay(s.onLeaveUntil)}`);
  return out;
}

/** "Class 3", "3", "III", "LKG" → a number for the handover-code rule (LKG/UKG/Nursery count as 0). null = unknown, treat as young. */
export function classNumber(className: string): number | null {
  const c = className.trim().toUpperCase().replace(/^CLASS\s*/, '').replace(/^GRADE\s*/, '');
  if (/^(NURSERY|PRE[- ]?NURSERY|LKG|UKG|KG|PREP)/.test(c)) return 0;
  const n = c.match(/^(\d{1,2})/);
  if (n) return Number(n[1]);
  const roman: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };
  const r = c.match(/^([IVX]{1,4})\b/);
  return r && roman[r[1]] ? roman[r[1]] : null;
}
