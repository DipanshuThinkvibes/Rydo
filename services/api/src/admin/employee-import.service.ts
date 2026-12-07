import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IMPORT_ROLES, type EmployeeImport, type ImportResult, type ImportRoleWord, type ImportRow, type ImportRowResult } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MESSAGE_ADAPTER, type MessageAdapter } from '../adapters/message.adapter';
import { JOB_QUEUE, type JobQueue } from '../adapters/job-queue';
import { AppError } from '../common/app-error';
import { env } from '../config/env';

const NAME = /^\p{L}[\p{L} .'-]{1,79}$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMPLOYEE_ID = /^[A-Za-z0-9][A-Za-z0-9\-_/.]{0,19}$/;
const PHONE = /^[6-9]\d{9}$/;

/** "Org Admin", "org_admin", "HR" and "Rider" all read as a role word. */
function roleWord(raw: string | undefined): ImportRoleWord | null {
  const r = (raw ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (!r || r === 'rider' || r === 'employee') return 'employee';
  if (r === 'orgadmin' || r === 'org admin' || r === 'admin') return 'org admin';
  if (r === 'hr admin') return 'hr';
  if (r === 'ops admin' || r === 'operations') return 'ops';
  return r in IMPORT_ROLES ? (r as ImportRoleWord) : null;
}

interface Who {
  /** Who uploads: the company's HR or Org admin, or RYDO's Super Admin. */
  kind: 'ORG' | 'PLATFORM';
  userId: string;
  /** The uploader's own membership in the company (company side only). */
  membershipId?: string;
  /** The role words this uploader may give. */
  allowed: readonly ImportRoleWord[];
}

interface Ready {
  r: ImportRowResult;
  employeeId: string | null;
  designation: string | null;
  office: string | null;
  phone: string | null;
  managerName: string | null;
  managerEmail: string | null;
}

/**
 * Adds many employees to one company from an import file, for HR (company side) and the Super Admin (RYDO side).
 * Every row is checked first; nothing is changed on a dry run. People get an active account and an email; there are no
 * passwords in the file, they sign in with an email code.
 */
@Injectable()
export class EmployeeImportService {
  private readonly log = new Logger(EmployeeImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
    @Inject(JOB_QUEUE) private readonly jobs: JobQueue,
  ) {}

  async run(organizationId: string, who: Who, input: EmployeeImport): Promise<ImportResult> {
    const createTeams = input.createTeams;
    const [org, teams, offices, active] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true, emailDomains: true, maxEmployees: true } }),
      this.prisma.department.findMany({ where: { organizationId }, select: { id: true, name: true } }),
      this.prisma.office.findMany({ where: { organizationId }, select: { name: true } }),
      this.prisma.membership.count({ where: { organizationId, status: 'ACTIVE' } }),
    ]);
    if (!org) throw new AppError('NOT_FOUND', 'Company not found.', 404);
    const domains = org.emailDomains.map((d) => d.toLowerCase());
    const teamBy = new Map(teams.map((t) => [t.name.toLowerCase(), t]));
    const officeBy = new Map(offices.map((o) => [o.name.toLowerCase(), o.name]));
    const newTeams = new Map<string, string>(); // lower case → name as written in the file
    const missingTeams = new Map<string, string>(); // teams that do not exist and will not be made

    // Who already has a RYDO account (one query for the whole file).
    const emails = [...new Set(input.rows.map((x) => (x.email ?? '').trim().toLowerCase()).filter(Boolean))];
    const existing = await this.prisma.user.findMany({ where: { email: { in: emails, mode: 'insensitive' } }, select: { email: true, memberships: { where: { organizationId }, select: { id: true } } } });
    const known = new Map(existing.map((u) => [u.email.toLowerCase(), u.memberships.length > 0]));

    const seen = new Map<string, number>();
    const ready: Ready[] = [];
    const rows = input.rows.map((raw, i) => this.check(raw, i + 2, { domains, teamBy, officeBy, newTeams, missingTeams, createTeams, who, known, seen, ready }));

    const result = (dryRun: boolean): ImportResult => ({
      dryRun,
      rows,
      counts: {
        ready: rows.filter((x) => x.status === 'READY').length,
        added: rows.filter((x) => x.status === 'ADDED').length,
        skipped: rows.filter((x) => x.status === 'SKIPPED').length,
        errors: rows.filter((x) => x.status === 'ERROR').length,
      },
      newTeams: [...newTeams.values()],
      missingTeams: [...missingTeams.values()],
      seats: { limit: org.maxEmployees, active },
    });
    if (input.dryRun || !ready.length) return result(input.dryRun);

    if (org.maxEmployees != null && active + ready.length > org.maxEmployees) {
      throw new AppError('SEAT_LIMIT', `The plan allows ${org.maxEmployees} active people. ${active} are active now, so ${org.maxEmployees - active} more can be added, not ${ready.length}. Remove some rows or ask RYDO for more seats.`, 409);
    }

    const now = new Date();
    const people = ready.map((x) => ({ ...x, userId: randomUUID(), membershipId: randomUUID() }));
    try {
      await this.prisma.$transaction(async (tx) => {
        if (newTeams.size) {
          await tx.department.createMany({ data: [...newTeams.values()].map((name) => ({ organizationId, name })), skipDuplicates: true });
          for (const t of await tx.department.findMany({ where: { organizationId }, select: { id: true, name: true } })) teamBy.set(t.name.toLowerCase(), t);
        }
        await tx.user.createMany({ data: people.map((p) => ({ id: p.userId, email: p.r.email, name: p.r.name, phone: p.phone })) });
        await tx.membership.createMany({
          data: people.map((p) => ({
            id: p.membershipId,
            organizationId,
            userId: p.userId,
            status: 'ACTIVE' as const,
            joinedVia: 'ADDED_BY_ADMIN' as const,
            employeeCode: p.employeeId,
            departmentId: p.r.team ? (teamBy.get(p.r.team.toLowerCase())?.id ?? null) : null,
            decidedById: who.membershipId ?? null,
            decidedAt: now,
          })),
        });
        await tx.membershipRole.createMany({ data: people.map((p) => ({ membershipId: p.membershipId, role: IMPORT_ROLES[p.r.role] })) });
        await tx.employeeRegistration.createMany({
          data: people.map((p) => ({
            organizationId,
            userId: p.userId,
            membershipId: p.membershipId,
            fullName: p.r.name,
            phone: p.phone,
            idType: null,
            idLast4: null,
            employeeId: p.employeeId,
            designation: p.designation,
            department: p.r.team,
            office: p.office,
            managerName: p.managerName,
            managerEmail: p.managerEmail,
          })),
        });
        for (const t of newTeams.values()) {
          const d = teamBy.get(t.toLowerCase());
          if (d) await this.audit.log({ organizationId, actorUserId: who.userId, action: 'DEPARTMENT_CREATED', entityType: 'department', entityId: d.id, after: { name: d.name, from: 'import' } }, tx);
        }
        await this.audit.log(
          { organizationId, actorUserId: who.userId, action: 'EMPLOYEES_IMPORTED', entityType: 'organization', entityId: organizationId, after: { added: people.length, skipped: rows.length - people.length, by: who.kind === 'PLATFORM' ? 'RYDO' : 'COMPANY', newTeams: [...newTeams.values()] } },
          tx,
        );
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new AppError('CONFLICT', 'Someone in the file got a RYDO account while you were importing. Check the file again and import.', 409);
      }
      throw e;
    }
    for (const x of ready) x.r.status = 'ADDED';

    // Each new person hears how to get in. The emails go out in the background (one at a time), so a big file answers
    // at once; a failed email must not undo the import.
    await this.jobs
      .send('employees.welcome', { organizationId, membershipIds: people.map((x) => x.membershipId) })
      .catch((e) => this.log.error(`Could not queue welcome emails for ${organizationId}: ${(e as Error).message}`));
    return result(false);
  }

  /** The background job: emails each imported person how to sign in, one at a time. One failure does not stop the rest. */
  async sendWelcome(organizationId: string, membershipIds: string[]) {
    const [org, members] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true } }),
      this.prisma.membership.findMany({ where: { organizationId, id: { in: membershipIds } }, select: { user: { select: { name: true, email: true } }, department: { select: { name: true } } } }),
    ]);
    if (!org) return { sent: 0, failed: 0 };
    const signIn = `${env().WEB_ORIGIN.split(',')[0]}/sign-in`;
    let sent = 0;
    let failed = 0;
    for (const m of members) {
      try {
        await this.messages.sendEmail({
          to: m.user.email,
          subject: `You've been added to ${org.name} on RYDO`,
          text: [
            `Hi ${m.user.name},`,
            '',
            `${org.name} has added you to RYDO, the company carpool app${m.department ? `, in the ${m.department.name} team` : ''}.`,
            '',
            `Sign in: ${signIn}`,
            `Use your work email (${m.user.email}) and choose "Sign in with an email code". You can set a password later with "Forgot password".`,
            '',
            '— Team RYDO',
          ].join('\n'),
        });
        sent++;
      } catch (e) {
        failed++;
        this.log.warn(`Welcome email to a person imported into ${organizationId} failed: ${(e as Error).message}`);
      }
    }
    return { sent, failed };
  }

  /** Checks one row and says what would happen to it. Fine rows are added to `ready`. */
  private check(
    raw: ImportRow,
    line: number,
    c: {
      domains: string[];
      teamBy: Map<string, { id: string; name: string }>;
      officeBy: Map<string, string>;
      newTeams: Map<string, string>;
      missingTeams: Map<string, string>;
      createTeams: boolean;
      who: Who;
      known: Map<string, boolean>;
      seen: Map<string, number>;
      ready: Ready[];
    },
  ): ImportRowResult {
    const t = (k: keyof ImportRow) => (raw[k] ?? '').trim().replace(/\s+/g, ' ');
    const problems: string[] = [];
    const name = t('name');
    const email = t('email').toLowerCase();
    const role = roleWord(raw.role);
    let team: string | null = t('team') || null;
    let newTeam: string | null = null;
    let missing: string | null = null; // a team that does not exist (and will not be made)

    if (!name) problems.push('Name is missing.');
    else if (!NAME.test(name)) problems.push('Name should be letters only (2 to 80).');
    if (!email) problems.push('Work email is missing.');
    else if (!EMAIL.test(email)) problems.push('Work email is not a valid email.');
    else if (!c.domains.includes(email.split('@')[1])) problems.push(`Work email must end with @${c.domains.join(' or @')}.`);

    if (!role) problems.push(`Role "${t('role')}" is not known. Use ${c.who.allowed.join(', ')}.`);
    else if (!c.who.allowed.includes(role)) {
      problems.push(role === 'org admin' ? 'Only RYDO can add an Org admin. Use employee instead.' : `Only your Org admin can give the "${role}" role. Use ${c.who.allowed.join(' or ')}.`);
    }

    if (team) {
      const found = c.teamBy.get(team.toLowerCase());
      if (found) team = found.name;
      else if (c.createTeams) {
        // Made only for rows that are added, so a row with a mistake does not leave an empty team behind.
        if (team.length > 80) problems.push('Team name is too long (80 at most).');
        else newTeam = team = c.newTeams.get(team.toLowerCase()) ?? team;
      } else {
        missing = team;
        problems.push(`Team "${team}" does not exist. Add it, or tick "Create missing teams".`);
      }
    }

    const employeeId = t('employeeId') || null;
    if (employeeId && !EMPLOYEE_ID.test(employeeId)) problems.push('Employee ID should be letters, numbers and - _ / . only (20 at most).');
    const designation = t('designation') || null;
    if (designation && designation.length > 80) problems.push('Designation is too long (80 at most).');
    let office = t('office') || null;
    if (office) {
      if (c.officeBy.size) {
        const o = c.officeBy.get(office.toLowerCase());
        if (o) office = o;
        else problems.push(`Office "${office}" is not one of this company's offices (${[...c.officeBy.values()].join(', ')}).`);
      } else if (office.length > 120) problems.push('Office is too long (120 at most).');
    }
    let phone: string | null = t('phone').replace(/\D/g, '').slice(-10) || null;
    if (phone && !PHONE.test(phone)) {
      problems.push('Phone should be a 10-digit Indian mobile number.');
      phone = null;
    }
    const managerName = t('managerName') || null;
    if (managerName && !NAME.test(managerName)) problems.push('Manager name should be letters only (2 to 80).');
    const managerEmail = t('managerEmail').toLowerCase() || null;
    if (managerEmail) {
      if (!EMAIL.test(managerEmail) || !c.domains.includes(managerEmail.split('@')[1])) problems.push(`Manager email must be a valid @${c.domains[0]} address.`);
      else if (managerEmail === email) problems.push('Manager email cannot be the person’s own email.');
    }

    const r: ImportRowResult = { line, name, email, team, role: role ?? 'employee', status: 'ERROR', problems };
    // List a missing team only when it is the row's one problem: making that team is then all the row needs.
    if (missing && problems.length === 1 && !c.known.has(email) && !c.seen.has(email) && !c.missingTeams.has(missing.toLowerCase())) c.missingTeams.set(missing.toLowerCase(), missing);
    if (problems.length) return r;

    const twin = c.seen.get(email);
    if (twin) {
      r.problems.push(`Same email as line ${twin}.`);
      return r;
    }
    c.seen.set(email, line);
    if (c.known.has(email)) {
      r.status = 'SKIPPED';
      r.problems.push(c.known.get(email) ? 'Already in this company.' : 'Already has a RYDO account.');
      return r;
    }
    r.status = 'READY';
    if (newTeam && !c.newTeams.has(newTeam.toLowerCase())) c.newTeams.set(newTeam.toLowerCase(), newTeam);
    c.ready.push({ r, employeeId, designation, office, phone, managerName, managerEmail });
    return r;
  }
}
