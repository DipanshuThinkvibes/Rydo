import { Body, Controller, Delete, Get, HttpCode, Inject, Logger, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  guardianInviteSchema,
  pickupPersonSchema,
  studentImportRowSchema,
  studentImportSchema,
  studentListQuerySchema,
  studentSchema,
  studentTransportSchema,
  type GuardianInvite,
  type StudentImportRow,
  type StudentInput,
} from '@rydo/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { MESSAGE_ADAPTER, type MessageAdapter } from '../adapters/message.adapter';
import { env } from '../config/env';
import { CampusService } from './campus.service';
import { CampusOffice, STUDENT_ROLES, VIEW_ROLES, classNumber } from './campus-rules';

const studentInclude = {
  stop: { select: { id: true, name: true, pickupTime: true, dropTime: true, route: { select: { id: true, name: true } } } },
  guardians: { where: { status: { not: 'REMOVED' } }, orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
  pickups: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.StudentInclude;
type StudentRow = Prisma.StudentGetPayload<{ include: typeof studentInclude }>;

const email = z.string().trim().toLowerCase().email();
const phoneOk = (p: string) => /^[0-9+\-\s]{7,20}$/.test(p);
const normalizePhone = (p: string | null | undefined) => p ? p.replace(/\D/g, '') : null;

/** W-08 Students and W-09 Parent access. Students are records, not app users, in schools; parents sign in. */
@Controller('admin/campus')
export class CampusStudentsController {
  private readonly log = new Logger(CampusStudentsController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly campus: CampusService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
  ) {}

  private shape(s: StudentRow, codeUpToClass: number, joined: Set<string>) {
    const n = classNumber(s.className);
    return {
      id: s.id,
      admissionNo: s.admissionNo,
      name: s.name,
      className: s.className,
      section: s.section,
      transport: s.transport,
      staffNote: s.staffNote,
      stop: s.stop ? { id: s.stop.id, name: s.stop.name, pickupTime: s.stop.pickupTime, dropTime: s.stop.dropTime } : null,
      route: s.stop?.route ?? null,
      // Young children are handed over only with the parent's code (setting); an unknown class counts as young.
      needsHandoverCode: n === null || n <= codeUpToClass,
      guardians: s.guardians.map((g) => ({ id: g.id, name: g.name, relation: g.relation, email: g.email, phone: g.phone, isPrimary: g.isPrimary, status: g.status, joined: !!g.membershipId && joined.has(g.membershipId) })),
      pickups: s.pickups.map((p) => ({ id: p.id, name: p.name, relation: p.relation, phone: p.phone, approved: p.approved })),
    };
  }

  /** Parents who have signed in at least once (any session), by membership id. One query for the whole page. */
  private async joinedMemberships(links: { membershipId: string | null }[]) {
    const ids = [...new Set(links.map((l) => l.membershipId).filter((x): x is string => !!x))];
    if (!ids.length) return new Set<string>();
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT m.id FROM memberships m WHERE m.id = ANY(${ids}::uuid[]) AND EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = m.user_id)`;
    return new Set(rows.map((r) => r.id));
  }

  private async findStudent(org: OrgContext, id: string) {
    const s = await this.prisma.student.findFirst({ where: { id, organizationId: org.organizationId }, include: studentInclude });
    if (!s) throw new AppError('NOT_FOUND', 'Student not found.', 404);
    return s;
  }

  private async one(org: OrgContext, id: string) {
    const [s, { settings }] = await Promise.all([this.findStudent(org, id), this.campus.institute(org.organizationId)]);
    return this.shape(s, settings.handoverCodeUpToClass, await this.joinedMemberships(s.guardians));
  }

  // ── Students ──

  @Get('students')
  @CampusOffice(VIEW_ROLES)
  async list(@Org() org: OrgContext, @Query(new ZodPipe(studentListQuerySchema)) q: z.infer<typeof studentListQuerySchema>) {
    const where: Prisma.StudentWhereInput = {
      organizationId: org.organizationId,
      ...(q.transport ? { transport: q.transport } : {}),
      ...(q.routeId ? { stop: { routeId: q.routeId } } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { admissionNo: { contains: q.q, mode: 'insensitive' } }, { guardians: { some: { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q } }] } } }] } : {}),
    };
    const [rows, total, { settings, seatLimit }, active] = await Promise.all([
      this.prisma.student.findMany({ where, include: studentInclude, orderBy: [{ className: 'asc' }, { name: 'asc' }], take: 1000 }),
      this.prisma.student.count({ where }),
      this.campus.institute(org.organizationId),
      this.prisma.student.count({ where: { organizationId: org.organizationId, transport: 'ACTIVE' } }),
    ]);
    const joined = await this.joinedMemberships(rows.flatMap((r) => r.guardians));
    return { data: rows.map((s) => this.shape(s, settings.handoverCodeUpToClass, joined)), meta: { total, shown: rows.length, seatLimit, seatsUsed: active } };
  }

  @Get('students/:id')
  @CampusOffice(VIEW_ROLES)
  async get(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.one(org, id) };
  }

  @Post('students')
  @CampusOffice(STUDENT_ROLES)
  async create(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(studentSchema)) b: StudentInput) {
    await this.campus.ensureStudentSeats(org.organizationId, 1);
    if (b.stopId) await this.campus.ensureRouteRoom(org.organizationId, b.stopId, 1);
    const s = await this.prisma.student.create({ data: { organizationId: org.organizationId, ...b } }).catch((e) => this.admissionClash(e));
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STUDENT_ADDED', entityType: 'student', entityId: s.id, after: b });
    return { data: await this.one(org, s.id) };
  }

  /** Edit details or change the stop. A new stop must have room on its bus. */
  @Patch('students/:id')
  @CampusOffice(STUDENT_ROLES)
  async update(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(studentSchema)) b: StudentInput) {
    const before = await this.findStudent(org, id);
    if (b.stopId && b.stopId !== before.stopId) {
      // The stop must be one of this institute's (the foreign key alone would accept another school's stop).
      const target = await this.prisma.campusRouteStop.findFirst({ where: { id: b.stopId, organizationId: org.organizationId }, select: { routeId: true } });
      if (!target) throw new AppError('NOT_FOUND', 'Stop not found.', 404, { stopId: 'Pick a stop on one of your routes' });
      // Moving to another stop on the same route takes no extra seat.
      if (before.transport === 'ACTIVE' && target.routeId !== before.stop?.route.id) await this.campus.ensureRouteRoom(org.organizationId, b.stopId, 1);
    }
    await this.prisma.student.update({ where: { id }, data: b }).catch((e) => this.admissionClash(e));
    await this.audit.log({
      organizationId: org.organizationId,
      actorUserId: auth.userId,
      action: before.stopId !== b.stopId ? 'CAMPUS_STUDENT_STOP_CHANGED' : 'CAMPUS_STUDENT_UPDATED',
      entityType: 'student',
      entityId: id,
      before: { name: before.name, className: before.className, stop: before.stop?.name ?? null },
      after: b,
    });
    return { data: await this.one(org, id) };
  }

  /** Stop or restart transport. Stopped: the child leaves the roll call and parents lose the live bus. */
  @Post('students/:id/transport')
  @HttpCode(200)
  @CampusOffice(STUDENT_ROLES)
  async transport(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(studentTransportSchema)) b: z.infer<typeof studentTransportSchema>) {
    const s = await this.findStudent(org, id);
    if (s.transport === b.transport) return { data: await this.one(org, id) };
    if (b.transport === 'ACTIVE') {
      await this.campus.ensureStudentSeats(org.organizationId, 1);
      if (s.stopId) await this.campus.ensureRouteRoom(org.organizationId, s.stopId, 1);
    }
    await this.prisma.student.update({ where: { id }, data: { transport: b.transport } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: b.transport === 'ACTIVE' ? 'CAMPUS_TRANSPORT_RESTARTED' : 'CAMPUS_TRANSPORT_STOPPED', entityType: 'student', entityId: id });
    return { data: await this.one(org, id) };
  }

  /**
   * CSV import. The browser turns the file into rows; with preview=true nothing is saved and every row comes back with its
   * errors. Saving happens only when no row has an error. New parents are invited by email.
   */
  @Post('students/import')
  @HttpCode(200)
  @CampusOffice(STUDENT_ROLES)
  async import(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(studentImportSchema)) b: z.infer<typeof studentImportSchema>) {
    const [routes, existing, { seatLimit }, used] = await Promise.all([
      this.prisma.campusRoute.findMany({ where: { organizationId: org.organizationId }, include: { bus: { select: { seats: true } }, stops: { select: { id: true, name: true } } } }),
      this.prisma.student.findMany({ where: { organizationId: org.organizationId }, select: { admissionNo: true } }),
      this.campus.institute(org.organizationId),
      this.prisma.student.count({ where: { organizationId: org.organizationId, transport: 'ACTIVE' } }),
    ]);
    const perRoute = await this.campus.studentsPerRoute(org.organizationId);
    const taken = new Set(existing.map((s) => s.admissionNo.toLowerCase()));
    const seen = new Set<string>();
    const adding = new Map<string, number>();
    const key = (s: string) => s.trim().toLowerCase();

    const rows = b.rows.map((raw, i) => {
      const errors: string[] = [];
      const parsed = studentImportRowSchema.safeParse(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v === null || v === undefined ? '' : String(v)])));
      if (!parsed.success) return { line: i + 2, ok: false, errors: parsed.error.issues.map((x) => `${x.path.join('.') || 'row'}: ${x.message}`), student: null };
      const r: StudentImportRow = parsed.data;
      const adm = r.admissionNo.toLowerCase();
      if (taken.has(adm)) errors.push(`Admission number ${r.admissionNo} is already on RYDO`);
      if (seen.has(adm)) errors.push(`Admission number ${r.admissionNo} is twice in this file`);
      seen.add(adm);
      let stopId: string | null = null;
      if (r.route || r.stop) {
        const route = routes.find((x) => key(x.name) === key(r.route));
        const stop = route?.stops.find((x) => key(x.name) === key(r.stop));
        if (!route) errors.push(`No route called "${r.route}"`);
        else if (!stop) errors.push(`${route.name} has no stop called "${r.stop}"`);
        else {
          stopId = stop.id;
          const n = (perRoute.get(route.id) ?? 0) + (adding.get(route.id) ?? 0) + 1;
          if (route.bus && n > route.bus.seats) errors.push(`${route.name} would have ${n} students for ${route.bus.seats} seats`);
          adding.set(route.id, (adding.get(route.id) ?? 0) + 1);
        }
      }
      if (r.parentEmail && !email.safeParse(r.parentEmail).success) errors.push(`"${r.parentEmail}" is not an email address`);
      if (r.parentPhone && !phoneOk(r.parentPhone)) errors.push(`"${r.parentPhone}" is not a phone number`);
      if (r.parentEmail && !r.parentName) errors.push('Give the parent name with the parent email');
      return { line: i + 2, ok: errors.length === 0, errors, student: { ...r, stopId } };
    });

    const bad = rows.filter((r) => !r.ok).length;
    const seatProblem = seatLimit !== null && used + rows.length > seatLimit ? `Your Campus licence covers ${seatLimit} students; ${used} already use the bus, so ${Math.max(seatLimit - used, 0)} more can be added.` : null;
    const summary = { rows: rows.length, ok: rows.length - bad, withErrors: bad, seatProblem, saved: false };
    if (b.preview || bad || seatProblem) return { data: { rows, summary } };

    const invites: { email: string; phone: string | null; name: string; student: string }[] = [];
    await this.prisma.$transaction(
      async (tx) => {
        for (const r of rows) {
          const s = r.student!;
          const st = await tx.student.create({ data: { organizationId: org.organizationId, admissionNo: s.admissionNo, name: s.name, className: s.className, section: s.section || null, stopId: s.stopId } });
          if (s.parentEmail) {
            await this.inviteParent(tx, org.organizationId, st.id, { name: s.parentName, relation: 'Parent', email: s.parentEmail, phone: s.parentPhone || null, isPrimary: true });
            invites.push({ email: s.parentEmail, phone: normalizePhone(s.parentPhone), name: s.parentName, student: s.name });
          }
        }
        await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STUDENTS_IMPORTED', entityType: 'organization', entityId: org.organizationId, after: { students: rows.length, parents: invites.length } }, tx);
      },
      { timeout: 60_000 },
    );
    await this.sendInvites(org.organizationId, invites);
    return { data: { rows, summary: { ...summary, saved: true } } };
  }

  private admissionClash(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new AppError('CONFLICT', 'Another student already has this admission number.', 409, { admissionNo: 'Already used' });
    throw e;
  }

  // ── Parent access ──

  /** Only the institute links a parent to a child. The parent gets a PARENT sign-in (email code) in this institute. */
  private async inviteParent(tx: Prisma.TransactionClient, organizationId: string, studentId: string, g: GuardianInvite) {
    const phone = normalizePhone(g.phone);
    const user = await tx.user.upsert({ where: { email: g.email }, update: { phone }, create: { email: g.email, name: g.name, phone } });
    const m = await tx.membership.upsert({
      where: { organizationId_userId: { organizationId, userId: user.id } },
      update: {},
      create: { organizationId, userId: user.id, status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', decidedAt: new Date() },
    });
    if (m.status !== 'ACTIVE') await tx.membership.update({ where: { id: m.id }, data: { status: 'ACTIVE' } });
    await tx.membershipRole.upsert({ where: { membershipId_role: { membershipId: m.id, role: 'PARENT' } }, update: {}, create: { membershipId: m.id, role: 'PARENT' } });
    if (g.isPrimary) await tx.guardianLink.updateMany({ where: { studentId }, data: { isPrimary: false } });
    return tx.guardianLink.upsert({
      where: { studentId_email: { studentId, email: g.email } },
      update: { name: g.name, relation: g.relation, phone, isPrimary: g.isPrimary, membershipId: m.id, status: 'INVITED', invitedAt: new Date(), decidedAt: null },
      create: { organizationId, studentId, name: g.name, relation: g.relation, email: g.email, phone, isPrimary: g.isPrimary, membershipId: m.id },
    });
  }

  private async sendInvites(organizationId: string, invites: { email: string; phone: string | null; name: string; student: string }[]) {
    if (!invites.length) return;
    const o = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } });
    const signIn = `${env().WEB_ORIGIN.split(',')[0]}/sign-in`;
    for (const i of invites) {
      await this.messages
        .sendEmail({
          to: i.email,
          subject: `${o.name} invites you to follow ${i.student}'s school bus on RYDO`,
          text: [`Hi ${i.name},`, '', `${o.name} has given you parent access to RYDO Campus for ${i.student}.`, 'You can track your child’s school bus, receive bus alerts, and tell the school when your child is not travelling.', '', 'How to sign in:', '1. Open the RYDO Campus app.', '2. Choose parent access and enter the mobile number registered with the school.', '3. Enter the one-time password sent by SMS.', '', `Web sign-in is also available at ${signIn}.`].join('\n'),
        })
        .catch((e) => this.log.error(`Campus invite email failed for ${i.email}: ${(e as Error).message}`));
      if (i.phone) await this.messages.sendSms({ to: i.phone, text: `RYDO Campus: ${o.name} gave you parent access for ${i.student}. Open the RYDO Campus app, enter this mobile number, and use the one-time password sent by SMS to sign in.` }).catch((e) => this.log.warn(`Campus invite SMS failed for ${i.phone}: ${(e as Error).message}`));
    }
  }

  @Post('students/:id/guardians')
  @CampusOffice(STUDENT_ROLES)
  async invite(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(guardianInviteSchema)) b: GuardianInvite) {
    const s = await this.findStudent(org, id);
    const link = await this.prisma.$transaction((tx) => this.inviteParent(tx, org.organizationId, id, b));
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_PARENT_INVITED', entityType: 'guardian_link', entityId: link.id, after: { student: s.name, email: b.email, relation: b.relation } });
    await this.sendInvites(org.organizationId, [{ email: b.email, phone: normalizePhone(b.phone), name: b.name, student: s.name }]);
    return { data: await this.one(org, id) };
  }

  /** Every parent link with whether the parent has joined, for the "who has not joined" list. */
  @Get('parents')
  @CampusOffice(VIEW_ROLES)
  async parents(@Org() org: OrgContext, @Query(new ZodPipe(z.object({ status: z.enum(['INVITED', 'PENDING', 'APPROVED', 'REMOVED']).optional() }))) q: { status?: 'INVITED' | 'PENDING' | 'APPROVED' | 'REMOVED' }) {
    const links = await this.prisma.guardianLink.findMany({
      where: { organizationId: org.organizationId, ...(q.status ? { status: q.status } : { status: { not: 'REMOVED' } }) },
      include: { student: { select: { id: true, name: true, className: true, section: true, transport: true } } },
      orderBy: [{ status: 'asc' }, { invitedAt: 'desc' }],
      take: 2000,
    });
    const joined = await this.joinedMemberships(links);
    const rows = links.map((g) => ({ id: g.id, name: g.name, relation: g.relation, email: g.email, phone: g.phone, isPrimary: g.isPrimary, status: g.status, invitedAt: g.invitedAt, joined: !!g.membershipId && joined.has(g.membershipId), student: g.student }));
    const studentsWithoutParent = await this.prisma.student.count({ where: { organizationId: org.organizationId, transport: 'ACTIVE', guardians: { none: { status: { not: 'REMOVED' } } } } });
    return { data: rows, meta: { notJoined: rows.filter((r) => !r.joined && r.status !== 'REMOVED').length, studentsWithoutParent } };
  }

  private async findLink(org: OrgContext, id: string) {
    const g = await this.prisma.guardianLink.findFirst({ where: { id, organizationId: org.organizationId }, include: { student: { select: { name: true } } } });
    if (!g) throw new AppError('NOT_FOUND', 'Parent link not found.', 404);
    return g;
  }

  @Post('guardians/:id/approve')
  @HttpCode(200)
  @CampusOffice(STUDENT_ROLES)
  async approve(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const g = await this.findLink(org, id);
    if (g.status === 'REMOVED') throw new AppError('CONFLICT', 'This access was removed. Invite the parent again instead.', 409);
    await this.prisma.guardianLink.update({ where: { id }, data: { status: 'APPROVED', decidedAt: new Date() } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_PARENT_APPROVED', entityType: 'guardian_link', entityId: id, after: { student: g.student.name, email: g.email } });
    return { data: { id, status: 'APPROVED' } };
  }

  /**
   * Removing access takes effect at once: the link is closed, and if the parent has no other child here, their PARENT role
   * goes and their open sessions are signed out.
   */
  @Post('guardians/:id/remove')
  @HttpCode(200)
  @CampusOffice(STUDENT_ROLES)
  async removeAccess(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const g = await this.findLink(org, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.guardianLink.update({ where: { id }, data: { status: 'REMOVED', decidedAt: new Date(), isPrimary: false } });
      if (g.membershipId && !(await tx.guardianLink.count({ where: { membershipId: g.membershipId, status: { not: 'REMOVED' } } }))) {
        await tx.membershipRole.deleteMany({ where: { membershipId: g.membershipId, role: 'PARENT' } });
        const m = await tx.membership.findUniqueOrThrow({ where: { id: g.membershipId }, include: { roles: true } });
        if (!m.roles.length) await tx.membership.update({ where: { id: m.id }, data: { status: 'LEFT' } });
        await tx.session.updateMany({ where: { userId: m.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_PARENT_REMOVED', entityType: 'guardian_link', entityId: id, before: { student: g.student.name, email: g.email, status: g.status } }, tx);
    });
    return { data: { id, status: 'REMOVED' } };
  }

  @Post('guardians/:id/resend')
  @HttpCode(200)
  @CampusOffice(STUDENT_ROLES)
  async resend(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const g = await this.findLink(org, id);
    if (g.status === 'REMOVED') throw new AppError('CONFLICT', 'This access was removed. Invite the parent again instead.', 409);
    await this.sendInvites(org.organizationId, [{ email: g.email, phone: normalizePhone(g.phone), name: g.name, student: g.student.name }]);
    return { data: { id } };
  }

  // ── Authorised pickup persons ──

  /** Added by the office, so approved at once. (A parent's request in the app will need approval: Phase 2.) */
  @Post('students/:id/pickups')
  @CampusOffice(STUDENT_ROLES)
  async addPickup(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(pickupPersonSchema)) b: z.infer<typeof pickupPersonSchema>) {
    await this.findStudent(org, id);
    const p = await this.prisma.pickupPerson.create({ data: { organizationId: org.organizationId, studentId: id, ...b, approved: true } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_PICKUP_ADDED', entityType: 'pickup_person', entityId: p.id, after: { studentId: id, ...b } });
    return { data: await this.one(org, id) };
  }

  @Post('pickups/:id/approve')
  @HttpCode(200)
  @CampusOffice(STUDENT_ROLES)
  async approvePickup(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.pickupPerson.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!p) throw new AppError('NOT_FOUND', 'Pickup person not found.', 404);
    await this.prisma.pickupPerson.update({ where: { id }, data: { approved: true } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_PICKUP_APPROVED', entityType: 'pickup_person', entityId: id });
    return { data: await this.one(org, p.studentId) };
  }

  @Delete('pickups/:id')
  @HttpCode(200)
  @CampusOffice(STUDENT_ROLES)
  async removePickup(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const p = await this.prisma.pickupPerson.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!p) throw new AppError('NOT_FOUND', 'Pickup person not found.', 404);
    await this.prisma.pickupPerson.delete({ where: { id } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_PICKUP_REMOVED', entityType: 'pickup_person', entityId: id, before: { name: p.name } });
    return { data: await this.one(org, p.studentId) };
  }
}
