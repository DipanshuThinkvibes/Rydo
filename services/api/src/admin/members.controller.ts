import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  addSupportMemberSchema, auditQuerySchema, EMPLOYEE_ROLES, isAdminAccount, MEMBER_PAUSE_LABEL, memberDetailsSchema, memberListQuerySchema, memberPauseSchema, memberResumeSchema, pausedNow, setRolesSchema, SUPPORT_ROLE, updateMemberSchema,
  type AddSupportMember, type MemberDetails, type MemberPause, type MemberPauseFeature, type OrgRoleName,
} from '@rydo/shared';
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
        ...(q.team ? { departmentId: q.team === 'none' ? null : q.team } : {}),
        ...(q.office ? { id: { in: await this.inOffice(org.organizationId, q.office) } } : {}),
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

  /** People of this company who gave this office name (any case). */
  private async inOffice(organizationId: string, office: string) {
    const rows = await this.prisma.employeeRegistration.findMany({ where: { organizationId, office: { equals: office, mode: 'insensitive' } }, select: { membershipId: true } });
    return rows.map((r) => r.membershipId);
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

  /**
   * One employee's history log (HR / company admin): everything they changed themselves (profile, photo, password,
   * settings, saved places, vehicles, rides, bookings) and everything done to them (roles, suspension, driver checks).
   * Newest first, paged like the Activity log. Only this company's entries.
   */
  @Get(':id/history')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async history(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(auditQuerySchema)) q: z.infer<typeof auditQuerySchema>) {
    const m = await this.prisma.membership.findFirst({ where: { id, organizationId: org.organizationId }, select: { id: true, userId: true, driver: { select: { id: true, vehicles: { select: { id: true } } } } } });
    if (!m) throw new AppError('NOT_FOUND', 'Employee not found.', 404);
    const about = [m.id, m.userId, ...(m.driver ? [m.driver.id, ...m.driver.vehicles.map((v) => v.id)] : [])];
    const rows = await this.prisma.auditLog.findMany({
      where: {
        organizationId: org.organizationId,
        OR: [{ actorUserId: m.userId }, { entityId: { in: about } }],
        ...(q.action ? { action: q.action } : {}),
        ...(q.before ? { id: { lt: BigInt(q.before) } } : {}),
      },
      orderBy: { id: 'desc' },
      take: q.limit + 1,
    });
    const page = rows.slice(0, q.limit);
    const [users, rydo] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: [...new Set(page.map((r) => r.actorUserId).filter((x): x is string => !!x))] } }, select: { id: true, name: true, email: true } }),
      this.prisma.platformAdmin.findMany({ select: { userId: true } }),
    ]);
    const u = new Map(users.map((x) => [x.id, x]));
    const staff = new Set(rydo.map((x) => x.userId));
    return {
      data: page.map((r) => ({
        id: r.id.toString(),
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        before: r.before,
        after: r.after,
        createdAt: r.createdAt,
        /** true = the employee did it; false = someone else did it to them (HR, an admin, RYDO, or the system). */
        byEmployee: r.actorUserId === m.userId,
        actor: r.actorUserId ? (staff.has(r.actorUserId) ? { name: 'RYDO team', email: null } : { name: u.get(r.actorUserId)?.name ?? null, email: u.get(r.actorUserId)?.email ?? null }) : null,
      })),
      meta: { next: rows.length > q.limit ? page[page.length - 1].id.toString() : null },
    };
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

  /** One person's full picture for HR: account, work details, roles, driving, numbers and any pauses. Company wall applies. */
  @Get(':id')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async one(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const m = await this.prisma.membership.findFirst({
      where: { id, organizationId: org.organizationId },
      include: {
        user: { select: { name: true, email: true, phone: true } },
        roles: true,
        department: { select: { id: true, name: true } },
        driver: { include: { vehicles: { where: { active: true }, orderBy: { isDefault: 'desc' } } } },
      },
    });
    if (!m) throw new AppError('NOT_FOUND', 'Employee not found.', 404);
    const [reg, [n]] = await Promise.all([
      this.prisma.employeeRegistration.findUnique({ where: { membershipId: id } }),
      this.prisma.$queryRaw<Record<string, number | null>[]>`
        SELECT
          (SELECT count(*)::int FROM rides WHERE driver_membership_id = ${id}::uuid AND status <> 'CANCELLED') AS "ridesOffered",
          (SELECT count(*)::int FROM rides WHERE driver_membership_id = ${id}::uuid AND status = 'COMPLETED') AS "ridesCompleted",
          (SELECT count(*)::int FROM bookings WHERE rider_membership_id = ${id}::uuid AND status = 'COMPLETED') AS "tripsTaken",
          (SELECT count(*)::int FROM bookings WHERE rider_membership_id = ${id}::uuid AND status = 'NO_SHOW') AS "noShows",
          (SELECT count(*)::int FROM ratings g JOIN rides r ON r.id = g.ride_id WHERE g.ratee_membership_id = ${id}::uuid AND r.driver_membership_id = ${id}::uuid) AS "driverRatings",
          (SELECT round(avg(g.stars)::numeric, 1)::float FROM ratings g JOIN rides r ON r.id = g.ride_id WHERE g.ratee_membership_id = ${id}::uuid AND r.driver_membership_id = ${id}::uuid) AS "driverRating",
          (SELECT round(avg(g.stars)::numeric, 1)::float FROM ratings g JOIN rides r ON r.id = g.ride_id WHERE g.ratee_membership_id = ${id}::uuid AND r.driver_membership_id <> ${id}::uuid) AS "riderRating",
          (SELECT max(r.depart_at) FROM rides r WHERE r.driver_membership_id = ${id}::uuid AND r.status = 'COMPLETED') AS "lastDrove",
          (SELECT max(r.depart_at) FROM bookings b JOIN rides r ON r.id = b.ride_id WHERE b.rider_membership_id = ${id}::uuid AND b.status = 'COMPLETED') AS "lastRode"`,
    ]);
    const pause = (at: Date | null, until: Date | null) => ({ on: pausedNow(at, until), since: at, until });
    return {
      data: {
        id: m.id,
        name: m.user.name,
        email: m.user.email,
        phone: m.user.phone ?? reg?.phone ?? null,
        status: m.status,
        roles: m.roles.map((r) => r.role),
        team: m.department,
        joinedVia: m.joinedVia,
        joinedAt: m.createdAt,
        decidedAt: m.decidedAt,
        isMe: m.id === org.membershipId,
        reliability: Number(m.reliabilityScore),
        work: {
          employeeId: reg?.employeeId ?? m.employeeCode,
          designation: reg?.designation ?? null,
          office: reg?.office ?? null,
          managerName: reg?.managerName ?? null,
          managerEmail: reg?.managerEmail ?? null,
          idType: reg?.idType ?? null,
          idLast4: reg?.idLast4 ?? null,
        },
        driver: m.driver
          ? {
              status: m.driver.status,
              verifiedAt: m.driver.verifiedAt,
              licenseClass: m.driver.licenseClass,
              drivingSince: m.driver.drivingSince,
              vehicles: m.driver.vehicles.map((v) => ({ id: v.id, type: v.type, carType: v.carType, make: v.make, model: v.model, color: v.color, plateNumber: v.plateNumber, seats: v.seatCapacity, hasAc: v.hasAc, fuelType: v.fuelType, year: v.manufactureYear, check: v.checkStatus, isDefault: v.isDefault })),
            }
          : null,
        numbers: n,
        pauses: { offer: pause(m.offerPausedAt, m.offerPausedUntil), book: pause(m.bookPausedAt, m.bookPausedUntil), reason: m.pauseReason },
        blockedByRydo: m.platformBlockedAt ? { since: m.platformBlockedAt, until: m.platformBlockedUntil } : null,
      },
    };
  }

  /** HR corrects work details. The name is the person's RYDO name; the rest is what the company keeps about them. */
  @Patch(':id/details')
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async details(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(memberDetailsSchema)) b: MemberDetails) {
    const m = await this.inMyCompany(org, id);
    if (b.managerEmail) {
      const company = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId }, select: { emailDomains: true } });
      if (!company.emailDomains.includes(b.managerEmail.split('@')[1] ?? '') || b.managerEmail === m.user.email) {
        throw new AppError('VALIDATION_ERROR', `The manager's email should be another @${company.emailDomains[0]} address.`, 400, { managerEmail: `Use a @${company.emailDomains[0]} address` });
      }
    }
    const before = await this.prisma.employeeRegistration.findUnique({ where: { membershipId: id } });
    const work = { employeeId: b.employeeId, designation: b.designation, office: b.office, managerName: b.managerName, managerEmail: b.managerEmail };
    await this.prisma.$transaction(async (tx) => {
      if (b.name) await tx.user.update({ where: { id: m.userId }, data: { name: b.name } });
      if (b.employeeId !== undefined) await tx.membership.update({ where: { id }, data: { employeeCode: b.employeeId } });
      await tx.employeeRegistration.upsert({
        where: { membershipId: id },
        update: { ...work, ...(b.name ? { fullName: b.name } : {}) },
        create: { organizationId: org.organizationId, membershipId: id, userId: m.userId, fullName: b.name ?? m.user.name ?? m.user.email, idType: null, ...work },
      });
      await this.audit.log(
        {
          organizationId: org.organizationId, actorUserId: auth.userId, action: 'MEMBER_DETAILS_CHANGED', entityType: 'membership', entityId: id,
          before: { name: m.user.name, employeeId: before?.employeeId ?? null, designation: before?.designation ?? null, office: before?.office ?? null, managerName: before?.managerName ?? null, managerEmail: before?.managerEmail ?? null },
          after: b,
        },
        tx,
      );
    });
    return this.one(org, id);
  }

  /** Pause offering or booking rides for a while (or until lifted). The person keeps their account and everything else. */
  @Post(':id/pause')
  @HttpCode(200)
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async pause(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(memberPauseSchema)) b: MemberPause) {
    const m = await this.inMyCompany(org, id);
    if (id === org.membershipId) throw new AppError('CONFLICT', "You can't pause yourself.", 409);
    if (m.status !== 'ACTIVE') throw new AppError('CONFLICT', `Only active people can be paused (this one is ${m.status.toLowerCase()}).`, 409);
    if (isAdminAccount(m.roles.map((r) => r.role as OrgRoleName))) throw new AppError('CONFLICT', "Admin accounts don't ride or drive, so there is nothing to pause.", 409);
    const now = new Date();
    const until = b.days ? new Date(now.getTime() + b.days * 86_400_000) : null;
    const data = b.feature === 'OFFER' ? { offerPausedAt: now, offerPausedUntil: until } : { bookPausedAt: now, bookPausedUntil: until };
    await this.prisma.membership.update({ where: { id }, data: { ...data, pauseReason: b.reason } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'MEMBER_FEATURE_PAUSED', entityType: 'membership', entityId: id, after: { feature: b.feature, until, reason: b.reason } });
    const company = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId }, select: { name: true } });
    const when = until ? `until ${until.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}` : 'until your HR team lifts it';
    await this.messages
      .sendEmail({ to: m.user.email, subject: `${MEMBER_PAUSE_LABEL[b.feature]} is paused on RYDO`, text: `Your HR team at ${company.name} paused ${MEMBER_PAUSE_LABEL[b.feature].toLowerCase()} for you on RYDO, ${when}.\n\nReason: ${b.reason}\n\nEverything else in your account works as before. Ask HR if you have questions.` })
      .catch(() => undefined);
    return this.one(org, id);
  }

  @Post(':id/resume')
  @HttpCode(200)
  @OrgScoped('ORG_ADMIN', 'HR_ADMIN')
  async resume(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(memberResumeSchema)) b: { feature: MemberPauseFeature }) {
    const m = await this.inMyCompany(org, id);
    const other = b.feature === 'OFFER' ? pausedNow(m.bookPausedAt, m.bookPausedUntil) : pausedNow(m.offerPausedAt, m.offerPausedUntil);
    const data = b.feature === 'OFFER' ? { offerPausedAt: null, offerPausedUntil: null } : { bookPausedAt: null, bookPausedUntil: null };
    await this.prisma.membership.update({ where: { id }, data: { ...data, ...(other ? {} : { pauseReason: null }) } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'MEMBER_FEATURE_RESUMED', entityType: 'membership', entityId: id, after: { feature: b.feature } });
    return this.one(org, id);
  }
}
