import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { COMPANY_ISSUE_LABEL, LICENSE_INFO, LICENSE_REMINDER_DAYS, licenseDaysLeft, licenseState, type LicenseProduct } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MESSAGE_ADAPTER, type MessageAdapter } from '../adapters/message.adapter';
import { env } from '../config/env';

const fmtDay = (d: Date, tz = 'Asia/Kolkata') => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz });
const monthName = (d: Date) => d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export interface MonthlyReport {
  month: string; // YYYY-MM
  employees: number;
  joined: number;
  drivers: number;
  ridesOffered: number;
  ridesCompleted: number;
  seatsBooked: number;
  issuesRaised: number;
  issuesSolved: number;
}

/**
 * RYDO looking after its clients without anyone pressing a button: licence end-date reminders,
 * the monthly report to org admins, and the data a company takes with it (export) or asks us to erase (delete).
 */
@Injectable()
export class ClientCareService {
  private readonly log = new Logger('ClientCare');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
  ) {}

  /** Active org admins of one company. */
  admins(organizationId: string) {
    return this.prisma.membership
      .findMany({ where: { organizationId, status: 'ACTIVE', roles: { some: { role: 'ORG_ADMIN' } } }, select: { user: { select: { email: true, name: true } } } })
      .then((rows) => rows.map((r) => r.user));
  }

  private async mail(to: { email: string; name: string | null }[], subject: string, lines: (name: string) => string[]) {
    let sent = 0;
    for (const p of to) {
      await this.messages
        .sendEmail({ to: p.email, subject, text: [...lines(p.name ?? 'there'), '', '— Team RYDO'].join('\n') })
        .then(() => sent++)
        .catch((e: Error) => this.log.warn(`Email to org admin failed: ${e.message}`));
    }
    return sent;
  }

  /**
   * Daily: email the org admins 30, 7 and 1 day(s) before a licence ends. Each stage is sent once;
   * renewing or changing the end date clears it (see PlatformLicensesController).
   */
  async licenceReminders(now = new Date()) {
    const horizon = new Date(now.getTime() + (LICENSE_REMINDER_DAYS[0] + 1) * 86_400_000);
    const due = await this.prisma.license.findMany({
      where: { status: 'ACTIVE', expiresAt: { gt: now, lte: horizon }, organization: { status: 'ACTIVE' } },
      include: { organization: { select: { id: true, name: true, timezone: true } } },
    });
    let sent = 0;
    for (const l of due) {
      if (licenseState(l, now) !== 'ACTIVE') continue;
      const left = licenseDaysLeft(l, now)!;
      // The smallest stage we have reached: 12 days left → the 30-day stage; 5 days left → the 7-day stage.
      const stage = [...LICENSE_REMINDER_DAYS].reverse().find((d) => left <= d);
      if (!stage || (l.remindedDays !== null && l.remindedDays <= stage)) continue;
      const to = await this.admins(l.organizationId);
      const product = LICENSE_INFO[l.product as LicenseProduct].label;
      const n = await this.mail(to, `Your ${product} licence ends in ${left} day${left === 1 ? '' : 's'}`, (name) => [
        `Hi ${name},`,
        '',
        `The ${product} licence for ${l.organization.name} ends on ${fmtDay(l.expiresAt!, l.organization.timezone)}.`,
        'After that date your employees cannot use it. Reply to this email or raise a company issue in RYDO to renew.',
      ]);
      await this.prisma.license.update({ where: { id: l.id }, data: { remindedDays: stage } });
      await this.audit.log({ organizationId: l.organizationId, actorUserId: null, action: 'LICENSE_REMINDER_SENT', entityType: 'license', entityId: l.id, after: { product: l.product, daysLeft: left, to: n } });
      sent++;
    }
    return { reminded: sent };
  }

  /** The numbers for one company and one calendar month (UTC month bounds, close enough for a summary). */
  async report(organizationId: string, monthStart: Date): Promise<MonthlyReport> {
    const end = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1));
    const [r] = await this.prisma.$queryRaw<Omit<MonthlyReport, 'month'>[]>`
      SELECT
        (SELECT count(*)::int FROM memberships m WHERE m.organization_id = ${organizationId}::uuid AND m.status = 'ACTIVE') AS employees,
        (SELECT count(*)::int FROM memberships m WHERE m.organization_id = ${organizationId}::uuid AND m.created_at >= ${monthStart} AND m.created_at < ${end}) AS joined,
        (SELECT count(*)::int FROM driver_profiles d JOIN memberships m ON m.id = d.membership_id WHERE m.organization_id = ${organizationId}::uuid AND d.status = 'VERIFIED') AS drivers,
        (SELECT count(*)::int FROM rides r WHERE r.organization_id = ${organizationId}::uuid AND r.status <> 'CANCELLED' AND r.depart_at >= ${monthStart} AND r.depart_at < ${end}) AS "ridesOffered",
        (SELECT count(*)::int FROM rides r WHERE r.organization_id = ${organizationId}::uuid AND r.status = 'COMPLETED' AND r.depart_at >= ${monthStart} AND r.depart_at < ${end}) AS "ridesCompleted",
        (SELECT count(*)::int FROM bookings b JOIN rides r ON r.id = b.ride_id WHERE r.organization_id = ${organizationId}::uuid AND r.depart_at >= ${monthStart} AND r.depart_at < ${end} AND b.status NOT IN ('CANCELLED_BY_RIDER', 'CANCELLED_BY_DRIVER')) AS "seatsBooked",
        (SELECT count(*)::int FROM company_issues i WHERE i.organization_id = ${organizationId}::uuid AND i.created_at >= ${monthStart} AND i.created_at < ${end}) AS "issuesRaised",
        (SELECT count(*)::int FROM company_issues i WHERE i.organization_id = ${organizationId}::uuid AND i.resolved_at >= ${monthStart} AND i.resolved_at < ${end}) AS "issuesSolved"`;
    return { month: monthStart.toISOString().slice(0, 7), ...r };
  }

  /**
   * Email one company's org admins the report for the month before `now`. Sent once per month unless `force`
   * (the "Send now" button). Returns null when it was already sent or nobody can receive it.
   */
  async sendReport(organizationId: string, opts: { now?: Date; force?: boolean; actorUserId?: string | null } = {}) {
    const now = opts.now ?? new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const month = monthStart.toISOString().slice(0, 7);
    if (!opts.force) {
      const done = await this.prisma.auditLog.findFirst({ where: { organizationId, action: 'MONTHLY_REPORT_SENT', after: { path: ['month'], equals: month } }, select: { id: true } });
      if (done) return null;
    }
    const [org, to, r, licences] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true, timezone: true } }),
      this.admins(organizationId),
      this.report(organizationId, monthStart),
      this.prisma.license.findMany({ where: { organizationId, status: 'ACTIVE' } }),
    ]);
    if (!org || !to.length) return null;
    const ending = licences.filter((l) => {
      const d = licenseDaysLeft(l, now);
      return d !== null && d >= 0 && d <= 45;
    });
    const label = monthName(monthStart);
    const n = await this.mail(to, `${org.name} on RYDO: your ${label} report`, (name) => [
      `Hi ${name},`,
      '',
      `Here is how ${org.name} used RYDO in ${label}.`,
      '',
      `Employees on RYDO: ${r.employees} (${r.joined} joined this month)`,
      `Verified drivers: ${r.drivers}`,
      `Rides offered: ${r.ridesOffered} (${r.ridesCompleted} completed)`,
      `Seats booked: ${r.seatsBooked}`,
      `Company issues: ${r.issuesRaised} raised, ${r.issuesSolved} solved`,
      ...(ending.length ? ['', ...ending.map((l) => `Note: your ${LICENSE_INFO[l.product as LicenseProduct].label} licence ends on ${fmtDay(l.expiresAt!, org.timezone)}.`)] : []),
      '',
      `Full details: ${env().WEB_ORIGIN.split(',')[0]}/sign-in`,
    ]);
    await this.audit.log({ organizationId, actorUserId: opts.actorUserId ?? null, action: 'MONTHLY_REPORT_SENT', entityType: 'organization', entityId: organizationId, after: { month, to: n } });
    return { month, sentTo: n, report: r };
  }

  /** 1st of the month: every active client gets last month's report. */
  async monthlyReports(now = new Date()) {
    const orgs = await this.prisma.organization.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
    let sent = 0;
    for (const o of orgs) if (await this.sendReport(o.id, { now }).catch((e: Error) => this.log.error(`Report ${o.id}: ${e.message}`))) sent++;
    return { sent };
  }

  /** Everything RYDO holds about one company, in one JSON file the client can keep. */
  async exportData(organizationId: string) {
    const by = { organizationId };
    const [org, offices, departments, members, licences, invoices, issues, rides, audit] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: organizationId } }),
      this.prisma.$queryRaw<object[]>`SELECT name, address, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng, is_default AS "isDefault" FROM offices WHERE organization_id = ${organizationId}::uuid ORDER BY name`,
      this.prisma.department.findMany({ where: by, select: { name: true, createdAt: true }, orderBy: { name: 'asc' } }),
      this.prisma.membership.findMany({
        where: by,
        select: { status: true, createdAt: true, user: { select: { name: true, email: true, phone: true } }, roles: { select: { role: true } }, department: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.license.findMany({ where: by, select: { product: true, status: true, startsAt: true, expiresAt: true, notes: true } }),
      this.prisma.invoice.findMany({ where: by, select: { number: true, periodStart: true, periodEnd: true, seats: true, seatPrice: true, amount: true, dueAt: true, status: true, paidAt: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.companyIssue.findMany({ where: by, select: { type: true, priority: true, description: true, status: true, resolution: true, createdAt: true, resolvedAt: true, replies: { select: { fromRydo: true, body: true, createdAt: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.$queryRaw<object[]>`
        SELECT to_char(date_trunc('month', r.depart_at), 'YYYY-MM') AS month, count(*)::int AS rides,
          count(*) FILTER (WHERE r.status = 'COMPLETED')::int AS completed,
          coalesce(sum(b.seats), 0)::int AS seats
        FROM rides r
        LEFT JOIN LATERAL (
          SELECT count(*) AS seats FROM bookings b WHERE b.ride_id = r.id AND b.status NOT IN ('CANCELLED_BY_RIDER', 'CANCELLED_BY_DRIVER')
        ) b ON true
        WHERE r.organization_id = ${organizationId}::uuid AND r.status <> 'CANCELLED'
        GROUP BY 1 ORDER BY 1`,
      this.prisma.auditLog.findMany({ where: by, select: { action: true, entityType: true, createdAt: true }, orderBy: { id: 'desc' }, take: 5000 }),
    ]);
    if (!org) return null;
    return {
      exportedAt: new Date().toISOString(),
      company: {
        name: org.name,
        slug: org.slug,
        status: org.status,
        emailDomains: org.emailDomains,
        timezone: org.timezone,
        contact: { name: org.contactName, email: org.contactEmail, phone: org.contactPhone },
        details: org.details,
        settings: org.settings,
        features: org.features,
        seatLimit: org.maxEmployees,
        plan: { name: org.planName, seatPrice: org.seatPrice, billingCycle: org.billingCycle },
        createdAt: org.createdAt,
      },
      offices,
      departments,
      people: members.map((m) => ({ name: m.user.name, email: m.user.email, phone: m.user.phone, status: m.status, roles: m.roles.map((r) => r.role), department: m.department?.name ?? null, joinedAt: m.createdAt })),
      licences,
      invoices,
      companyIssues: issues.map((i) => ({ ...i, type: COMPANY_ISSUE_LABEL[i.type] })),
      ridesByMonth: rides,
      activity: audit,
    };
  }

  /**
   * Erases one company and everything that belongs to it, in one transaction. People whose only company it was
   * are erased too. RYDO keeps a single line in its own (platform) activity log saying the company was deleted.
   */
  async deleteCompany(organizationId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const id = Prisma.sql`${organizationId}::uuid`;
        const people = (await tx.membership.findMany({ where: { organizationId }, select: { userId: true } })).map((m) => m.userId);
        const rides = Prisma.sql`(SELECT id FROM rides WHERE organization_id = ${id})`;
        const members = Prisma.sql`(SELECT id FROM memberships WHERE organization_id = ${id})`;
        const steps: Prisma.Sql[] = [
          // Rows that hang off a ride or a membership rather than the company itself.
          Prisma.sql`DELETE FROM vehicle_locations WHERE ride_id IN ${rides}`,
          Prisma.sql`DELETE FROM trip_shares WHERE ride_id IN ${rides}`,
          Prisma.sql`DELETE FROM ride_stops WHERE ride_id IN ${rides}`,
          Prisma.sql`DELETE FROM ride_events WHERE ride_id IN ${rides}`,
          Prisma.sql`DELETE FROM messages WHERE organization_id = ${id} OR ride_id IN ${rides}`,
          Prisma.sql`DELETE FROM ratings WHERE organization_id = ${id} OR ride_id IN ${rides}`,
          Prisma.sql`DELETE FROM calendar_entries WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM sos_events WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM issue_reports WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM bookings WHERE organization_id = ${id} OR ride_id IN ${rides}`,
          Prisma.sql`DELETE FROM ride_requests WHERE organization_id = ${id} OR ride_id IN ${rides}`,
          Prisma.sql`DELETE FROM waitlist_entries WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM rides WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM ride_plans WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM commute_days WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM feedback WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM surveys WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM documents WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM vehicles WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM driver_profiles WHERE membership_id IN ${members}`,
          Prisma.sql`DELETE FROM saved_places WHERE membership_id IN ${members}`,
          Prisma.sql`DELETE FROM membership_roles WHERE membership_id IN ${members}`,
          Prisma.sql`DELETE FROM calendar_connections WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM employee_registrations WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM org_invites WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM user_blocks WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM notifications WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM support_grants WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM company_issues WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM invoices WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM licenses WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM memberships WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM departments WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM offices WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM onboarding_inquiries WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM audit_logs WHERE organization_id = ${id}`,
          Prisma.sql`DELETE FROM organizations WHERE id = ${id}`,
        ];
        for (const s of steps) await tx.$executeRaw(s);
        // People left with no company and no RYDO staff role.
        const gone = people.length
          ? (await tx.user.findMany({ where: { id: { in: people }, memberships: { none: {} }, platformRoles: { none: {} } }, select: { id: true } })).map((u) => u.id)
          : [];
        if (gone.length) {
          await tx.session.deleteMany({ where: { userId: { in: gone } } });
          await tx.deviceToken.deleteMany({ where: { userId: { in: gone } } });
          await tx.emergencyContact.deleteMany({ where: { userId: { in: gone } } });
          await tx.notification.deleteMany({ where: { userId: { in: gone } } });
          await tx.user.deleteMany({ where: { id: { in: gone } } });
        }
        return { peopleErased: gone.length };
      },
      { timeout: 60_000 },
    );
  }
}
