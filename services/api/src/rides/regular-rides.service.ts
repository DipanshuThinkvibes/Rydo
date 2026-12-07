import { Inject, Injectable, Logger } from '@nestjs/common';
import { REGULAR_DAYS_AHEAD, type RegularRideInput, type RegularRideView } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/app-error';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { JOB_QUEUE, JobQueue } from '../adapters/job-queue';
import { rideOrgIds } from '../tenancy/network';
import { assertNotPaused } from '../tenancy/member-pause';
import { BookingService } from './booking.service';
import { MatchingService } from './matching.service';
import { profilePhotoUrls } from '../common/photos';
import { STORAGE_ADAPTER, StorageAdapter } from '../adapters/storage.adapter';

type Org = { organizationId: string; membershipId: string };
type Regular = { id: string; organizationId: string; ridePlanId: string; riderMembershipId: string; driverMembershipId: string; leg: string; pickupLabel: string; pickupLat: number; pickupLng: number; dropLabel: string; dropLat: number; dropLng: number; status: string };

/**
 * Regular riders: a rider rides one leg of a driver's posted ride every day it runs. The driver says yes once, then RYDO books
 * the rider a seat on each upcoming ride of that leg (next 14 days), skipping full rides and the rider's leave or WFH days.
 * New rides are filled when they are published (nightly, and after the driver changes the plan). Either side can stop it;
 * seats already booked stay booked (each can be cancelled as usual).
 */
@Injectable()
export class RegularRidesService {
  private readonly log = new Logger('RegularRides');

  constructor(
    private readonly prisma: PrismaService,
    private readonly booking: BookingService,
    private readonly matching: MatchingService,
    private readonly notify: NotificationsService,
    private readonly audit: AuditService,
    @Inject(JOB_QUEUE) private readonly jobs: JobQueue,
    @Inject(STORAGE_ADAPTER) private readonly storage: StorageAdapter,
  ) {}

  /** The plan a ride belongs to, and which leg the ride is: OUT (the plan's leave time) or RETURN. */
  private async rideLeg(rideId: string, orgIds: string[]) {
    const [r] = await this.prisma.$queryRaw<{ id: string; planId: string | null; driverMembershipId: string; active: boolean | null; days: number[] | null; leg: 'OUT' | 'RETURN'; date: string }[]>`
      SELECT r.id, r.ride_plan_id AS "planId", r.driver_membership_id AS "driverMembershipId", p.active, p.days_of_week AS days,
        to_char(r.depart_at AT TIME ZONE o.timezone, 'YYYY-MM-DD') AS date,
        CASE WHEN to_char(r.depart_at AT TIME ZONE o.timezone, 'HH24:MI') = to_char(p.depart_time, 'HH24:MI') THEN 'OUT' ELSE 'RETURN' END AS leg
      FROM rides r JOIN organizations o ON o.id = r.organization_id LEFT JOIN ride_plans p ON p.id = r.ride_plan_id
      WHERE r.id = ${rideId}::uuid AND r.organization_id = ANY(${orgIds}::uuid[])`;
    return r ?? null;
  }

  async request(org: Org, actorUserId: string, rideId: string, b: RegularRideInput) {
    const r = await this.rideLeg(rideId, await rideOrgIds(this.prisma, org.organizationId));
    if (!r) throw new AppError('NOT_FOUND', 'Ride not found.', 404);
    if (r.driverMembershipId === org.membershipId) throw new AppError('CONFLICT', "You can't ride regularly in your own car.", 409);
    if (!r.planId || !r.active || !r.days?.length) throw new AppError('CONFLICT', 'This ride does not repeat, so it cannot be a regular ride. Request a seat instead.', 409);
    await assertNotPaused(this.prisma, org.membershipId, 'BOOK');
    const open = await this.prisma.regularRide.findFirst({ where: { ridePlanId: r.planId, riderMembershipId: org.membershipId, leg: r.leg, status: { in: ['PENDING', 'ACTIVE'] } } });
    if (open) throw new AppError('CONFLICT', open.status === 'ACTIVE' ? 'You already ride this regularly.' : 'You already asked this driver. Wait for their answer.', 409);
    // The same checks as a seat request: route, women-only, blocks.
    const [match] = await this.matching.search(org, { pickup: b.pickup, drop: b.drop, date: r.date, fromTime: '00:00', toTime: '23:59', seats: 1, womenOnly: false }, { onlyRideIds: [rideId], nearby: true });
    if (!match) throw new AppError('CONFLICT', "This ride doesn't pass your pickup and drop.", 409);

    const row = await this.prisma.regularRide.create({
      data: {
        organizationId: org.organizationId, ridePlanId: r.planId, riderMembershipId: org.membershipId, driverMembershipId: r.driverMembershipId, leg: r.leg,
        pickupLabel: b.pickup.label, pickupLat: b.pickup.lat, pickupLng: b.pickup.lng, dropLabel: b.drop.label, dropLat: b.drop.lat, dropLng: b.drop.lng,
      },
    });
    await this.audit.log({ organizationId: org.organizationId, actorUserId, action: 'REGULAR_RIDE_REQUESTED', entityType: 'regular_ride', entityId: row.id, after: { ridePlanId: r.planId, leg: r.leg } });
    const who = await this.name(org.membershipId);
    await this.notify.notifyMembership(r.driverMembershipId, {
      type: 'REGULAR_REQUEST',
      title: `${who} wants to ride with you regularly`,
      body: `Pickup: ${b.pickup.label}. Say yes once, and RYDO books their seat on each ${r.leg === 'OUT' ? 'outbound' : 'return'} ride.`,
      data: { regularId: row.id, ridePlanId: r.planId },
    });
    return { id: row.id, status: row.status };
  }

  async decide(driverMembershipId: string, actorUserId: string, id: string, yes: boolean) {
    const row = await this.prisma.regularRide.findFirst({ where: { id, driverMembershipId } });
    if (!row) throw new AppError('NOT_FOUND', 'Request not found.', 404);
    if (row.status !== 'PENDING') throw new AppError('CONFLICT', `This request was already ${row.status.toLowerCase()}.`, 409);
    const done = await this.prisma.regularRide.update({ where: { id }, data: { status: yes ? 'ACTIVE' : 'DECLINED', decidedAt: new Date() } });
    const plan = await this.prisma.ridePlan.findUniqueOrThrow({ where: { id: row.ridePlanId } });
    await this.audit.log({ organizationId: plan.organizationId, actorUserId, action: yes ? 'REGULAR_RIDE_ACCEPTED' : 'REGULAR_RIDE_DECLINED', entityType: 'regular_ride', entityId: id });
    const driver = await this.name(driverMembershipId);
    if (!yes) {
      await this.notify.notifyMembership(row.riderMembershipId, { type: 'REGULAR_DECLINED', title: `${driver} can't take you regularly`, body: 'You can still request seats ride by ride, or find another regular ride.', data: { regularId: id } });
      return { id, status: done.status, booked: 0 };
    }
    const booked = await this.fill(done, { tell: false });
    await this.notify.notifyMembership(row.riderMembershipId, {
      type: 'REGULAR_ACCEPTED',
      title: `${driver} takes you regularly`,
      body: booked ? `Your seat is booked on the next ${booked} ${booked === 1 ? 'ride' : 'rides'}. New rides are booked for you as they open.` : 'New rides are booked for you as they open.',
      data: { regularId: id },
      email: true,
    });
    return { id, status: done.status, booked };
  }

  async stop(membershipId: string, actorUserId: string, id: string) {
    const row = await this.prisma.regularRide.findFirst({ where: { id, OR: [{ riderMembershipId: membershipId }, { driverMembershipId: membershipId }] } });
    if (!row) throw new AppError('NOT_FOUND', 'Regular ride not found.', 404);
    if (row.status === 'STOPPED' || row.status === 'DECLINED') return { id, status: row.status };
    await this.prisma.regularRide.update({ where: { id }, data: { status: 'STOPPED', stoppedAt: new Date() } });
    await this.audit.log({ organizationId: row.organizationId, actorUserId, action: 'REGULAR_RIDE_STOPPED', entityType: 'regular_ride', entityId: id });
    const other = membershipId === row.riderMembershipId ? row.driverMembershipId : row.riderMembershipId;
    await this.notify.notifyMembership(other, {
      type: 'REGULAR_STOPPED',
      title: `${await this.name(membershipId)} stopped the regular ride`,
      body: 'Seats already booked stay booked; no new ones are added.',
      data: { regularId: id, ridePlanId: row.ridePlanId },
    });
    return { id, status: 'STOPPED' as const };
  }

  /** Stops every regular ride on a plan (the driver stopped the plan). */
  async stopPlan(ridePlanId: string) {
    await this.prisma.regularRide.updateMany({ where: { ridePlanId, status: { in: ['PENDING', 'ACTIVE'] } }, data: { status: 'STOPPED', stoppedAt: new Date() } });
  }

  /** Fill new rides soon, once (after a publish or a plan change). */
  async queue() {
    await this.jobs.send('regular.fill', {}, { singletonKey: 'regular.fill', startAfterSeconds: 10 }).catch((e) => this.log.warn(`queue: ${(e as Error).message}`));
  }

  /** Books one regular rider onto every upcoming ride of the leg that has a free seat. Returns how many seats were booked. */
  async fill(row: Regular, opts: { tell?: boolean } = {}) {
    const rides = await this.prisma.$queryRaw<{ id: string; date: string }[]>`
      SELECT r.id, to_char(r.depart_at AT TIME ZONE o.timezone, 'YYYY-MM-DD') AS date
      FROM rides r JOIN ride_plans p ON p.id = r.ride_plan_id JOIN organizations o ON o.id = r.organization_id
      WHERE r.ride_plan_id = ${row.ridePlanId}::uuid AND p.active AND r.status = 'SCHEDULED'
        AND r.depart_at > now() + interval '30 minutes' AND r.depart_at < now() + make_interval(days => ${REGULAR_DAYS_AHEAD}::int)
        AND r.seats_total > r.seats_booked
        AND (CASE WHEN to_char(r.depart_at AT TIME ZONE o.timezone, 'HH24:MI') = to_char(p.depart_time, 'HH24:MI') THEN 'OUT' ELSE 'RETURN' END) = ${row.leg}
        AND NOT EXISTS (SELECT 1 FROM ride_requests x WHERE x.ride_id = r.id AND x.rider_membership_id = ${row.riderMembershipId}::uuid AND x.status IN ('PENDING', 'ACCEPTED'))
        AND NOT EXISTS (SELECT 1 FROM bookings bk WHERE bk.ride_id = r.id AND bk.rider_membership_id = ${row.riderMembershipId}::uuid AND bk.status IN ('CONFIRMED', 'BOARDED'))
        -- the rider is away that day (My week: leave or working from home)
        AND NOT EXISTS (SELECT 1 FROM commute_days cd WHERE cd.membership_id = ${row.riderMembershipId}::uuid
                          AND cd.date = (r.depart_at AT TIME ZONE o.timezone)::date AND cd.status IN ('LEAVE', 'WFH'))
      ORDER BY r.depart_at`;
    const rider = { organizationId: row.organizationId, membershipId: row.riderMembershipId };
    const body = { pickup: { label: row.pickupLabel, lat: row.pickupLat, lng: row.pickupLng }, drop: { label: row.dropLabel, lat: row.dropLat, lng: row.dropLng }, seats: 1, autoRematch: false };
    let booked = 0;
    for (const r of rides) {
      try {
        const q = await this.booking.request(rider, r.id, body, undefined, { regular: true });
        await this.booking.accept(row.driverMembershipId, q.id, null, { quiet: true });
        booked++;
      } catch (e) {
        // One ride that no longer fits (e.g. the driver changed the route) does not stop the others.
        this.log.warn(`regular ${row.id} on ride ${r.id}: ${(e as Error).message}`);
      }
    }
    if (booked && opts.tell) {
      await this.notify.notifyMembership(row.riderMembershipId, {
        type: 'REGULAR_BOOKED',
        title: `${booked} more ${booked === 1 ? 'ride' : 'rides'} booked with ${await this.name(row.driverMembershipId)}`,
        body: 'Your regular ride: the new dates are in My trips. Cancel any day you do not need.',
        data: { regularId: row.id },
      });
    }
    return booked;
  }

  /** Every active regular ride: book the new rides (nightly after rides are generated, and after plan changes). */
  async fillAll() {
    const rows = await this.prisma.regularRide.findMany({ where: { status: 'ACTIVE' }, take: 2000 });
    let n = 0;
    for (const row of rows) n += await this.fill(row, { tell: true }).catch(() => 0);
    return n;
  }

  /** My regular rides: as a rider and as a driver (open and active ones). One query per side plus photos. */
  async list(org: Org): Promise<{ asRider: RegularRideView[]; asDriver: RegularRideView[] }> {
    const rows = await this.prisma.$queryRaw<{ id: string; status: RegularRideView['status']; leg: 'OUT' | 'RETURN'; ridePlanId: string; pickupLabel: string; dropLabel: string; createdAt: Date; riderId: string; driverId: string; riderName: string; driverName: string; from: string; to: string; departTime: string; returnTime: string | null; days: number[]; upcoming: number }[]>`
      SELECT g.id, g.status::text AS status, g.leg, g.ride_plan_id AS "ridePlanId", g.pickup_label AS "pickupLabel", g.drop_label AS "dropLabel", g.created_at AS "createdAt",
        g.rider_membership_id AS "riderId", g.driver_membership_id AS "driverId", ur.name AS "riderName", ud.name AS "driverName",
        p.origin_label AS "from", p.destination_label AS "to", to_char(p.depart_time, 'HH24:MI') AS "departTime", to_char(p.return_time, 'HH24:MI') AS "returnTime", p.days_of_week AS days,
        (SELECT count(*)::int FROM bookings bk JOIN rides r ON r.id = bk.ride_id
          WHERE r.ride_plan_id = g.ride_plan_id AND bk.rider_membership_id = g.rider_membership_id AND bk.status = 'CONFIRMED' AND r.depart_at > now()) AS upcoming
      FROM regular_rides g
      JOIN ride_plans p ON p.id = g.ride_plan_id
      JOIN memberships mr ON mr.id = g.rider_membership_id JOIN users ur ON ur.id = mr.user_id
      JOIN memberships md ON md.id = g.driver_membership_id JOIN users ud ON ud.id = md.user_id
      WHERE (g.rider_membership_id = ${org.membershipId}::uuid OR g.driver_membership_id = ${org.membershipId}::uuid)
        AND (g.status IN ('PENDING', 'ACTIVE') OR g.decided_at > now() - interval '7 days' OR g.stopped_at > now() - interval '7 days')
      ORDER BY g.created_at DESC
      LIMIT 50`;
    const photos = await profilePhotoUrls(this.prisma, this.storage, rows.flatMap((r) => [r.riderId, r.driverId]));
    const view = (r: (typeof rows)[number], asRider: boolean): RegularRideView => {
      const otherId = asRider ? r.driverId : r.riderId;
      const name = asRider ? r.driverName : r.riderName;
      return {
        id: r.id, status: r.status, leg: r.leg, ridePlanId: r.ridePlanId, pickupLabel: r.pickupLabel, dropLabel: r.dropLabel, createdAt: r.createdAt.toISOString(),
        with: { membershipId: otherId, name, photoUrl: photos.get(otherId) ?? null },
        plan: { from: r.leg === 'OUT' ? r.from : r.to, to: r.leg === 'OUT' ? r.to : r.from, time: (r.leg === 'OUT' ? r.departTime : r.returnTime) ?? r.departTime, daysOfWeek: r.days },
        upcomingBookings: r.upcoming,
      };
    };
    return {
      asRider: rows.filter((r) => r.riderId === org.membershipId).map((r) => view(r, true)),
      asDriver: rows.filter((r) => r.driverId === org.membershipId).map((r) => view(r, false)),
    };
  }

  private async name(membershipId: string) {
    return (await this.prisma.membership.findUniqueOrThrow({ where: { id: membershipId }, include: { user: { select: { name: true } } } })).user.name;
  }
}
