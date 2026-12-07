import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { DEFAULT_ORG_SETTINGS, HISTORY_PAGE, ONE_OFF_DAYS_AHEAD, ridePlanEditSchema, type RidePlanEdit, type RidePlanView, historyQuerySchema, orgFeatures, ridePlanSchema, type HistoryQuery, type OrgSettings, type RidePlanInput } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped, RequireFeature } from '../tenancy/decorators';
import { RideGeneratorService } from './ride-generator.service';
import { WaitlistService } from '../commute/waitlist.service';
import { assertNotPaused } from '../tenancy/member-pause';
import { BookingService } from './booking.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RideAlertsService } from '../commute/ride-alerts.service';
import { RegularRidesService } from './regular-rides.service';

/** A verified driver's published rides (mobile app). */
@Controller()
@OrgScoped()
@RequireFeature('share')
export class RidePlansController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly generator: RideGeneratorService,
    private readonly waitlist: WaitlistService,
    private readonly booking: BookingService,
    private readonly notify: NotificationsService,
    private readonly alerts: RideAlertsService,
    private readonly regular: RegularRidesService,
  ) {}

  /** My plan with its company time zone (for turning a time of day into each ride's departure). */
  private async myPlan(org: OrgContext, id: string) {
    const [p] = await this.prisma.$queryRaw<{ id: string; active: boolean; originLabel: string; destinationLabel: string; departTime: string; returnTime: string | null; daysOfWeek: number[]; oneOffDate: string | null; seats: number; womenOnly: boolean; vehicleId: string; tz: string }[]>`
      SELECT p.id, p.active, p.origin_label AS "originLabel", p.destination_label AS "destinationLabel",
        to_char(p.depart_time, 'HH24:MI') AS "departTime", to_char(p.return_time, 'HH24:MI') AS "returnTime",
        p.days_of_week AS "daysOfWeek", to_char(p.one_off_date, 'YYYY-MM-DD') AS "oneOffDate", p.seats, p.women_only AS "womenOnly",
        p.vehicle_id AS "vehicleId", o.timezone AS tz
      FROM ride_plans p JOIN organizations o ON o.id = p.organization_id
      WHERE p.id = ${id}::uuid AND p.organization_id = ${org.organizationId}::uuid AND p.driver_membership_id = ${org.membershipId}::uuid`;
    if (!p) throw new AppError('NOT_FOUND', 'Ride plan not found.', 404);
    return p;
  }

  /** The plan's rides still to come; `leg` tells the outbound (leave time) from the return ride by their local time of day. */
  private async upcoming(planId: string, departTime: string, tz: string) {
    return this.prisma.$queryRaw<{ id: string; departAt: Date; status: string; leg: 'OUT' | 'RETURN'; seatsBooked: number; seatsTotal: number; riders: number; localDate: string }[]>`
      SELECT r.id, r.depart_at AS "departAt", r.status::text AS status,
        CASE WHEN to_char(r.depart_at AT TIME ZONE ${tz}, 'HH24:MI') = ${departTime} THEN 'OUT' ELSE 'RETURN' END AS leg,
        r.seats_booked AS "seatsBooked", r.seats_total AS "seatsTotal",
        (SELECT count(*)::int FROM bookings b WHERE b.ride_id = r.id AND b.status = 'CONFIRMED') AS riders,
        to_char(r.depart_at AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS "localDate"
      FROM rides r WHERE r.ride_plan_id = ${planId}::uuid AND r.status IN ('SCHEDULED', 'FULL') AND r.depart_at > now()
      ORDER BY r.depart_at`;
  }

  @Post('ride-plans')
  async publish(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(ridePlanSchema)) b: RidePlanInput) {
    const driver = await this.prisma.driverProfile.findUnique({ where: { membershipId: org.membershipId }, include: { vehicles: true } });
    if (!driver || driver.status !== 'VERIFIED') throw new AppError('FORBIDDEN', 'Only drivers verified by HR can publish rides.', 403);
    await assertNotPaused(this.prisma, org.membershipId, 'OFFER');
    const vehicle = driver.vehicles.find((v) => v.id === b.vehicleId && v.active);
    if (!vehicle) throw new AppError('NOT_FOUND', 'Vehicle not found.', 404);
    if (vehicle.checkStatus !== 'VERIFIED') throw new AppError('CONFLICT', 'This vehicle has not passed the vehicle check yet. Open Vehicles and run the check first.', 409);
    if (b.seats > vehicle.seatCapacity) throw new AppError('VALIDATION_ERROR', `This ${vehicle.type === 'CAR' ? 'car' : 'bike'} has ${vehicle.seatCapacity} passenger seat(s).`, 400, { seats: `At most ${vehicle.seatCapacity}` });
    if (b.oneOffDate) {
      // The company's own calendar day: not in the past, and not too far ahead.
      const { timezone } = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId }, select: { timezone: true } });
      const day = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
      if (b.oneOffDate < day(Date.now())) throw new AppError('VALIDATION_ERROR', 'That date has already passed.', 400, { oneOffDate: 'Pick today or a later date' });
      if (b.oneOffDate > day(Date.now() + ONE_OFF_DAYS_AHEAD * 86_400_000)) throw new AppError('VALIDATION_ERROR', `Pick a date within the next ${ONE_OFF_DAYS_AHEAD} days.`, 400, { oneOffDate: `Within ${ONE_OFF_DAYS_AHEAD} days` });
    }
    if (b.womenOnly) {
      const company = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      const settings = { ...DEFAULT_ORG_SETTINGS, ...(company.settings as Partial<OrgSettings>) };
      if (!settings.womenOnlyEnabled || !orgFeatures(company.features).womenOnly) throw new AppError('VALIDATION_ERROR', 'Your company has turned off women-only rides.', 400, { womenOnly: 'Not available' });
    }

    const [row] = await this.prisma.$queryRaw<{ id: string }[]>`
      INSERT INTO ride_plans (id, organization_id, driver_membership_id, vehicle_id, origin_label, origin, destination_label, destination,
        depart_time, return_time, days_of_week, one_off_date, seats, women_only, notes, active, created_at, updated_at)
      VALUES (gen_random_uuid(), ${org.organizationId}::uuid, ${org.membershipId}::uuid, ${vehicle.id}::uuid,
        ${b.origin.label}, ST_SetSRID(ST_MakePoint(${b.origin.lng}, ${b.origin.lat}), 4326)::geography,
        ${b.destination.label}, ST_SetSRID(ST_MakePoint(${b.destination.lng}, ${b.destination.lat}), 4326)::geography,
        ${b.departTime}::time, ${b.returnTime ?? null}::time, ${b.daysOfWeek}::int[], ${b.oneOffDate ?? null}::date,
        ${b.seats}, ${b.womenOnly}, ${b.notes ?? null}, true, now(), now())
      RETURNING id`;
    const rides = await this.generator.generateForPlan(row.id);
    // New seats: people waiting for this route and time get them first.
    await this.waitlist.check(org.organizationId).catch(() => undefined);
    // People with a ride alert on this route hear about it (shortly, in the background).
    await this.alerts.queue();
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'RIDE_PLAN_PUBLISHED', entityType: 'ride_plan', entityId: row.id, after: b });
    return { data: { id: row.id, ridesCreated: rides } };
  }

  @Get('ride-plans/mine')
  async mine(@Org() org: OrgContext) {
    const rows = await this.prisma.$queryRaw<object[]>`
      SELECT p.id, p.origin_label AS "originLabel", p.destination_label AS "destinationLabel",
        to_char(p.depart_time, 'HH24:MI') AS "departTime", to_char(p.return_time, 'HH24:MI') AS "returnTime",
        p.days_of_week AS "daysOfWeek", to_char(p.one_off_date, 'YYYY-MM-DD') AS "oneOffDate", p.seats, p.women_only AS "womenOnly", p.active,
        (SELECT count(*)::int FROM rides r WHERE r.ride_plan_id = p.id AND r.depart_at > now() AND r.status <> 'CANCELLED') AS "upcomingRides"
      FROM ride_plans p WHERE p.driver_membership_id = ${org.membershipId}::uuid ORDER BY p.active DESC, p.created_at DESC`;
    return { data: rows };
  }

  /** A posted ride: its settings, vehicle and upcoming rides (with how many people booked). */
  @Get('ride-plans/:id')
  async one(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string): Promise<{ data: RidePlanView }> {
    const p = await this.myPlan(org, id);
    const [vehicle, rides, booked] = await Promise.all([
      this.prisma.vehicle.findUniqueOrThrow({ where: { id: p.vehicleId } }),
      this.upcoming(id, p.departTime, p.tz),
      this.prisma.booking.findMany({ where: { status: 'CONFIRMED', ride: { ridePlanId: id, status: { in: ['SCHEDULED', 'FULL'] }, departAt: { gt: new Date() } } }, distinct: ['riderMembershipId'], select: { riderMembershipId: true } }),
    ]);
    return {
      data: {
        id: p.id, active: p.active, originLabel: p.originLabel, destinationLabel: p.destinationLabel, departTime: p.departTime, returnTime: p.returnTime,
        daysOfWeek: p.daysOfWeek, oneOffDate: p.oneOffDate, seats: p.seats, womenOnly: p.womenOnly,
        vehicle: { id: vehicle.id, make: vehicle.make, model: vehicle.model, plateNumber: vehicle.plateNumber, type: vehicle.type, seatCapacity: vehicle.seatCapacity },
        rides: rides.map(({ localDate: _d, ...r }) => ({ ...r, departAt: r.departAt.toISOString() })),
        bookedRiders: booked.length,
      },
    };
  }

  /**
   * Edit a posted ride: leave time, return time (change, add, or null to remove), seats and women-only.
   * Upcoming rides follow the change. With notifyRiders, people booked on a ride whose time changed are told.
   * Removing the return trip cancels those rides the normal way (their riders are always told).
   */
  @Patch('ride-plans/:id')
  async edit(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(ridePlanEditSchema)) b: RidePlanEdit) {
    const p = await this.myPlan(org, id);
    if (!p.active) throw new AppError('CONFLICT', 'This plan is stopped. Publish a new ride instead.', 409);
    const rides = await this.upcoming(id, p.departTime, p.tz);
    const vehicle = await this.prisma.vehicle.findUniqueOrThrow({ where: { id: p.vehicleId } });
    const departTime = b.departTime ?? p.departTime;
    const returnTime = b.returnTime === undefined ? p.returnTime : b.returnTime;
    if (returnTime && returnTime <= departTime) throw new AppError('VALIDATION_ERROR', 'The return must be later than the time you leave.', 400, { returnTime: 'Later than the leave time' });

    if (b.seats !== undefined) {
      if (b.seats > vehicle.seatCapacity) throw new AppError('VALIDATION_ERROR', `This ${vehicle.type === 'CAR' ? 'car' : 'bike'} has ${vehicle.seatCapacity} passenger seat(s).`, 400, { seats: `At most ${vehicle.seatCapacity}` });
      const most = Math.max(0, ...rides.map((r) => r.seatsBooked));
      if (b.seats < most) throw new AppError('VALIDATION_ERROR', `${most} seats are already booked on one of your rides.`, 400, { seats: `At least ${most}` });
    }
    if (b.womenOnly && !p.womenOnly) {
      const company = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      const settings = { ...DEFAULT_ORG_SETTINGS, ...(company.settings as Partial<OrgSettings>) };
      if (!settings.womenOnlyEnabled || !orgFeatures(company.features).womenOnly) throw new AppError('VALIDATION_ERROR', 'Your company has turned off women-only rides.', 400, { womenOnly: 'Not available' });
      const [{ men }] = await this.prisma.$queryRaw<{ men: number }[]>`
        SELECT count(*)::int AS men FROM bookings b JOIN memberships m ON m.id = b.rider_membership_id JOIN users u ON u.id = m.user_id
        WHERE b.status = 'CONFIRMED' AND b.ride_id = ANY(${rides.map((r) => r.id)}::uuid[]) AND u.gender <> 'FEMALE'`;
      if (men) throw new AppError('VALIDATION_ERROR', 'Riders who are not women have booked these rides. Women-only can be switched on for new rides only after they ride or cancel.', 400, { womenOnly: 'Booked riders' });
    }

    // New departure for each ride of a leg whose time changed (same local date). It must still be ahead.
    const moves: { id: string; to: Date; from: Date; leg: 'OUT' | 'RETURN' }[] = [];
    const legTime = { OUT: b.departTime && b.departTime !== p.departTime ? b.departTime : null, RETURN: b.returnTime && p.returnTime && b.returnTime !== p.returnTime ? b.returnTime : null };
    for (const r of rides) {
      const t = legTime[r.leg];
      if (!t) continue;
      const [{ at }] = await this.prisma.$queryRaw<{ at: Date }[]>`SELECT ((${r.localDate}::date + ${t}::time) AT TIME ZONE ${p.tz}) AS at`;
      if (at.getTime() < Date.now() + 10 * 60_000) throw new AppError('VALIDATION_ERROR', 'Your ride today would already have left at that time. Choose a later time.', 400, { [r.leg === 'OUT' ? 'departTime' : 'returnTime']: 'Too early for today' });
      moves.push({ id: r.id, to: at, from: r.departAt, leg: r.leg });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE ride_plans SET depart_time = ${departTime}::time, return_time = ${returnTime}::time,
        seats = ${b.seats ?? p.seats}, women_only = ${b.womenOnly ?? p.womenOnly}, updated_at = now() WHERE id = ${id}::uuid`;
      for (const m of moves) await tx.ride.update({ where: { id: m.id }, data: { departAt: m.to } });
      const ids = rides.map((r) => r.id);
      if (b.seats !== undefined && ids.length) {
        await tx.$executeRaw`UPDATE rides SET seats_total = ${b.seats}, status = CASE WHEN seats_booked >= ${b.seats} THEN 'FULL'::"RideStatus" ELSE 'SCHEDULED'::"RideStatus" END, updated_at = now() WHERE id = ANY(${ids}::uuid[])`;
      }
      if (b.womenOnly !== undefined && ids.length) await tx.ride.updateMany({ where: { id: { in: ids } }, data: { womenOnly: b.womenOnly } });
      await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'RIDE_PLAN_EDITED', entityType: 'ride_plan', entityId: id, before: { departTime: p.departTime, returnTime: p.returnTime, seats: p.seats, womenOnly: p.womenOnly }, after: { departTime, returnTime, seats: b.seats ?? p.seats, womenOnly: b.womenOnly ?? p.womenOnly, movedRides: moves.length, notifyRiders: b.notifyRiders } }, tx);
    });

    // Return trip removed: cancel those rides the normal way (riders lose the ride, so they are always told).
    let cancelledReturns = 0;
    if (b.returnTime === null && p.returnTime) {
      for (const r of rides.filter((x) => x.leg === 'RETURN')) {
        await this.booking.cancelRide(org, r.id, auth.userId, 'The driver no longer offers the return trip').then(() => cancelledReturns++, () => undefined);
      }
    }
    // Return trip added (or seats freed): create the missing rides.
    const created = await this.generator.generateForPlan(id);

    // Tell riders whose ride time changed, if the driver said yes.
    let notified = 0;
    if (b.notifyRiders && moves.length) {
      const bookings = await this.prisma.booking.findMany({ where: { status: 'CONFIRMED', rideId: { in: moves.map((m) => m.id) } }, select: { rideId: true, riderMembershipId: true } });
      const driver = await this.prisma.membership.findUniqueOrThrow({ where: { id: org.membershipId }, include: { user: { select: { name: true } } } });
      const fmt = (d: Date) => new Intl.DateTimeFormat('en-IN', { timeZone: p.tz, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(d);
      const clock = (d: Date) => new Intl.DateTimeFormat('en-IN', { timeZone: p.tz, hour: 'numeric', minute: '2-digit' }).format(d);
      for (const bk of bookings) {
        const m = moves.find((x) => x.id === bk.rideId)!;
        await this.notify.notifyMembership(bk.riderMembershipId, {
          type: 'RIDE_CHANGED',
          title: `${driver.user.name} changed your ride`,
          body: `Your ride on ${fmt(m.to)} now leaves at ${clock(m.to)} (was ${clock(m.from)}). Your seat is still booked; cancel in My trips if the new time does not suit you.`,
          data: { rideId: bk.rideId },
          email: true,
        });
        notified++;
      }
    }
    if (b.seats !== undefined || created) await this.waitlist.check(org.organizationId).catch(() => undefined);
    // Regular riders get seats on rides that were added or freed; alerts hear about new rides.
    if (b.seats !== undefined || created) await Promise.all([this.regular.queue(), this.alerts.queue()]);
    return { data: { id, movedRides: moves.length, cancelledReturns, ridesCreated: created, notified } };
  }

  /**
   * Stops the plan and cancels its rides that are still to come, plus a started trip with nobody on board.
   * Each ride is cancelled the normal way: booked riders are told and their bookings end (see BookingService.cancelRide).
   * A trip with riders on board is left to finish.
   */
  @Delete('ride-plans/:id')
  @HttpCode(200)
  async stop(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const plan = await this.prisma.ridePlan.findFirst({ where: { id, driverMembershipId: org.membershipId, organizationId: org.organizationId } });
    if (!plan) throw new AppError('NOT_FOUND', 'Ride plan not found.', 404);
    await this.prisma.ridePlan.update({ where: { id }, data: { active: false } });
    await this.regular.stopPlan(id);
    const rides = await this.prisma.ride.findMany({
      where: { ridePlanId: id, OR: [{ departAt: { gt: new Date() }, status: { in: ['SCHEDULED', 'FULL'] } }, { status: 'IN_PROGRESS' }] },
      select: { id: true },
    });
    let cancelled = 0;
    let keptRunning = 0;
    for (const r of rides) {
      try {
        await this.booking.cancelRide(org, r.id, auth.userId, 'Driver stopped offering this ride');
        cancelled++;
      } catch (e) {
        if (e instanceof AppError && e.code === 'CONFLICT') keptRunning++;
        else throw e;
      }
    }
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'RIDE_PLAN_STOPPED', entityType: 'ride_plan', entityId: id, after: { cancelledRides: cancelled, keptRunning } });
    return { data: { id, cancelledRides: cancelled, keptRunning } };
  }

  @Get('rides/driving')
  async driving(@Org() org: OrgContext) {
    const rows = await this.prisma.$queryRaw<object[]>`
      SELECT r.id, r.direction, r.origin_label AS "originLabel", r.destination_label AS "destinationLabel", r.depart_at AS "departAt",
        r.seats_total AS "seatsTotal", r.seats_booked AS "seatsBooked", r.status, r.distance_meters AS "distanceMeters", r.duration_seconds AS "durationSeconds",
        (SELECT count(*)::int FROM ride_requests q WHERE q.ride_id = r.id AND q.status = 'PENDING' AND q.expires_at > now()) AS "pendingRequests",
        ST_AsEncodedPolyline(ST_Simplify(r.route_line::geometry, 0.0001)) AS route
      FROM rides r WHERE r.driver_membership_id = ${org.membershipId}::uuid AND r.depart_at > now() - interval '12 hours' AND r.status <> 'CANCELLED'
      ORDER BY r.depart_at LIMIT 50`;
    return { data: rows };
  }

  /**
   * Rides I drove or that had riders, newest first: completed rides, and past or cancelled rides that someone booked.
   * Empty rides from a repeating plan that simply passed are left out. `ridersCarried` counts people who rode.
   */
  @Get('rides/driving/history')
  async drivingHistory(@Org() org: OrgContext, @Query(new ZodPipe(historyQuerySchema)) q: HistoryQuery) {
    const before = q.before ? new Date(q.before) : new Date('9999-01-01');
    const rows = await this.prisma.$queryRaw<{ departAt: Date }[]>`
      SELECT r.id, r.origin_label AS "originLabel", r.destination_label AS "destinationLabel", r.depart_at AS "departAt", r.status,
        r.seats_total AS "seatsTotal", r.seats_booked AS "seatsBooked", r.distance_meters AS "distanceMeters", r.cancel_reason AS "cancelReason",
        (SELECT count(*)::int FROM bookings b WHERE b.ride_id = r.id AND b.status IN ('BOARDED', 'COMPLETED')) AS "ridersCarried",
        (SELECT count(*)::int FROM bookings b WHERE b.ride_id = r.id) AS "bookings"
      FROM rides r
      WHERE r.organization_id = ${org.organizationId}::uuid AND r.driver_membership_id = ${org.membershipId}::uuid
        AND r.depart_at < ${before}
        AND (r.status = 'COMPLETED'
             OR (EXISTS (SELECT 1 FROM bookings b WHERE b.ride_id = r.id) AND (r.status = 'CANCELLED' OR r.depart_at < now() - interval '12 hours')))
      ORDER BY r.depart_at DESC LIMIT ${HISTORY_PAGE}`;
    // How many times: rides I completed as a driver and the people I carried, all time (first page only).
    const totals = q.before
      ? null
      : (
          await this.prisma.$queryRaw<{ completed: number; ridersCarried: number }[]>`
            SELECT count(*) FILTER (WHERE r.status = 'COMPLETED')::int AS completed,
              COALESCE(sum((SELECT count(*) FROM bookings b WHERE b.ride_id = r.id AND b.status IN ('BOARDED', 'COMPLETED'))), 0)::int AS "ridersCarried"
            FROM rides r
            WHERE r.organization_id = ${org.organizationId}::uuid AND r.driver_membership_id = ${org.membershipId}::uuid AND r.status = 'COMPLETED'`
        )[0];
    return { data: rows, meta: { nextBefore: rows.length === HISTORY_PAGE ? new Date(rows[rows.length - 1].departAt).toISOString() : null, totals } };
  }
}
