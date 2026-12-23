import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { campusSettingsSchema, holidaySchema, licenseDaysLeft, type CampusSettings } from '@rydo/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { CampusService } from './campus.service';
import { CampusOffice, DUE_SOON_DAYS, TRANSPORT_ROLES, VIEW_ROLES, busPapers, busProblems, daysUntil, dbDay, isoDay, staffProblems } from './campus-rules';

type Step = { key: string; title: string; done: boolean; detail: string; href: string };

/** W-01 Go-live setup, W-02 Dashboard and W-16 Settings (rules and holidays). */
@Controller('admin/campus')
export class CampusSetupController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly campus: CampusService,
  ) {}

  /** Everything the checklist and the dashboard need, in a handful of queries (fine for ~600 students). */
  async facts(organizationId: string) {
    const [inst, buses, staff, routes, students, studentsWithoutStop, studentsWithoutParent, links, holidays] = await Promise.all([
      this.campus.institute(organizationId),
      this.prisma.campusBus.findMany({ where: { organizationId } }),
      this.prisma.campusStaff.findMany({ where: { organizationId, active: true } }),
      this.prisma.campusRoute.findMany({ where: { organizationId, active: true }, include: { bus: true, driver: true, attendant: true, _count: { select: { stops: true } } } }),
      this.prisma.student.count({ where: { organizationId, transport: 'ACTIVE' } }),
      this.prisma.student.count({ where: { organizationId, transport: 'ACTIVE', stopId: null } }),
      this.prisma.student.count({ where: { organizationId, transport: 'ACTIVE', guardians: { none: { status: { not: 'REMOVED' } } } } }),
      this.prisma.guardianLink.groupBy({ by: ['status'], where: { organizationId }, _count: { _all: true } }),
      this.prisma.campusHoliday.count({ where: { organizationId, date: { gte: new Date() } } }),
    ]);
    const perRoute = await this.campus.studentsPerRoute(organizationId);
    const routeProblems = routes.map((r) => ({
      route: r,
      students: perRoute.get(r.id) ?? 0,
      problems: [
        ...(r.bus ? busProblems(r.bus, inst.today, perRoute.get(r.id) ?? 0) : ['No bus']),
        ...(r.driver ? staffProblems(r.driver, inst.today) : ['No driver']),
        ...(r.attendant ? staffProblems(r.attendant, inst.today) : ['No attendant']),
      ],
    }));
    const linkCount = (s: string) => links.find((l) => l.status === s)?._count._all ?? 0;
    return { inst, buses, staff, routes, routeProblems, students, studentsWithoutStop, studentsWithoutParent, holidays, links: { invited: linkCount('INVITED'), pending: linkCount('PENDING'), approved: linkCount('APPROVED') } };
  }

  private steps(f: Awaited<ReturnType<CampusSetupController['facts']>>): Step[] {
    const papersOk = f.buses.length > 0 && f.buses.every((b) => busPapers(b, f.inst.today).every((p) => p.state === 'OK' || p.state === 'DUE_SOON'));
    const drivers = f.staff.filter((s) => s.kind === 'DRIVER');
    const attendants = f.staff.filter((s) => s.kind === 'ATTENDANT');
    const unverified = f.staff.filter((s) => s.policeCheck !== 'VERIFIED').length;
    const routesWithStops = f.routes.filter((r) => r._count.stops >= 2).length;
    const blocked = f.routeProblems.filter((r) => r.problems.length).length;
    // Step status comes from the data; nobody ticks a box by hand.
    return [
      { key: 'rules', title: 'Set rules and holidays', done: f.holidays > 0, detail: f.holidays ? `${f.holidays} upcoming holidays` : 'Add the holidays so no trips run on them', href: '/campus/settings' },
      { key: 'buses', title: 'Add buses with papers', done: papersOk, detail: f.buses.length ? (papersOk ? `${f.buses.length} buses, papers valid` : 'Some bus papers are missing or expired') : 'No buses yet', href: '/campus/buses' },
      {
        key: 'staff',
        title: 'Add drivers and attendants',
        done: drivers.length > 0 && attendants.length > 0 && unverified === 0,
        detail: `${drivers.length} drivers, ${attendants.length} attendants${unverified ? `, ${unverified} police checks pending` : ''}`,
        href: '/campus/staff',
      },
      { key: 'routes', title: 'Create routes and stops', done: f.routes.length > 0 && routesWithStops === f.routes.length, detail: f.routes.length ? `${routesWithStops} of ${f.routes.length} routes have stops` : 'No routes yet', href: '/campus/routes' },
      { key: 'crew', title: 'Put a bus and crew on every route', done: f.routes.length > 0 && blocked === 0, detail: blocked ? `${blocked} routes cannot run yet` : f.routes.length ? 'Every route can run' : 'Create routes first', href: '/campus/routes' },
      { key: 'students', title: 'Import students', done: f.students > 0 && f.studentsWithoutStop === 0, detail: f.students ? (f.studentsWithoutStop ? `${f.studentsWithoutStop} students have no stop` : `${f.students} students, all on a stop`) : 'No students yet', href: '/campus/students' },
      { key: 'parents', title: 'Invite parents', done: f.students > 0 && f.studentsWithoutParent === 0, detail: f.studentsWithoutParent ? `${f.studentsWithoutParent} students have no parent invited` : `${f.links.invited + f.links.pending + f.links.approved} parents invited`, href: '/campus/parents' },
    ];
  }

  @Get('setup')
  @CampusOffice(VIEW_ROLES)
  async setup(@Org() org: OrgContext) {
    const f = await this.facts(org.organizationId);
    const steps = this.steps(f);
    return { data: { institute: f.inst.name, kind: f.inst.kind, steps, readyToGoLive: steps.every((s) => s.done), goLiveAt: f.inst.settings.goLiveAt } };
  }

  /** Parents see nothing until the institute goes live. Allowed only when every setup step is done. */
  @Post('go-live')
  @HttpCode(200)
  @CampusOffice(TRANSPORT_ROLES)
  async goLive(@Auth() auth: AuthContext, @Org() org: OrgContext) {
    const f = await this.facts(org.organizationId);
    if (f.inst.settings.goLiveAt) return { data: { goLiveAt: f.inst.settings.goLiveAt } };
    const open = this.steps(f).filter((s) => !s.done);
    if (open.length) throw new AppError('CONFLICT', `Finish these first: ${open.map((s) => s.title.toLowerCase()).join('; ')}.`, 409);
    const goLiveAt = new Date().toISOString();
    const o = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId }, select: { campusSettings: true } });
    await this.prisma.organization.update({ where: { id: org.organizationId }, data: { campusSettings: { ...((o.campusSettings as object) ?? {}), goLiveAt } as Prisma.InputJsonValue } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_WENT_LIVE', entityType: 'organization', entityId: org.organizationId, after: { goLiveAt } });
    return { data: { goLiveAt } };
  }

  /** W-02: alerts first (things that stop a bus today), then counts, routes and a to-do list for the next 30 days. */
  @Get('dashboard')
  @CampusOffice(VIEW_ROLES)
  async dashboard(@Org() org: OrgContext) {
    const f = await this.facts(org.organizationId);
    const today = f.inst.today;
    // Today's crews, after any duty-roster cover for leave or breakdown.
    const roster = await this.campus.roster(org.organizationId, today);
    const alerts = roster.routes.filter((r) => !r.ready && f.inst.settings.goLiveAt).map((r) => ({ kind: 'ROUTE_BLOCKED', title: `${r.name} cannot run`, detail: r.problems.join('. '), href: '/campus/roster' }));
    const todo: { kind: string; title: string; detail: string; due: string | null; href: string }[] = [];
    for (const b of f.buses) {
      for (const p of busPapers(b, today)) {
        if (p.state === 'EXPIRED' || p.state === 'DUE_SOON') todo.push({ kind: 'BUS_PAPER', title: `${b.number}: ${p.label.toLowerCase()} ${p.state === 'EXPIRED' ? 'expired' : `ends in ${p.daysLeft} days`}`, detail: b.plateNumber, due: p.until, href: '/campus/buses' });
      }
    }
    for (const s of f.staff) {
      const until = isoDay(s.licenceUntil);
      if (s.kind === 'DRIVER' && until && daysUntil(until, today) <= DUE_SOON_DAYS) todo.push({ kind: 'LICENCE', title: `${s.name}: driving licence ${until < today ? 'expired' : `ends in ${daysUntil(until, today)} days`}`, detail: s.phone, due: until, href: '/campus/staff' });
      if (s.policeCheck === 'PENDING') todo.push({ kind: 'POLICE_CHECK', title: `${s.name}: police check pending`, detail: 'No duty until verified', due: null, href: '/campus/staff' });
    }
    if (f.inst.licenseEndsAt) {
      const left = licenseDaysLeft({ expiresAt: f.inst.licenseEndsAt });
      if (left !== null && left <= DUE_SOON_DAYS) todo.push({ kind: 'LICENSE', title: `RYDO Campus licence ends in ${Math.max(left, 0)} days`, detail: 'Contact RYDO to renew', due: isoDay(f.inst.licenseEndsAt), href: '/campus/settings' });
    }
    if (f.links.pending) todo.push({ kind: 'PARENTS_PENDING', title: `${f.links.pending} ${f.links.pending === 1 ? 'parent is' : 'parents are'} waiting for approval`, detail: 'Check and approve their access', due: null, href: '/campus/parents' });
    todo.sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
    return {
      data: {
        live: !!f.inst.settings.goLiveAt,
        alerts,
        counts: {
          buses: f.buses.length,
          routes: roster.routes.length,
          routesReady: roster.routes.filter((r) => r.ready).length,
          coversToday: roster.routes.filter((r) => r.change).length,
          students: f.students,
          studentsWithoutStop: f.studentsWithoutStop,
          seatLimit: f.inst.seatLimit,
          drivers: f.staff.filter((s) => s.kind === 'DRIVER').length,
          attendants: f.staff.filter((s) => s.kind === 'ATTENDANT').length,
          parentsInvited: f.links.invited + f.links.pending + f.links.approved,
          parentsApproved: f.links.approved,
        },
        routes: roster.routes.map((r) => ({ id: r.id, name: r.name, students: r.students, seats: r.today.bus?.seats ?? null, bus: r.today.bus?.number ?? null, ready: r.ready, problems: r.problems, covered: !!r.change })),
        todo,
      },
    };
  }

  // ── Settings: rules and holidays ──

  @Get('settings')
  @CampusOffice(VIEW_ROLES)
  async settings(@Org() org: OrgContext) {
    const inst = await this.campus.institute(org.organizationId);
    const holidays = await this.prisma.campusHoliday.findMany({ where: { organizationId: org.organizationId }, orderBy: { date: 'asc' } });
    return { data: { settings: inst.settings, holidays: holidays.map((h) => ({ id: h.id, date: isoDay(h.date), name: h.name })), license: { seatLimit: inst.seatLimit, vehicleLimit: inst.vehicleLimit, endsAt: inst.licenseEndsAt } } };
  }

  @Put('settings')
  @CampusOffice(TRANSPORT_ROLES)
  async saveSettings(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(campusSettingsSchema)) b: CampusSettings) {
    const o = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId }, select: { campusSettings: true } });
    const before = (o.campusSettings ?? {}) as Record<string, unknown>;
    // goLiveAt is kept: only the go-live action sets it.
    await this.prisma.organization.update({ where: { id: org.organizationId }, data: { campusSettings: { ...b, ...(before.goLiveAt ? { goLiveAt: before.goLiveAt } : {}) } as Prisma.InputJsonValue } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_SETTINGS_CHANGED', entityType: 'organization', entityId: org.organizationId, before, after: b });
    return { data: (await this.campus.institute(org.organizationId)).settings };
  }

  @Post('holidays')
  @CampusOffice(TRANSPORT_ROLES)
  async addHoliday(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(holidaySchema)) b: z.infer<typeof holidaySchema>) {
    const h = await this.prisma.campusHoliday.create({ data: { organizationId: org.organizationId, date: dbDay(b.date)!, name: b.name } }).catch((e) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new AppError('CONFLICT', 'There is already a holiday on this day.', 409, { date: 'Already a holiday' });
      throw e;
    });
    const notified = b.notifyParents
      ? await this.campus.notifyAllParents(org.organizationId, {
          type: 'CAMPUS_HOLIDAY_ADDED',
          title: `School holiday: ${b.name}`,
          body: `${b.name} is on ${b.date}. No school transport will run on this day.`,
          data: { holidayId: h.id, date: b.date },
          email: true,
        })
      : 0;
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_HOLIDAY_ADDED', entityType: 'campus_holiday', entityId: h.id, after: { ...b, notifiedParents: notified } });
    return { data: { id: h.id, date: b.date, name: b.name, notifiedParents: notified } };
  }

  @Delete('holidays/:id')
  @HttpCode(200)
  @CampusOffice(TRANSPORT_ROLES)
  async deleteHoliday(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const h = await this.prisma.campusHoliday.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!h) throw new AppError('NOT_FOUND', 'Holiday not found.', 404);
    await this.prisma.campusHoliday.delete({ where: { id } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_HOLIDAY_DELETED', entityType: 'campus_holiday', entityId: id, before: { date: isoDay(h.date), name: h.name } });
    return { data: { id } };
  }
}
