import { Controller, Get } from '@nestjs/common';
import { applyLicenses, LICENSE_INCLUDES, LICENSE_INFO, licenseDaysLeft, licenseState, ORG_DETAIL_LABEL, ORG_FEATURE_INFO, orgFeatures, type LicenseProduct, type OrgDetails } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { Org, type OrgContext } from '../common/request-context';
import { OrgScoped } from '../tenancy/decorators';


/**
 * The Org admin's view of the company's account with RYDO: plan, seats, licences, bills and this month in numbers.
 * Read-only: RYDO sets the plan, licences and bills. One screen, one request, queries run in parallel.
 */
@Controller('admin/company-account')
export class CompanyAccountController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @OrgScoped('ORG_ADMIN')
  async get(@Org() org: OrgContext) {
    const id = org.organizationId;
    const [company, active, pending, teams, offices, licences, invoices, openIssues, [month]] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({
        where: { id },
        select: { name: true, createdAt: true, emailDomains: true, timezone: true, details: true, features: true, planName: true, seatPrice: true, billingCycle: true, maxEmployees: true, contactName: true, contactEmail: true, contactPhone: true },
      }),
      this.prisma.membership.count({ where: { organizationId: id, status: 'ACTIVE' } }),
      this.prisma.membership.count({ where: { organizationId: id, status: 'PENDING' } }),
      this.prisma.department.count({ where: { organizationId: id } }),
      this.prisma.office.findMany({ where: { organizationId: id }, select: { name: true, address: true, isDefault: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] }),
      this.prisma.license.findMany({ where: { organizationId: id }, orderBy: { product: 'asc' } }),
      this.prisma.invoice.findMany({ where: { organizationId: id, status: { not: 'CANCELLED' } }, orderBy: { periodStart: 'desc' }, take: 24 }),
      this.prisma.companyIssue.count({ where: { organizationId: id, status: { not: 'RESOLVED' } } }),
      this.prisma.$queryRaw<{ from: string; joined: number; ridesOffered: number; tripsCompleted: number; activeRiders: number; activeDrivers: number; sharedKm: number }[]>`
        WITH o AS (SELECT timezone AS tz, date_trunc('month', now() AT TIME ZONE timezone)::date AS start FROM organizations WHERE id = ${id}::uuid),
        rr AS (SELECT r.* FROM rides r, o WHERE r.organization_id = ${id}::uuid AND (r.depart_at AT TIME ZONE o.tz)::date >= o.start),
        bb AS (SELECT b.*, rr.distance_meters FROM bookings b JOIN rr ON rr.id = b.ride_id WHERE b.status = 'COMPLETED')
        SELECT to_char((SELECT start FROM o), 'YYYY-MM-DD') AS "from",
          (SELECT count(*)::int FROM memberships m, o WHERE m.organization_id = ${id}::uuid AND m.status = 'ACTIVE' AND (m.created_at AT TIME ZONE o.tz)::date >= o.start) AS joined,
          (SELECT count(*)::int FROM rr WHERE status <> 'CANCELLED') AS "ridesOffered",
          (SELECT count(*)::int FROM bb) AS "tripsCompleted",
          (SELECT count(DISTINCT rider_membership_id)::int FROM bb) AS "activeRiders",
          (SELECT count(DISTINCT driver_membership_id)::int FROM rr WHERE status = 'COMPLETED') AS "activeDrivers",
          (SELECT COALESCE(round(sum(distance_meters * seats) / 1000.0), 0)::int FROM bb) AS "sharedKm"`,
    ]);

    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const bills = invoices.map((i) => ({
      number: i.number,
      periodStart: i.periodStart,
      periodEnd: i.periodEnd,
      seats: i.seats,
      seatPrice: i.seatPrice,
      amount: i.amount,
      dueAt: i.dueAt,
      status: i.status === 'SENT' && i.dueAt.toISOString().slice(0, 10) < today ? 'OVERDUE' : i.status,
      paidAt: i.paidAt,
    }));
    const unpaid = bills.filter((b) => b.status !== 'PAID');

    return {
      data: {
        company: {
          name: company.name,
          since: company.createdAt,
          teams,
          offices,
          emailDomains: company.emailDomains,
          timezone: company.timezone,
          // Legal details from onboarding, in a fixed order with labels. Empty ones are left out.
          details: (Object.keys(ORG_DETAIL_LABEL) as (keyof OrgDetails)[])
            .map((k) => ({ key: k, label: ORG_DETAIL_LABEL[k], value: (company.details as Partial<Record<keyof OrgDetails, unknown>>)?.[k] }))
            .filter((d) => d.value !== undefined && d.value !== null && d.value !== '')
            .map((d) => ({ ...d, value: String(d.value) })),
        },
        // Extra switches RYDO turned on for this company (the products themselves are the licences).
        extras: (() => {
          const on = applyLicenses(orgFeatures(company.features), licences, now);
          return (['womenOnly', 'autoAcceptTeam', 'costShare'] as const).map((k) => ({ label: ORG_FEATURE_INFO[k].label, hint: ORG_FEATURE_INFO[k].hint, on: on[k] }));
        })(),
        plan: { name: company.planName, seatPrice: company.seatPrice, billingCycle: company.billingCycle },
        seats: { active, pending, limit: company.maxEmployees },
        contact: { name: company.contactName, email: company.contactEmail, phone: company.contactPhone },
        licences: licences.map((l) => ({
          product: l.product,
          label: LICENSE_INFO[l.product as LicenseProduct].label,
          includes: LICENSE_INCLUDES[l.product as LicenseProduct],
          state: licenseState(l, now),
          startsAt: l.startsAt,
          expiresAt: l.expiresAt,
          daysLeft: licenseDaysLeft(l, now),
          reason: l.status === 'ACTIVE' ? null : l.statusReason,
        })),
        bills,
        due: { count: unpaid.length, amount: unpaid.reduce((s, b) => s + b.amount, 0), overdue: unpaid.filter((b) => b.status === 'OVERDUE').length },
        openIssues,
        month,
      },
    };
  }
}
