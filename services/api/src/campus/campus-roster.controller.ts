import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { ROSTER_DAYS_AHEAD, dutyChangeSchema, rosterQuerySchema, type DutyChangeInput } from '@rydo/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { CampusService } from './campus.service';
import { CampusOffice, TRANSPORT_ROLES, VIEW_ROLES, daysUntil, dbDay, isoDay } from './campus-rules';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** "Fri 18 Dec" for messages to parents. */
const pretty = (date: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(dbDay(date)!);
const addDays = (date: string, n: number) => isoDay(new Date(dbDay(date)!.getTime() + n * 86_400_000))!;

/**
 * W-05 Duty roster: change the bus, driver or attendant of a route for one day (leave or breakdown).
 * The regular crew stays as it is; the change applies only to that date. Parents of the route are told.
 */
@Controller('admin/campus/roster')
export class CampusRosterController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly campus: CampusService,
  ) {}

  /** The roster for one day (default today), plus the next 7 days with holidays and how many changes each has. */
  @Get()
  @CampusOffice(VIEW_ROLES)
  async get(@Org() org: OrgContext, @Query(new ZodPipe(rosterQuerySchema)) q: z.infer<typeof rosterQuerySchema>) {
    const { today } = await this.campus.institute(org.organizationId);
    const date = q.date ?? today;
    const last = addDays(today, 6);
    const [roster, holidays, changes] = await Promise.all([
      this.campus.roster(org.organizationId, date),
      this.prisma.campusHoliday.findMany({ where: { organizationId: org.organizationId, date: { gte: dbDay(today)!, lte: dbDay(last)! } }, select: { date: true, name: true } }),
      this.prisma.campusDutyChange.groupBy({ by: ['date'], where: { organizationId: org.organizationId, date: { gte: dbDay(today)!, lte: dbDay(last)! } }, _count: { _all: true } }),
    ]);
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(today, i);
      return { date: d, holiday: holidays.find((h) => isoDay(h.date) === d)?.name ?? null, changes: changes.find((c) => isoDay(c.date) === d)?._count._all ?? 0 };
    });
    return { data: { ...roster, today, days, maxDate: addDays(today, ROSTER_DAYS_AHEAD) } };
  }

  /** Put a different bus, driver or attendant on a route for one day. Refused with the reasons if the new crew can't run. */
  @Put(':routeId')
  @CampusOffice(TRANSPORT_ROLES)
  async set(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('routeId', ParseUUIDPipe) routeId: string, @Body(new ZodPipe(dutyChangeSchema)) b: DutyChangeInput) {
    const organizationId = org.organizationId;
    const { today } = await this.campus.institute(organizationId);
    this.checkDate(b.date, today);
    const [route, holiday] = await Promise.all([
      this.prisma.campusRoute.findFirst({ where: { id: routeId, organizationId, active: true } }),
      this.prisma.campusHoliday.findFirst({ where: { organizationId, date: dbDay(b.date)! } }),
    ]);
    if (!route) throw new AppError('NOT_FOUND', 'Route not found.', 404);
    if (holiday) throw new AppError('CONFLICT', `${pretty(b.date)} is a holiday (${holiday.name}). No buses run that day.`, 409, { date: 'Holiday' });
    // Picking the regular one is the same as no change for that role.
    const data = {
      busId: b.busId === route.busId ? null : b.busId,
      driverId: b.driverId === route.driverId ? null : b.driverId,
      attendantId: b.attendantId === route.attendantId ? null : b.attendantId,
      reason: b.reason,
      note: b.note || null,
    };
    if (!data.busId && !data.driverId && !data.attendantId) throw new AppError('VALIDATION_ERROR', `That is ${route.name}'s regular crew. Pick someone or something different.`, 400, { busId: 'Same as regular' });
    for (const [field, id, kind] of [['driverId', data.driverId, 'DRIVER'], ['attendantId', data.attendantId, 'ATTENDANT']] as const) {
      if (id && !(await this.prisma.campusStaff.findFirst({ where: { id, organizationId, kind } }))) throw new AppError('NOT_FOUND', 'Person not found.', 404, { [field]: `Pick one of your ${kind === 'DRIVER' ? 'drivers' : 'attendants'}` });
    }
    if (data.busId && !(await this.prisma.campusBus.findFirst({ where: { id: data.busId, organizationId } }))) throw new AppError('NOT_FOUND', 'Bus not found.', 404, { busId: 'Pick one of your buses' });

    const before = await this.prisma.campusDutyChange.findUnique({ where: { routeId_date: { routeId, date: dbDay(b.date)! } } });
    // Save and check together: if the route can't run with this crew, nothing is kept.
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.campusDutyChange.upsert({
        where: { routeId_date: { routeId, date: dbDay(b.date)! } },
        create: { organizationId, routeId, date: dbDay(b.date)!, createdByUserId: auth.userId, ...data },
        update: { ...data, createdByUserId: auth.userId },
      });
      const r = (await this.campus.roster(organizationId, b.date, tx)).routes.find((x) => x.id === routeId)!;
      if (r.problems.length) throw new AppError('CREW_BLOCKED', `${route.name} can't run on ${pretty(b.date)}: ${r.problems.join('. ')}.`, 409);
      return r;
    });
    await this.audit.log({
      organizationId,
      actorUserId: auth.userId,
      action: before ? 'CAMPUS_DUTY_CHANGE_UPDATED' : 'CAMPUS_DUTY_CHANGE_ADDED',
      entityType: 'campus_route',
      entityId: routeId,
      after: { date: b.date, reason: b.reason, note: data.note, bus: row.today.bus?.number ?? null, driver: row.today.driver?.name ?? null, attendant: row.today.attendant?.name ?? null },
    });
    const parts = [
      data.busId && row.today.bus && `bus ${row.today.bus.number} (${row.today.bus.plateNumber})`,
      data.driverId && row.today.driver && `driver ${row.today.driver.name}`,
      data.attendantId && row.today.attendant && `attendant ${row.today.attendant.name}`,
    ].filter(Boolean);
    await this.campus.notifyParentsOfStops(organizationId, await this.campus.stopIdsOfRoute(organizationId, routeId), {
      type: 'CAMPUS_DUTY_CHANGED',
      title: `${route.name} on ${pretty(b.date)}`,
      body: `On ${pretty(b.date)}, ${route.name} runs with ${parts.join(', ')}. Pickup times stay the same.`,
      data: { routeId, date: b.date },
    });
    return { data: (await this.get(org, { date: b.date })).data };
  }

  /** Go back to the regular crew for that day. */
  @Delete(':routeId/:date')
  @HttpCode(200)
  @CampusOffice(TRANSPORT_ROLES)
  async clear(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('routeId', ParseUUIDPipe) routeId: string, @Param('date') date: string) {
    const organizationId = org.organizationId;
    if (!DAY.test(date)) throw new AppError('VALIDATION_ERROR', 'Use a date like 2027-03-31.', 400, { date: 'Bad date' });
    const { today } = await this.campus.institute(organizationId);
    if (date < today) throw new AppError('VALIDATION_ERROR', 'That day is over. Past days are kept as they ran.', 400, { date: 'In the past' });
    const c = await this.prisma.campusDutyChange.findFirst({ where: { organizationId, routeId, date: dbDay(date)! }, include: { route: { select: { name: true } } } });
    if (!c) throw new AppError('NOT_FOUND', 'No change for that day.', 404);
    await this.prisma.campusDutyChange.delete({ where: { id: c.id } });
    await this.audit.log({ organizationId, actorUserId: auth.userId, action: 'CAMPUS_DUTY_CHANGE_REMOVED', entityType: 'campus_route', entityId: routeId, before: { date, reason: c.reason, note: c.note } });
    await this.campus.notifyParentsOfStops(organizationId, await this.campus.stopIdsOfRoute(organizationId, routeId), {
      type: 'CAMPUS_DUTY_CHANGED',
      title: `${c.route.name} on ${pretty(date)}`,
      body: `On ${pretty(date)}, ${c.route.name} runs with its usual bus and staff.`,
      data: { routeId, date },
    });
    return { data: (await this.get(org, { date })).data };
  }

  private checkDate(date: string, today: string) {
    if (date < today) throw new AppError('VALIDATION_ERROR', 'That day is over. Pick today or a later day.', 400, { date: 'In the past' });
    if (daysUntil(date, today) > ROSTER_DAYS_AHEAD) throw new AppError('VALIDATION_ERROR', `Plan at most ${ROSTER_DAYS_AHEAD} days ahead.`, 400, { date: 'Too far ahead' });
  }
}
