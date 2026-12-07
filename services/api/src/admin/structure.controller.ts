import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { departmentSchema, officeSchema, teamListQuerySchema, type OfficeInput } from '@rydo/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped, PlatformAdmin } from '../tenancy/decorators';

interface OfficeRow {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  isDefault: boolean;
}

const RYDO_ONLY = 'Offices are set up by RYDO. Contact the RYDO team to add or change them.';

/** Offices and departments of one company. Offices are changed only by the RYDO Super Admin; teams also by the company's HR and Org admin. */
class Structure {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  offices(organizationId: string) {
    return this.prisma.$queryRaw<OfficeRow[]>`
      SELECT id, name, address, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng, is_default AS "isDefault"
      FROM offices WHERE organization_id = ${organizationId}::uuid ORDER BY is_default DESC, name`;
  }

  /** Teams with their people (active and suspended), in every office or only in one (by the office people gave). */
  departments(organizationId: string, office?: string) {
    return this.prisma.$queryRaw<{ id: string; name: string; members: number }[]>`
      SELECT d.id, d.name, count(m.id)::int AS members
      FROM departments d
      LEFT JOIN memberships m ON m.department_id = d.id AND m.status IN ('ACTIVE', 'SUSPENDED')
        AND (${office ?? null}::text IS NULL OR EXISTS (SELECT 1 FROM employee_registrations r WHERE r.membership_id = m.id AND lower(r.office) = lower(${office ?? null}::text)))
      WHERE d.organization_id = ${organizationId}::uuid
      GROUP BY d.id, d.name ORDER BY d.name`;
  }

  /** People in the company with no team, for the same office filter. */
  async noTeam(organizationId: string, office?: string) {
    const [row] = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM memberships m
      WHERE m.organization_id = ${organizationId}::uuid AND m.department_id IS NULL AND m.status IN ('ACTIVE', 'SUSPENDED')
        AND (${office ?? null}::text IS NULL OR EXISTS (SELECT 1 FROM employee_registrations r WHERE r.membership_id = m.id AND lower(r.office) = lower(${office ?? null}::text)))`;
    return row.n;
  }

  createOffice(organizationId: string, actorUserId: string, b: OfficeInput) {
    return this.prisma.$transaction(async (tx) => {
      // The first office is the main one.
      const first = (await tx.office.count({ where: { organizationId } })) === 0;
      if (b.isDefault) await tx.office.updateMany({ where: { organizationId }, data: { isDefault: false } });
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO offices (id, organization_id, name, address, location, is_default)
        VALUES (gen_random_uuid(), ${organizationId}::uuid, ${b.name}, ${b.address}, ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)::geography, ${b.isDefault || first})
        RETURNING id`;
      await this.audit.log({ organizationId, actorUserId, action: 'OFFICE_CREATED', entityType: 'office', entityId: row.id, after: b }, tx);
      return row.id;
    });
  }

  updateOffice(organizationId: string, actorUserId: string, id: string, b: OfficeInput) {
    return this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.office.updateMany({ where: { organizationId }, data: { isDefault: false } });
      const n = await tx.$executeRaw`
        UPDATE offices SET name = ${b.name}, address = ${b.address}, is_default = ${b.isDefault},
          location = ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)::geography
        WHERE id = ${id}::uuid AND organization_id = ${organizationId}::uuid`;
      if (!n) throw new AppError('NOT_FOUND', 'Office not found.', 404);
      await this.audit.log({ organizationId, actorUserId, action: 'OFFICE_UPDATED', entityType: 'office', entityId: id, after: b }, tx);
    });
  }

  async deleteOffice(organizationId: string, actorUserId: string, id: string) {
    const { count } = await this.prisma.office.deleteMany({ where: { id, organizationId } });
    if (!count) throw new AppError('NOT_FOUND', 'Office not found.', 404);
    await this.audit.log({ organizationId, actorUserId, action: 'OFFICE_DELETED', entityType: 'office', entityId: id });
  }

  async createDepartment(organizationId: string, actorUserId: string, name: string) {
    const d = await this.prisma.department.create({ data: { organizationId, name } });
    await this.audit.log({ organizationId, actorUserId, action: 'DEPARTMENT_CREATED', entityType: 'department', entityId: d.id, after: { name } });
    return { id: d.id, name: d.name, members: 0 };
  }

  async renameDepartment(organizationId: string, actorUserId: string, id: string, name: string) {
    const { count } = await this.prisma.department.updateMany({ where: { id, organizationId }, data: { name } });
    if (!count) throw new AppError('NOT_FOUND', 'Team not found.', 404);
    await this.audit.log({ organizationId, actorUserId, action: 'DEPARTMENT_RENAMED', entityType: 'department', entityId: id, after: { name } });
    return { id, name };
  }

  deleteDepartment(organizationId: string, actorUserId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.department.findFirst({ where: { id, organizationId } });
      if (!d) throw new AppError('NOT_FOUND', 'Team not found.', 404);
      await tx.membership.updateMany({ where: { departmentId: id }, data: { departmentId: null } });
      await tx.department.delete({ where: { id } });
      await this.audit.log({ organizationId, actorUserId, action: 'DEPARTMENT_DELETED', entityType: 'department', entityId: id, before: { name: d.name } }, tx);
    });
  }
}

/** A company reads its offices (everyone, for pickup and drop) and teams (admins). HR and the Org admin manage teams; offices are RYDO's job. */
@Controller('admin')
export class StructureController {
  private readonly s: Structure;
  constructor(prisma: PrismaService, audit: AuditService) {
    this.s = new Structure(prisma, audit);
  }

  @Get('offices')
  @OrgScoped()
  async offices(@Org() org: OrgContext) {
    return { data: await this.s.offices(org.organizationId) };
  }

  @Get('departments')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN', 'OPS_ADMIN')
  async departments(@Org() org: OrgContext, @Query(new ZodPipe(teamListQuerySchema)) q: z.infer<typeof teamListQuerySchema>) {
    const [teams, noTeam] = await Promise.all([this.s.departments(org.organizationId, q.office), this.s.noTeam(org.organizationId, q.office)]);
    return { data: teams, meta: { noTeam } };
  }

  @Post('offices')
  @OrgScoped()
  createOffice() {
    throw new AppError('FORBIDDEN', RYDO_ONLY, 403);
  }

  @Patch('offices/:id')
  @OrgScoped()
  updateOffice() {
    throw new AppError('FORBIDDEN', RYDO_ONLY, 403);
  }

  @Delete('offices/:id')
  @OrgScoped()
  deleteOffice() {
    throw new AppError('FORBIDDEN', RYDO_ONLY, 403);
  }

  @Post('departments')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async createDepartment(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(departmentSchema)) b: z.infer<typeof departmentSchema>) {
    return { data: await this.s.createDepartment(org.organizationId, auth.userId, b.name) };
  }

  @Patch('departments/:id')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async renameDepartment(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(departmentSchema)) b: z.infer<typeof departmentSchema>) {
    return { data: await this.s.renameDepartment(org.organizationId, auth.userId, id, b.name) };
  }

  @Delete('departments/:id')
  @HttpCode(200)
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async deleteDepartment(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.s.deleteDepartment(org.organizationId, auth.userId, id);
    return { data: { id } };
  }
}

/** The RYDO Super Admin sets up a client's offices (areas) and teams. */
@Controller('admin/platform/organizations/:orgId')
@PlatformAdmin()
export class PlatformStructureController {
  private readonly s: Structure;
  constructor(
    private readonly prisma: PrismaService,
    audit: AuditService,
  ) {
    this.s = new Structure(prisma, audit);
  }

  private async org(orgId: string) {
    if (!(await this.prisma.organization.count({ where: { id: orgId } }))) throw new AppError('NOT_FOUND', 'Company not found.', 404);
    return orgId;
  }

  @Get('offices')
  async offices(@Param('orgId', ParseUUIDPipe) orgId: string) {
    return { data: await this.s.offices(await this.org(orgId)) };
  }

  @Post('offices')
  async createOffice(@Auth() auth: AuthContext, @Param('orgId', ParseUUIDPipe) orgId: string, @Body(new ZodPipe(officeSchema)) b: OfficeInput) {
    return { data: { id: await this.s.createOffice(await this.org(orgId), auth.userId, b) } };
  }

  @Patch('offices/:id')
  async updateOffice(@Auth() auth: AuthContext, @Param('orgId', ParseUUIDPipe) orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(officeSchema)) b: OfficeInput) {
    await this.s.updateOffice(await this.org(orgId), auth.userId, id, b);
    return { data: { id } };
  }

  @Delete('offices/:id')
  @HttpCode(200)
  async deleteOffice(@Auth() auth: AuthContext, @Param('orgId', ParseUUIDPipe) orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.s.deleteOffice(await this.org(orgId), auth.userId, id);
    return { data: { id } };
  }

  @Get('departments')
  async departments(@Param('orgId', ParseUUIDPipe) orgId: string) {
    return { data: await this.s.departments(await this.org(orgId)) };
  }

  @Post('departments')
  async createDepartment(@Auth() auth: AuthContext, @Param('orgId', ParseUUIDPipe) orgId: string, @Body(new ZodPipe(departmentSchema)) b: z.infer<typeof departmentSchema>) {
    return { data: await this.s.createDepartment(await this.org(orgId), auth.userId, b.name) };
  }

  @Patch('departments/:id')
  async renameDepartment(@Auth() auth: AuthContext, @Param('orgId', ParseUUIDPipe) orgId: string, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(departmentSchema)) b: z.infer<typeof departmentSchema>) {
    return { data: await this.s.renameDepartment(await this.org(orgId), auth.userId, id, b.name) };
  }

  @Delete('departments/:id')
  @HttpCode(200)
  async deleteDepartment(@Auth() auth: AuthContext, @Param('orgId', ParseUUIDPipe) orgId: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.s.deleteDepartment(await this.org(orgId), auth.userId, id);
    return { data: { id } };
  }
}
