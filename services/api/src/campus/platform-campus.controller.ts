import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { campusAddOnsSchema, campusSettings, licenseDaysLeft, licenseState, type CampusAddOn } from '@rydo/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, type AuthContext } from '../common/request-context';
import { PlatformAdmin } from '../tenancy/decorators';

const instituteSelect = {
  id: true, name: true, slug: true, kind: true, status: true, campusSettings: true, contactName: true, contactEmail: true, createdAt: true,
  licenses: { where: { product: 'CAMPUS' }, select: { product: true, status: true, startsAt: true, expiresAt: true, seatLimit: true, vehicleLimit: true, addOns: true, statusReason: true } },
} satisfies Prisma.OrganizationSelect;

/**
 * RYDO owner console for Campus: R-01 Institutes and R-02 Institute licence.
 * Counts only: RYDO never sees a student's name or a parent's details here.
 * Issue, renew, pause and revoke use the normal licence routes (/admin/platform/organizations/:id/licenses/CAMPUS).
 */
@Controller('admin/platform/campus')
@PlatformAdmin()
export class PlatformCampusController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async counts(ids: string[]) {
    const where = { organizationId: { in: ids } };
    const [students, buses, routes, parents] = await Promise.all([
      this.prisma.student.groupBy({ by: ['organizationId'], where: { ...where, transport: 'ACTIVE' }, _count: { _all: true } }),
      this.prisma.campusBus.groupBy({ by: ['organizationId'], where, _count: { _all: true } }),
      this.prisma.campusRoute.groupBy({ by: ['organizationId'], where: { ...where, active: true }, _count: { _all: true } }),
      this.prisma.guardianLink.groupBy({ by: ['organizationId'], where: { ...where, status: { not: 'REMOVED' } }, _count: { _all: true } }),
    ]);
    const of = (rows: { organizationId: string; _count: { _all: number } }[], id: string) => rows.find((r) => r.organizationId === id)?._count._all ?? 0;
    return (id: string) => ({ students: of(students, id), buses: of(buses, id), routes: of(routes, id), parents: of(parents, id) });
  }

  private shape(
    o: { id: string; name: string; slug: string; kind: string; status: string; campusSettings: unknown; contactName: string | null; contactEmail: string | null; createdAt: Date; licenses: { product: string; status: string; startsAt: Date; expiresAt: Date | null; seatLimit: number | null; vehicleLimit: number | null; addOns: string[]; statusReason: string | null }[] },
    count: ReturnType<Awaited<ReturnType<PlatformCampusController['counts']>>>,
  ) {
    const l = o.licenses[0];
    return {
      id: o.id,
      name: o.name,
      slug: o.slug,
      kind: o.kind,
      status: o.status,
      contact: { name: o.contactName, email: o.contactEmail },
      createdAt: o.createdAt,
      goLiveAt: campusSettings(o.campusSettings).goLiveAt,
      license: l
        ? { state: licenseState(l), startsAt: l.startsAt, expiresAt: l.expiresAt, daysLeft: licenseDaysLeft(l), seatLimit: l.seatLimit, vehicleLimit: l.vehicleLimit, addOns: l.addOns as CampusAddOn[], statusReason: l.statusReason }
        : { state: 'NONE' as const },
      counts: count,
    };
  }

  /** R-01: every school and college, with its Campus licence and how much it uses. */
  @Get('institutes')
  async institutes() {
    const orgs = await this.prisma.organization.findMany({ where: { kind: { in: ['SCHOOL', 'COLLEGE'] }, status: { not: 'PENDING' } }, select: instituteSelect, orderBy: { name: 'asc' } });
    const count = await this.counts(orgs.map((o) => o.id));
    return { data: orgs.map((o) => this.shape(o, count(o.id))) };
  }

  /** R-02: one institute's licence page. */
  @Get('institutes/:id')
  async institute(@Param('id', ParseUUIDPipe) id: string) {
    const o = await this.prisma.organization.findFirst({ where: { id, kind: { in: ['SCHOOL', 'COLLEGE'] } }, select: instituteSelect });
    if (!o) throw new AppError('NOT_FOUND', 'Institute not found.', 404);
    const [count, support] = await Promise.all([
      this.counts([id]),
      this.prisma.supportGrant.findMany({ where: { organizationId: id }, orderBy: { createdAt: 'desc' }, take: 5, select: { reason: true, createdAt: true, expiresAt: true, endedAt: true } }),
    ]);
    return { data: { ...this.shape(o, count(id)), support } };
  }

  /** Switch the paid extras (Fees, SMS, RFID) on or off. Needs a Campus licence. */
  @Put('institutes/:id/add-ons')
  async addOns(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(campusAddOnsSchema)) b: z.infer<typeof campusAddOnsSchema>) {
    const l = await this.prisma.license.findFirst({ where: { organizationId: id, product: 'CAMPUS' } });
    if (!l) throw new AppError('NOT_FOUND', 'Issue the Campus licence first.', 404);
    const addOns = [...new Set(b.addOns)];
    await this.prisma.license.update({ where: { id: l.id }, data: { addOns } });
    await this.audit.log({ organizationId: id, actorUserId: auth.userId, action: 'LICENSE_ADD_ONS_CHANGED', entityType: 'license', entityId: l.id, before: { addOns: l.addOns }, after: { addOns } });
    return { data: { addOns } };
  }
}
