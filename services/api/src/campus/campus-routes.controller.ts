import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { routeCrewSchema, routeSchema, stopOrderSchema, stopSchema, type RouteCrew, type StopInput } from '@rydo/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { CampusService } from './campus.service';
import { CampusOffice, TRANSPORT_ROLES, VIEW_ROLES, busProblems, staffProblems } from './campus-rules';

const routeInclude = {
  bus: true,
  driver: true,
  attendant: true,
  stops: { orderBy: { position: 'asc' }, include: { _count: { select: { students: { where: { transport: 'ACTIVE' } } } } } },
} satisfies Prisma.CampusRouteInclude;
type RouteRow = Prisma.CampusRouteGetPayload<{ include: typeof routeInclude }>;

/** W-04 Routes & stops and W-05 Duty roster (the regular crew of each route). */
@Controller('admin/campus')
export class CampusRoutesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly campus: CampusService,
  ) {}

  private shape(r: RouteRow, today: string) {
    const students = r.stops.reduce((n, s) => n + s._count.students, 0);
    const problems = [
      ...(r.bus ? busProblems(r.bus, today, students) : ['No bus']),
      ...(r.driver ? staffProblems(r.driver, today) : ['No driver']),
      ...(r.attendant ? staffProblems(r.attendant, today) : ['No attendant']),
    ];
    return {
      id: r.id,
      name: r.name,
      active: r.active,
      students,
      seats: r.bus?.seats ?? null,
      bus: r.bus ? { id: r.bus.id, number: r.bus.number, plateNumber: r.bus.plateNumber, seats: r.bus.seats } : null,
      driver: r.driver ? { id: r.driver.id, name: r.driver.name, phone: r.driver.phone } : null,
      attendant: r.attendant ? { id: r.attendant.id, name: r.attendant.name, phone: r.attendant.phone } : null,
      ready: problems.length === 0,
      problems,
      // Morning order; the afternoon drop is the same list reversed.
      stops: r.stops.map((s) => ({ id: s.id, position: s.position, name: s.name, landmark: s.landmark, lat: s.lat, lng: s.lng, pickupTime: s.pickupTime, dropTime: s.dropTime, monthlyFee: s.monthlyFee, students: s._count.students })),
    };
  }

  private async one(org: OrgContext, id: string) {
    const [r, { today }] = await Promise.all([this.prisma.campusRoute.findFirst({ where: { id, organizationId: org.organizationId }, include: routeInclude }), this.campus.institute(org.organizationId)]);
    if (!r) throw new AppError('NOT_FOUND', 'Route not found.', 404);
    return this.shape(r, today);
  }

  @Get('routes')
  @CampusOffice(VIEW_ROLES)
  async list(@Org() org: OrgContext) {
    const [rows, { today }] = await Promise.all([
      this.prisma.campusRoute.findMany({ where: { organizationId: org.organizationId }, include: routeInclude, orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
      this.campus.institute(org.organizationId),
    ]);
    return { data: rows.map((r) => this.shape(r, today)) };
  }

  @Get('routes/:id')
  @CampusOffice(VIEW_ROLES)
  async get(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.one(org, id) };
  }

  @Post('routes')
  @CampusOffice(TRANSPORT_ROLES)
  async create(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(routeSchema)) b: z.infer<typeof routeSchema>) {
    const r = await this.prisma.campusRoute.create({ data: { organizationId: org.organizationId, name: b.name } }).catch((e) => this.nameClash(e));
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_ROUTE_CREATED', entityType: 'campus_route', entityId: r.id, after: b });
    return { data: await this.one(org, r.id) };
  }

  @Patch('routes/:id')
  @CampusOffice(TRANSPORT_ROLES)
  async rename(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(routeSchema)) b: z.infer<typeof routeSchema>) {
    const { count } = await this.prisma.campusRoute.updateMany({ where: { id, organizationId: org.organizationId }, data: { name: b.name } }).catch((e) => this.nameClash(e));
    if (!count) throw new AppError('NOT_FOUND', 'Route not found.', 404);
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_ROUTE_RENAMED', entityType: 'campus_route', entityId: id, after: b });
    return { data: await this.one(org, id) };
  }

  /** A route can go only when no student uses any of its stops. */
  @Delete('routes/:id')
  @HttpCode(200)
  @CampusOffice(TRANSPORT_ROLES)
  async remove(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.one(org, id);
    if (r.students > 0 || (await this.prisma.student.count({ where: { organizationId: org.organizationId, stop: { routeId: id } } })) > 0) {
      throw new AppError('STOP_IN_USE', `${r.name} still has students. Move them to another stop first.`, 409);
    }
    await this.prisma.campusRoute.delete({ where: { id } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_ROUTE_DELETED', entityType: 'campus_route', entityId: id, before: { name: r.name } });
    return { data: { id } };
  }

  /**
   * Set the route's bus, driver and attendant (or clear one with null). Refused with the reasons when the bus or a person
   * can't be on duty: on another route, on leave, in the workshop, expired paper, too few seats, police check pending.
   */
  @Put('routes/:id/crew')
  @CampusOffice(TRANSPORT_ROLES)
  async crew(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(routeCrewSchema)) b: RouteCrew) {
    const before = await this.prisma.campusRoute.findFirst({ where: { id, organizationId: org.organizationId }, include: { bus: true, driver: true, attendant: true } });
    if (!before) throw new AppError('NOT_FOUND', 'Route not found.', 404);
    const problems = await this.campus.crewProblems(org.organizationId, id, b);
    if (problems.length) throw new AppError('CREW_BLOCKED', `${problems.join('. ')}.`, 409);
    await this.prisma.campusRoute.update({ where: { id }, data: b });
    const after = await this.one(org, id);
    await this.audit.log({
      organizationId: org.organizationId,
      actorUserId: auth.userId,
      action: 'CAMPUS_CREW_CHANGED',
      entityType: 'campus_route',
      entityId: id,
      before: { bus: before.bus?.number ?? null, driver: before.driver?.name ?? null, attendant: before.attendant?.name ?? null },
      after: { bus: after.bus?.number ?? null, driver: after.driver?.name ?? null, attendant: after.attendant?.name ?? null },
    });
    // Parents of the route hear about a new bus or crew (only once the institute is live).
    const changed = before.busId !== b.busId || before.driverId !== b.driverId || before.attendantId !== b.attendantId;
    if (changed && (b.busId || b.driverId || b.attendantId)) {
      const parts = [after.bus && `bus ${after.bus.number} (${after.bus.plateNumber})`, after.driver && `driver ${after.driver.name}`, after.attendant && `attendant ${after.attendant.name}`].filter(Boolean);
      await this.campus.notifyParentsOfStops(org.organizationId, after.stops.map((s) => s.id), {
        type: 'CAMPUS_CREW_CHANGED',
        title: `${after.name}: change of bus or staff`,
        body: `From now, ${after.name} runs with ${parts.join(', ')}.`,
        data: { routeId: id },
      });
    }
    return { data: after };
  }

  // ── Stops ──

  /** A new stop goes at the end of the morning order. */
  @Post('routes/:id/stops')
  @CampusOffice(TRANSPORT_ROLES)
  async addStop(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(stopSchema)) b: StopInput) {
    const route = await this.prisma.campusRoute.findFirst({ where: { id, organizationId: org.organizationId }, select: { id: true, _count: { select: { stops: true } } } });
    if (!route) throw new AppError('NOT_FOUND', 'Route not found.', 404);
    const s = await this.prisma.campusRouteStop.create({ data: { organizationId: org.organizationId, routeId: id, position: route._count.stops + 1, ...b } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STOP_ADDED', entityType: 'campus_stop', entityId: s.id, after: { routeId: id, ...b } });
    return { data: await this.one(org, id) };
  }

  /** Changing a stop's pickup or drop time tells the parents of that stop. */
  @Patch('stops/:id')
  @CampusOffice(TRANSPORT_ROLES)
  async updateStop(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(stopSchema)) b: StopInput) {
    const before = await this.prisma.campusRouteStop.findFirst({ where: { id, organizationId: org.organizationId }, include: { route: { select: { name: true } } } });
    if (!before) throw new AppError('NOT_FOUND', 'Stop not found.', 404);
    await this.prisma.campusRouteStop.update({ where: { id }, data: b });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STOP_UPDATED', entityType: 'campus_stop', entityId: id, before: { name: before.name, pickupTime: before.pickupTime, dropTime: before.dropTime }, after: b });
    if (before.pickupTime !== b.pickupTime || before.dropTime !== b.dropTime) {
      await this.campus.notifyParentsOfStops(org.organizationId, [id], {
        type: 'CAMPUS_STOP_TIME_CHANGED',
        title: `New bus times at ${b.name}`,
        body: `${before.route.name}, ${b.name}: morning pickup ${b.pickupTime}, afternoon drop ${b.dropTime}.`,
        data: { stopId: id },
      });
    }
    return { data: await this.one(org, before.routeId) };
  }

  /** A stop with students can't be deleted. The stops after it move up one place. */
  @Delete('stops/:id')
  @HttpCode(200)
  @CampusOffice(TRANSPORT_ROLES)
  async deleteStop(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const stop = await this.prisma.campusRouteStop.findFirst({ where: { id, organizationId: org.organizationId }, include: { _count: { select: { students: true } } } });
    if (!stop) throw new AppError('NOT_FOUND', 'Stop not found.', 404);
    if (stop._count.students) throw new AppError('STOP_IN_USE', `${stop._count.students} ${stop._count.students === 1 ? 'student uses' : 'students use'} ${stop.name}. Move them to another stop first.`, 409);
    await this.prisma.$transaction([
      this.prisma.campusRouteStop.delete({ where: { id } }),
      this.prisma.campusRouteStop.updateMany({ where: { routeId: stop.routeId, position: { gt: stop.position } }, data: { position: { decrement: 1 } } }),
    ]);
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STOP_DELETED', entityType: 'campus_stop', entityId: id, before: { name: stop.name } });
    return { data: await this.one(org, stop.routeId) };
  }

  /** New morning order. Must list every stop of the route exactly once. */
  @Put('routes/:id/stop-order')
  @CampusOffice(TRANSPORT_ROLES)
  async reorder(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(stopOrderSchema)) b: z.infer<typeof stopOrderSchema>) {
    const stops = await this.prisma.campusRouteStop.findMany({ where: { routeId: id, organizationId: org.organizationId }, select: { id: true } });
    if (!stops.length) throw new AppError('NOT_FOUND', 'Route not found.', 404);
    const have = new Set(stops.map((s) => s.id));
    if (b.stopIds.length !== have.size || new Set(b.stopIds).size !== have.size || !b.stopIds.every((s) => have.has(s))) {
      throw new AppError('VALIDATION_ERROR', 'List every stop of this route once.', 400, { stopIds: 'Every stop, once' });
    }
    await this.prisma.$transaction(b.stopIds.map((sid, i) => this.prisma.campusRouteStop.update({ where: { id: sid }, data: { position: i + 1 } })));
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CAMPUS_STOPS_REORDERED', entityType: 'campus_route', entityId: id, after: b });
    return { data: await this.one(org, id) };
  }

  private nameClash(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new AppError('CONFLICT', 'Another route already has this name.', 409, { name: 'Already used' });
    throw e;
  }
}
