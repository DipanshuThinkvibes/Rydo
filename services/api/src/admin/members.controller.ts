import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { addSupportMemberSchema, EMPLOYEE_ROLES, isAdminAccount, memberListQuerySchema, setRolesSchema, SUPPORT_ROLE, updateMemberSchema, type AddSupportMember, type OrgRoleName } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped } from '../tenancy/decorators';
import { MESSAGE_ADAPTER, MessageAdapter } from '../adapters/message.adapter';

/** Company employees: HR approval queue and role management. Always filtered by the caller's company. */
@Controller('admin/members')
export class MembersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
    private readonly notify: NotificationsService,
  ) {}

  @Get()
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async list(@Org() org: OrgContext, @Query(new ZodPipe(memberListQuerySchema)) q: z.infer<typeof memberListQuerySchema>) {
    const rows = await this.prisma.membership.findMany({
      where: {
        organizationId: org.organizationId,
        ...(q.status ? { status: q.status } : {}),
        ...(q.q ? { user: { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }] } } : {}),
      },
      include: { user: { select: { name: true, email: true } }, roles: true, department: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    // What each person wrote when they signed up (HR needs it to decide). Only this company's rows are read.
    const regs = await this.prisma.employeeRegistration.findMany({ where: { organizationId: org.organizationId, membershipId: { in: rows.map((m) => m.id) } } });
    const reg = new Map(regs.map((r) => [r.membershipId, r]));
    return {
      data: rows.map((m) => {
        const r = reg.get(m.id);
        return {
          id: m.id,
          name: m.user.name,
          email: m.user.email,
          department: m.department?.name ?? null,
          departmentId: m.departmentId,
          status: m.status,
          roles: m.roles.map((x) => x.role),
          joinedAt: m.createdAt,
          joinedVia: m.joinedVia,
          registration: r
            ? { employeeId: r.employeeId, designation: r.designation, department: r.department, office: r.office, phone: r.phone, idType: r.idType, idLast4: r.idLast4, managerName: r.managerName, managerEmail: r.managerEmail, submittedAt: r.createdAt }
            : null,
        };
      }),
    };
  }

  /** Loads a membership only if it belongs to the caller's company; otherwise it does not exist for them. */
  private async inMyCompany(org: OrgContext, id: string) {
    const m = await this.prisma.membership.findFirst({ where: { id, organizationId: org.organizationId }, include: { user: true, roles: true } });
    if (!m) throw new AppError('NOT_FOUND', 'Employee not found.', 404);
    return m;
  }

  /** RYDO sets a seat limit per client (their plan). Approving past it is refused. */
  private async checkSeatLimit(organizationId: string) {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { maxEmployees: true } });
    if (org.maxEmployees == null) return;
    const active = await this.prisma.membership.count({ where: { organizationId, status: 'ACTIVE' } });
    if (active >= org.maxEmployees) throw new AppError('SEAT_LIMIT', `Your RYDO plan allows ${org.maxEmployees} active employees. Contact RYDO to add more.`, 409);
  }

  private async decide(auth: AuthContext, org: OrgContext, id: string, status: 'ACTIVE' | 'REJECTED') {
    const m = await this.inMyCompany(org, id);
    if (m.status !== 'PENDING') throw new AppError('CONFLICT', `Already ${m.status.toLowerCase()}.`, 409);
    if (status === 'ACTIVE') await this.checkSeatLimit(org.organizationId);
    await this.prisma.$transaction(async (tx) => {
      await tx.membership.update({ where: { id }, data: { status, decidedById: org.membershipId, decidedAt: new Date() } });
      await this.audit.log(
        { organizationId: org.organizationId, actorUserId: auth.userId, action: status === 'ACTIVE' ? 'MEMBER_APPROVED' : 'MEMBER_REJECTED', entityType: 'membership', entityId: id, before: { status: m.status }, after: { status } },
        tx,
      );
    });
    if (status === 'ACTIVE') {
      await this.messages.sendEmail({ to: m.user.email, subject: "You're approved on RYDO", text: 'Your HR team approved your RYDO account. Open the app to find or offer a ride.' });
    }
    return { data: { id, status } };
  }

  @Post(':id/approve')
  @HttpCode(200)
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  approve(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.decide(auth, org, id, 'ACTIVE');
  }

  @Post(':id/reject')
  @HttpCode(200)
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  reject(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.decide(auth, org, id, 'REJECTED');
  }

  @Patch(':id')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async update(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateMemberSchema)) body: z.infer<typeof updateMemberSchema>) {
    const m = await this.inMyCompany(org, id);
    if (body.departmentId) {
      const dept = await this.prisma.department.findFirst({ where: { id: body.departmentId, organizationId: org.organizationId } });
      if (!dept) throw new AppError('NOT_FOUND', 'Department not found.', 404);
    }
    await this.prisma.membership.update({ where: { id }, data: { departmentId: body.departmentId } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'MEMBER_DEPARTMENT_CHANGED', entityType: 'membership', entityId: id, before: { departmentId: m.departmentId }, after: body });
    return { data: { id, departmentId: body.departmentId } };
  }

  /** Suspended people keep their history but lose access to the company at once. */
  @Post(':id/suspend')
  @HttpCode(200)
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async suspend(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const m = await this.inMyCompany(org, id);
    if (id === org.membershipId) throw new AppError('CONFLICT', "You can't suspend yourself.", 409);
    if (m.status !== 'ACTIVE') throw new AppError('CONFLICT', `Only active people can be suspended (this one is ${m.status.toLowerCase()}).`, 409);
    if (m.roles.some((r) => r.role === 'ORG_ADMIN')) {
      const admins = await this.prisma.membershipRole.count({ where: { role: 'ORG_ADMIN', membership: { organizationId: org.organizationId, status: 'ACTIVE' } } });
      if (admins <= 1) throw new AppError('CONFLICT', 'A company needs at least one Org Admin.', 409);
    }
    await this.prisma.membership.update({ where: { id }, data: { status: 'SUSPENDED' } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'MEMBER_SUSPENDED', entityType: 'membership', entityId: id, before: { status: m.status }, after: { status: 'SUSPENDED' } });
    return { data: { id, status: 'SUSPENDED' } };
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async reactivate(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const m = await this.inMyCompany(org, id);
    if (m.status !== 'SUSPENDED') throw new AppError('CONFLICT', 'Only suspended people can be reactivated.', 409);
    if (m.platformBlockedAt) throw new AppError('FORBIDDEN', 'RYDO support blocked this person. Contact RYDO support to lift the block.', 403);
    await this.checkSeatLimit(org.organizationId);
    await this.prisma.membership.update({ where: { id }, data: { status: 'ACTIVE' } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'MEMBER_REACTIVATED', entityType: 'membership', entityId: id, before: { status: m.status }, after: { status: 'ACTIVE' } });
    return { data: { id, status: 'ACTIVE' } };
  }

  /** Who handles the company's support right now: its Support team, or HR while nobody has that role. */
  @Get('support')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN', 'OPS_ADMIN', 'SUPPORT_AGENT')
  async support(@Org() org: OrgContext) {
    const { ids, by } = await this.notify.supportHandlers(org.organizationId);
    const people = await this.prisma.membership.findMany({ where: { id: { in: ids } }, select: { id: true, user: { select: { name: true } } } });
    return { data: { by, people: people.map((m) => ({ membershipId: m.id, name: m.user.name })) } };
  }

  /**
   * HR (or the Org admin) adds a new person to the company support team. The account is active at once with the Support
   * role only: a support account is an admin account, so it never rides or drives. No password is set here; the person
   * signs in with an email code (or sets a password with "Forgot password").
   */
  @Post('support')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async addSupport(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(addSupportMemberSchema)) b: AddSupportMember) {
    const company = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId }, select: { name: true, emailDomains: true } });
    const domainOf = (e: string) => e.split('@')[1] ?? '';
    if (!company.emailDomains.includes(domainOf(b.email))) {
      throw new AppError('DOMAIN_MISMATCH', `Use a @${company.emailDomains[0]} work email.`, 400, { email: `Use a @${company.emailDomains[0]} address` });
    }
    if (b.managerEmail === b.email || !company.emailDomains.includes(domainOf(b.managerEmail))) {
      throw new AppError('VALIDATION_ERROR', `The manager's email should be a different @${company.emailDomains[0]} address.`, 400, { managerEmail: `Use a @${company.emailDomains[0]} address` });
    }
    if (await this.prisma.user.findUnique({ where: { email: b.email }, select: { id: true } })) {
      throw new AppError('CONFLICT', 'There is already a RYDO account for this email. A support account needs its own email.', 409, { email: 'Already has a RYDO account' });
    }
    await this.checkSeatLimit(org.organizationId);
    const department = await this.prisma.department.findFirst({ where: { organizationId: org.organizationId, name: { equals: b.department, mode: 'insensitive' } }, select: { id: true } });

    let membershipId: string;
    try {
      membershipId = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { email: b.email, name: b.fullName, phone: b.phone } });
        const m = await tx.membership.create({
          data: { organizationId: org.organizationId, userId: user.id, status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', employeeCode: b.employeeId, departmentId: department?.id ?? null, decidedById: org.membershipId, decidedAt: new Date(), roles: { create: [{ role: SUPPORT_ROLE }] } },
        });
        await tx.employeeRegistration.create({
          data: { organizationId: org.organizationId, userId: user.id, membershipId: m.id, fullName: b.fullName, phone: b.phone, idType: b.idType, idLast4: b.idLast4, employeeId: b.employeeId, designation: b.designation, department: b.department, office: b.office, managerName: b.managerName, managerEmail: b.managerEmail },
        });
        await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'SUPPORT_MEMBER_ADDED', entityType: 'membership', entityId: m.id, after: { email: b.email, department: b.department, office: b.office } }, tx);
        return m.id;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new AppError('CONFLICT', 'There is already a RYDO account for this email. A support account needs its own email.', 409, { email: 'Already has a RYDO account' });
      throw e;
    }

    // The new person hears how to get in. A failed email must not undo the account.
    await this.messages
      .sendEmail({ to: b.email, subject: `You're on the ${company.name} support team on RYDO`, text: `Your HR team added you to the ${company.name} support team on RYDO. Sign in on the RYDO website with your work email (${b.email}) using "Sign in with an email code", or set a password with "Forgot password".` })
      .catch(() => undefined);
    return { data: { id: membershipId, status: 'ACTIVE', roles: [SUPPORT_ROLE] } };
  }

  /** The Org admin sets any roles. HR may only give or take away the Support role. */
  @Patch(':id/roles')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async setRoles(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(setRolesSchema)) body: { roles: OrgRoleName[] }) {
    const m = await this.inMyCompany(org, id);
    const before = m.roles.map((r) => r.role);
    if (!org.roles.includes('ORG_ADMIN')) {
      const changed = [...before.filter((r) => !body.roles.includes(r)), ...body.roles.filter((r) => !before.includes(r))];
      if (changed.some((r) => r !== 'SUPPORT_AGENT')) throw new AppError('FORBIDDEN', 'HR can give or remove the Support role. Ask your Org admin for other roles.', 403);
    }
    if (isAdminAccount(body.roles) && body.roles.some((r) => EMPLOYEE_ROLES.includes(r))) {
      throw new AppError('CONFLICT', "An admin account can't also ride or drive. Give this person a separate employee account for that.", 409, { roles: 'Admin roles and rider or driver roles cannot be mixed' });
    }
    if (before.includes('ORG_ADMIN') && !body.roles.includes('ORG_ADMIN')) {
      const admins = await this.prisma.membershipRole.count({ where: { role: 'ORG_ADMIN', membership: { organizationId: org.organizationId, status: 'ACTIVE' } } });
      if (admins <= 1) throw new AppError('CONFLICT', 'A company needs at least one Org Admin.', 409);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.membershipRole.deleteMany({ where: { membershipId: id } });
      await tx.membershipRole.createMany({ data: [...new Set(body.roles)].map((role) => ({ membershipId: id, role })) });
      await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'ROLES_CHANGED', entityType: 'membership', entityId: id, before: { roles: before }, after: body }, tx);
    });
    return { data: { id, roles: body.roles } };
  }
}