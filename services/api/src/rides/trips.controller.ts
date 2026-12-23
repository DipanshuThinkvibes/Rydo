import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { cancelReasonText, cancelSchema, DRIVER_CANCEL_REASONS, HISTORY_PAGE, historyQuerySchema, mismatchSchema, nearbyVehiclesQuerySchema, RIDER_CANCEL_REASONS, rideEditSchema, rideRequestSchema, rideSearchSchema, ridesAroundSchema, type CancelInput, type HistoryQuery, type MismatchInput, type RideAlternatives, type RideEdit, type RideRequestInput, type RidesAround, type RideSearch } from '@rydo/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped, RequireFeature } from '../tenancy/decorators';
import { MatchingService } from './matching.service';
import { BookingService } from './booking.service';
import { MismatchService } from './mismatch.service';
import { STORAGE_ADAPTER, StorageAdapter } from '../adapters/storage.adapter';
import { profilePhotoUrls, vehicleFrontPhotoUrls } from '../common/photos';

/** Rider and driver actions on rides (web now, mobile later). Every query is limited to the caller's company. */
@Controller()
@OrgScoped()
@RequireFeature('share')
export class TripsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matching: MatchingService,
    private readonly booking: BookingService,
    private readonly mismatch: MismatchService,
    @Inject(STORAGE_ADAPTER) private readonly storage: StorageAdapter,
  ) {}

  // ── Rider ──

  @Post('rides/search')
  @HttpCode(200)
  async search(@Org() org: OrgContext, @Body(new ZodPipe(rideSearchSchema)) body: RideSearch) {
    // The rider's own search also suggests rides that pass nearby or meet the trip partway (marked `nearby`).
    return { data: await this.matching.search(org, body, { nearby: true }) };
  }

  /** Find a ride map: rides passing near the chosen pickup (any direction) in the time window, as car and bike icons. */
  @Get('rides/around')
  async around(@Org() org: OrgContext, @Query(new ZodPipe(ridesAroundSchema)) q: RidesAround) {
    return { data: await this.matching.around(org, q) };
  }

  /** Colleagues' vehicles within 5 km of a pickup point (cars under way or leaving soon, with a free seat). */
  @Get('rides/nearby')
  async nearby(@Org() org: OrgContext, @Query(new ZodPipe(nearbyVehiclesQuerySchema)) q: z.infer<typeof nearbyVehiclesQuerySchema>) {
    return { data: await this.matching.nearbyVehicles(org, q) };
  }

  /**
   * More ideas when a search finds little: rides the same day at any time (not already in the results), and rides on
   * the next two days around the same time. Same pickup, drop and filters; nearby suggestions included.
   */
  @Post('rides/search/alternatives')
  @HttpCode(200)
  async alternatives(@Org() org: OrgContext, @Body(new ZodPipe(rideSearchSchema)) body: RideSearch): Promise<{ data: RideAlternatives }> {
    const next = (n: number) => {
      const d = new Date(`${body.date}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    };
    const [direct, wholeDay, ...later] = await Promise.all([
      this.matching.search(org, body, { nearby: true }),
      this.matching.search(org, { ...body, fromTime: '00:00', toTime: '23:59' }, { nearby: true }),
      ...[1, 2].map((n) => this.matching.search(org, { ...body, date: next(n) }, { nearby: true })),
    ]);
    const shown = new Set(direct.map((m) => m.rideId));
    // Best match first (the score already weighs how close each ride is to the wanted time).
    return {
      data: {
        sameDay: wholeDay.filter((m) => !shown.has(m.rideId)).slice(0, 8),
        nextDays: later.map((rides, i) => ({ date: next(i + 1), rides: rides.slice(0, 5) })).filter((d) => d.rides.length),
      },
    };
  }

  @Post('rides/:id/requests')
  async request(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(rideRequestSchema)) body: RideRequestInput) {
    return { data: await this.booking.request(org, id, body, auth.userId) };
  }

  @Get('me/requests')
  async myRequests(@Org() org: OrgContext) {
    const rows = await this.prisma.rideRequest.findMany({
      where: { riderMembershipId: org.membershipId, createdAt: { gt: new Date(Date.now() - 7 * 86_400_000) } },
      include: { ride: { include: { vehicle: true } } },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    const drivers = await this.names(rows.map((r) => r.ride.driverMembershipId));
    const [driverPhotos, carPhotos] = await Promise.all([profilePhotoUrls(this.prisma, this.storage, rows.map((r) => r.ride.driverMembershipId)), vehicleFrontPhotoUrls(this.prisma, this.storage, rows.map((r) => r.ride.vehicleId))]);
    return {
      data: rows.map((r) => ({
        id: r.id, status: r.status, seats: r.seats, pickupLabel: r.pickupLabel, dropLabel: r.dropLabel, matchScore: r.matchScore, expiresAt: r.expiresAt, createdAt: r.createdAt,
        ride: { id: r.ride.id, departAt: r.ride.departAt, from: r.ride.originLabel, to: r.ride.destinationLabel, driverName: drivers.get(r.ride.driverMembershipId), driverPhotoUrl: driverPhotos.get(r.ride.driverMembershipId) ?? null, plateNumber: r.ride.vehicle.plateNumber, vehicleVerified: r.ride.vehicle.checkStatus === 'VERIFIED', vehiclePhotoUrl: carPhotos.get(r.ride.vehicleId) ?? null },
      })),
    };
  }

  @Post('requests/:id/cancel')
  @HttpCode(200)
  async cancelRequest(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.booking.cancelRequest(org, id);
    return { data: { id, status: 'CANCELLED' } };
  }

  /** My past rides as a rider, newest first: finished, cancelled or no-show bookings, and any whose ride left over 12 hours ago. */
  @Get('me/bookings/history')
  async myBookingHistory(@Org() org: OrgContext, @Query(new ZodPipe(historyQuerySchema)) q: HistoryQuery) {
    const rows = await this.prisma.booking.findMany({
      where: {
        riderMembershipId: org.membershipId,
        ride: { departAt: { lt: q.before ? new Date(q.before) : new Date('9999-01-01') } },
        OR: [{ status: { in: ['COMPLETED', 'NO_SHOW', 'CANCELLED_BY_RIDER', 'CANCELLED_BY_DRIVER'] } }, { ride: { departAt: { lt: new Date(Date.now() - 12 * 3_600_000) } } }],
      },
      include: { ride: { include: { vehicle: true } } },
      orderBy: { ride: { departAt: 'desc' } },
      take: HISTORY_PAGE,
    });
    const driverIds = [...new Set(rows.map((b) => b.ride.driverMembershipId))];
    const [drivers, geo, rated, totals, withDriver] = await Promise.all([
      this.names(rows.map((b) => b.ride.driverMembershipId)),
      this.points('bookings', rows.map((b) => b.id)),
      this.prisma.rating.findMany({ where: { raterMembershipId: org.membershipId, rideId: { in: rows.map((b) => b.rideId) } }, select: { rideId: true } }).then((r) => new Set(r.map((x) => x.rideId))),
      // How many times: all my trips so far (first page only), and my completed rides with each driver on this page.
      q.before
        ? null
        : this.prisma.$queryRaw<{ completed: number; cancelled: number; noShow: number }[]>`
            SELECT count(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
              count(*) FILTER (WHERE status IN ('CANCELLED_BY_RIDER', 'CANCELLED_BY_DRIVER'))::int AS cancelled,
              count(*) FILTER (WHERE status = 'NO_SHOW')::int AS "noShow"
            FROM bookings WHERE rider_membership_id = ${org.membershipId}::uuid`.then((r) => r[0]),
      driverIds.length
        ? this.prisma.$queryRaw<{ id: string; n: number }[]>`
            SELECT r.driver_membership_id AS id, count(*)::int AS n FROM bookings b JOIN rides r ON r.id = b.ride_id
            WHERE b.rider_membership_id = ${org.membershipId}::uuid AND b.status = 'COMPLETED' AND r.driver_membership_id = ANY(${driverIds}::uuid[])
            GROUP BY r.driver_membership_id`
        : [],
    ]);
    return {
      data: rows.map((b) => ({
        id: b.id, status: b.status, seats: b.seats, pickupLabel: b.pickupLabel, dropLabel: b.dropLabel,
        // Kept so "Book again" can search the same trip.
        pickup: geo.get(b.id)?.pickup ?? null, drop: geo.get(b.id)?.drop ?? null,
        costShareEstimate: b.costShareEst ? Number(b.costShareEst) : null,
        ride: {
          id: b.ride.id, departAt: b.ride.departAt, status: b.ride.status, from: b.ride.originLabel, to: b.ride.destinationLabel,
          driverName: drivers.get(b.ride.driverMembershipId), driverMembershipId: b.ride.driverMembershipId, ratedDriver: rated.has(b.ride.id), distanceMeters: b.ride.distanceMeters,
          vehicle: { make: b.ride.vehicle.make, model: b.ride.vehicle.model, color: b.ride.vehicle.color, plateNumber: b.ride.vehicle.plateNumber },
        },
      })),
      meta: {
        nextBefore: rows.length === HISTORY_PAGE ? rows[rows.length - 1].ride.departAt.toISOString() : null,
        totals,
        completedWithDriver: Object.fromEntries(withDriver.map((x) => [x.id, x.n])),
      },
    };
  }

  @Get('me/bookings')
  async myBookings(@Org() org: OrgContext) {
    const rows = await this.prisma.booking.findMany({
      where: { riderMembershipId: org.membershipId, ride: { departAt: { gt: new Date(Date.now() - 2 * 86_400_000) } } },
      include: { ride: { include: { vehicle: true } } },
      orderBy: { ride: { departAt: 'asc' } },
      take: 30,
    });
    const drivers = await this.names(rows.map((b) => b.ride.driverMembershipId));
    const [driverPhotos, carPhotos] = await Promise.all([profilePhotoUrls(this.prisma, this.storage, rows.map((b) => b.ride.driverMembershipId)), vehicleFrontPhotoUrls(this.prisma, this.storage, rows.map((b) => b.ride.vehicleId))]);
    const geo = await this.points('bookings', rows.map((b) => b.id), true);
    const rated = new Set((await this.prisma.rating.findMany({ where: { raterMembershipId: org.membershipId, rideId: { in: rows.map((b) => b.rideId) } }, select: { rideId: true } })).map((r) => r.rideId));
    return {
      data: rows.map((b) => ({
        id: b.id, status: b.status, seats: b.seats, pickupLabel: b.pickupLabel, dropLabel: b.dropLabel, lateCancel: b.lateCancel,
        pickup: geo.get(b.id)?.pickup ?? null, drop: geo.get(b.id)?.drop ?? null, route: geo.get(b.id)?.route ?? null,
        // The PIN is only for the rider, and only while the booking is live.
        pin: b.status === 'CONFIRMED' ? b.pin : null,
        costShareEstimate: b.costShareEst ? Number(b.costShareEst) : null,
        ride: {
          id: b.ride.id, departAt: b.ride.departAt, status: b.ride.status, from: b.ride.originLabel, to: b.ride.destinationLabel, driverName: drivers.get(b.ride.driverMembershipId),
          driverMembershipId: b.ride.driverMembershipId, ratedDriver: rated.has(b.ride.id), driverPhotoUrl: driverPhotos.get(b.ride.driverMembershipId) ?? null,
          vehicle: { make: b.ride.vehicle.make, model: b.ride.vehicle.model, color: b.ride.vehicle.color, plateNumber: b.ride.vehicle.plateNumber, verified: b.ride.vehicle.checkStatus === 'VERIFIED', photoUrl: carPhotos.get(b.ride.vehicleId) ?? null },
        },
      })),
    };
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  async cancelBooking(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelSchema)) body: CancelInput) {
    return { data: await this.booking.cancelBooking(org, id, auth.userId, cancelReasonText(body, RIDER_CANCEL_REASONS)) };
  }

  /**
   * Cancel at pickup because the person or the vehicle does not match what the app showed. Works for the rider (driver or vehicle
   * is wrong) and for the driver (rider is not the person in the photo). No penalty for the one who reports; HR is told; the other
   * person gets a warning; a repeat goes to RYDO's team.
   */
  @Post('bookings/:id/mismatch')
  @HttpCode(200)
  async reportMismatch(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(mismatchSchema)) body: MismatchInput) {
    return { data: await this.mismatch.report(org, auth.userId, id, body) };
  }

  // ── Driver ──

  /** One of my rides with its riders and open requests. */
  @Get('rides/:id/manage')
  async manage(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const ride = await this.prisma.ride.findFirst({
      where: { id, organizationId: org.organizationId, driverMembershipId: org.membershipId },
      include: { vehicle: true, bookings: { where: { status: { in: ['CONFIRMED', 'BOARDED', 'COMPLETED'] } } }, requests: { where: { status: 'PENDING', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'asc' } } },
    });
    if (!ride) throw new AppError('NOT_FOUND', 'Ride not found.', 404);
    const people = await this.people([...ride.bookings.map((b) => b.riderMembershipId), ...ride.requests.map((r) => r.riderMembershipId)]);
    const [bGeo, rGeo, [line]] = await Promise.all([
      this.points('bookings', ride.bookings.map((b) => b.id)),
      this.points('ride_requests', ride.requests.map((r) => r.id)),
      this.prisma.$queryRaw<{ route: string | null }[]>`SELECT ST_AsEncodedPolyline(ST_Simplify(route_line::geometry, 0.00003)) AS route FROM rides WHERE id = ${ride.id}::uuid`,
    ]);
    return {
      data: {
        id: ride.id, status: ride.status, departAt: ride.departAt, from: ride.originLabel, to: ride.destinationLabel, direction: ride.direction,
        seatsTotal: ride.seatsTotal, seatsBooked: ride.seatsBooked, distanceMeters: ride.distanceMeters, durationSeconds: ride.durationSeconds,
        route: line?.route ?? null,
        vehicle: { make: ride.vehicle.make, model: ride.vehicle.model, plateNumber: ride.vehicle.plateNumber },
        riders: ride.bookings.map((b) => ({ bookingId: b.id, membershipId: b.riderMembershipId, status: b.status, seats: b.seats, pickupLabel: b.pickupLabel, dropLabel: b.dropLabel, pickup: bGeo.get(b.id)?.pickup ?? null, drop: bGeo.get(b.id)?.drop ?? null, ...people.get(b.riderMembershipId) })),
        requests: ride.requests.map((r) => ({ requestId: r.id, membershipId: r.riderMembershipId, seats: r.seats, pickupLabel: r.pickupLabel, dropLabel: r.dropLabel, matchScore: r.matchScore, reasons: r.matchReasons, createdAt: r.createdAt, expiresAt: r.expiresAt, pickup: rGeo.get(r.id)?.pickup ?? null, drop: rGeo.get(r.id)?.drop ?? null, ...people.get(r.riderMembershipId) })),
      },
    };
  }

  /**
   * One seat request on my ride, for the driver's request page: who is asking (name, photo, team, rating, reliability,
   * rides taken), where they want to be picked up and dropped, and the ride itself. Never email or phone.
   */
  @Get('requests/:id')
  async requestDetails(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.prisma.rideRequest.findFirst({ where: { id, ride: { driverMembershipId: org.membershipId } }, include: { ride: true } });
    if (!r) throw new AppError('NOT_FOUND', 'Request not found.', 404);
    const [people, geo, [line], ridden, member, ratingCount] = await Promise.all([
      this.people([r.riderMembershipId]),
      this.points('ride_requests', [r.id]),
      this.prisma.$queryRaw<{ route: string | null }[]>`SELECT ST_AsEncodedPolyline(ST_Simplify(route_line::geometry, 0.00003)) AS route FROM rides WHERE id = ${r.rideId}::uuid`,
      this.prisma.booking.count({ where: { riderMembershipId: r.riderMembershipId, status: 'COMPLETED' } }),
      this.prisma.membership.findUniqueOrThrow({ where: { id: r.riderMembershipId }, select: { createdAt: true } }),
      this.prisma.rating.count({ where: { rateeMembershipId: r.riderMembershipId } }),
    ]);
    const expired = r.status === 'PENDING' && r.expiresAt <= new Date();
    return {
      data: {
        id: r.id, status: expired ? 'EXPIRED' : r.status, seats: r.seats, createdAt: r.createdAt, expiresAt: r.expiresAt,
        matchScore: r.matchScore, reasons: r.matchReasons,
        pickupLabel: r.pickupLabel, dropLabel: r.dropLabel, pickup: geo.get(r.id)?.pickup ?? null, drop: geo.get(r.id)?.drop ?? null,
        rider: { membershipId: r.riderMembershipId, ...people.get(r.riderMembershipId)!, ratingCount, ridesTaken: ridden, memberSince: member.createdAt },
        ride: { id: r.ride.id, departAt: r.ride.departAt, status: r.ride.status, from: r.ride.originLabel, to: r.ride.destinationLabel, seatsTotal: r.ride.seatsTotal, seatsBooked: r.ride.seatsBooked, route: line?.route ?? null },
      },
    };
  }

  @Post('requests/:id/accept')
  @HttpCode(200)
  async accept(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.booking.accept(org.membershipId, id, auth.userId) };
  }

  @Post('requests/:id/decline')
  @HttpCode(200)
  async decline(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.booking.decline(org.membershipId, id, auth.userId);
    return { data: { id, status: 'DECLINED' } };
  }

  /** The driver changes one upcoming ride (time on the same day, seats), and may tell its riders. */
  @Patch('rides/:id')
  async editRide(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(rideEditSchema)) body: RideEdit) {
    return { data: await this.booking.editRide(org, id, body, auth.userId) };
  }

  @Post('rides/:id/cancel')
  @HttpCode(200)
  async cancelRide(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelSchema)) body: CancelInput) {
    return { data: await this.booking.cancelRide(org, id, auth.userId, cancelReasonText(body, DRIVER_CANCEL_REASONS)) };
  }

  // ── helpers ──

  /** Pickup/drop map points for bookings or requests (Prisma cannot read PostGIS columns), plus the ride route if asked. */
  private async points(table: 'bookings' | 'ride_requests', ids: string[], withRoute = false) {
    type P = { id: string; pLat: number; pLng: number; dLat: number; dLng: number; route: string | null };
    if (!ids.length) return new Map<string, { pickup: { lat: number; lng: number }; drop: { lat: number; lng: number }; route: string | null }>();
    const rows =
      table === 'bookings'
        ? await this.prisma.$queryRaw<P[]>`
            SELECT x.id, ST_Y(x.pickup::geometry) AS "pLat", ST_X(x.pickup::geometry) AS "pLng", ST_Y(x."drop"::geometry) AS "dLat", ST_X(x."drop"::geometry) AS "dLng",
              CASE WHEN ${withRoute} THEN ST_AsEncodedPolyline(ST_Simplify(r.route_line::geometry, 0.00003)) END AS route
            FROM bookings x JOIN rides r ON r.id = x.ride_id WHERE x.id = ANY(${ids}::uuid[])`
        : await this.prisma.$queryRaw<P[]>`
            SELECT x.id, ST_Y(x.pickup::geometry) AS "pLat", ST_X(x.pickup::geometry) AS "pLng", ST_Y(x."drop"::geometry) AS "dLat", ST_X(x."drop"::geometry) AS "dLng", NULL::text AS route
            FROM ride_requests x WHERE x.id = ANY(${ids}::uuid[])`;
    return new Map(rows.map((p) => [p.id, { pickup: { lat: p.pLat, lng: p.pLng }, drop: { lat: p.dLat, lng: p.dLng }, route: p.route }]));
  }

  private async names(ids: string[]) {
    const ms = await this.prisma.membership.findMany({ where: { id: { in: [...new Set(ids)] } }, include: { user: { select: { name: true } } } });
    return new Map(ms.map((m) => [m.id, m.user.name]));
  }

  /** Name, department, reliability and rating; never phone or email. */
  private async people(ids: string[]) {
    const unique = [...new Set(ids)];
    const ms = await this.prisma.membership.findMany({ where: { id: { in: unique } }, include: { user: { select: { name: true } }, department: { select: { name: true } } } });
    const photos = await profilePhotoUrls(this.prisma, this.storage, unique);
    const ratings = await this.prisma.rating.groupBy({ by: ['rateeMembershipId'], where: { rateeMembershipId: { in: unique } }, _avg: { stars: true }, _count: true });
    const r = new Map(ratings.map((x) => [x.rateeMembershipId, x]));
    return new Map(
      ms.map((m) => [m.id, { name: m.user.name, photoUrl: photos.get(m.id) ?? null, department: m.department?.name ?? null, reliability: Number(m.reliabilityScore), rating: (r.get(m.id)?._count ?? 0) >= 3 ? r.get(m.id)!._avg.stars : null }]),
    );
  }
}