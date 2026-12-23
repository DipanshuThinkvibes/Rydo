import { Inject, Injectable } from '@nestjs/common';
import { DEFAULT_ORG_SETTINGS, DROP_SAME_METERS, NEARBY_VEHICLE_HOURS, NEARBY_VEHICLE_RADIUS_M, PICKUP_MAX_METERS, orgFeatures, type OrgFeatures, type OrgSettings, type CarType, type NearbyVehicle, type RideAround, type RideMatch, type RidesAround, type RideSearch } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE_ADAPTER, StorageAdapter } from '../adapters/storage.adapter';
import { profilePhotoUrls, vehicleFrontPhotoUrls } from '../common/photos';
import { rideOrgIds } from '../tenancy/network';

interface Row {
  id: string;
  departAt: Date;
  durationSeconds: number;
  seatsLeft: number;
  womenOnly: boolean;
  originLabel: string;
  destinationLabel: string;
  pickupM: number;
  dropM: number;
  pf: number;
  df: number;
  pLat: number;
  pLng: number;
  dLat: number;
  dLng: number;
  /** false = a nearby suggestion (passes further away, or starts/ends between the pickup and drop). */
  direct: boolean;
  wantFrom: Date;
  wantTo: Date;
  driverMembershipId: string;
  driverName: string;
  driverVerified: boolean;
  type: 'CAR' | 'BIKE';
  carType: CarType | null;
  make: string;
  model: string;
  color: string;
  plateNumber: string;
  hasAc: boolean;
  vehicleId: string;
  checkStatus: string;
  rating: number | null;
  ratingCount: number;
  requestStatus: 'PENDING' | 'ACCEPTED' | null;
  timezone: string;
  route: string | null;
  preferred: boolean;
  company: string;
  otherCompany: boolean;
  driverPrefs: Record<string, boolean> | null;
}

/**
 * Weights from docs/phase-0 (proposed starting point). Return-trip fit (15%) is not used for a one-way
 * search, so its share went to pickup proximity and time fit.
 */
const W = { pickup: 0.3, time: 0.3, drop: 0.15, rating: 0.15, type: 0.1 };
const clamp = (x: number) => Math.max(0, Math.min(1, x));
/** How far "nearby suggestions" reach from the drop: three times the company's pickup distance, at least 3 km. */
export const nearbyRadius = (radius: number) => Math.max(3000, radius * 3);
/** A suggestion must carry the rider at least this share of the way (a ride that only grazes the trip is not offered). */
const MIN_SHARE = 0.4;
const distText = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/**
 * Finds rides whose road route passes near the pickup and then ends at the drop, inside the rider's time window.
 * With `nearby`, it also suggests rides that pass near the drop without ending there, or that start or end somewhere
 * between the pickup and the drop; these come after the direct matches, marked `nearby`, with the spots to meet and leave the car.
 */
@Injectable()
export class MatchingService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_ADAPTER) private readonly storage: StorageAdapter,
  ) {}

  /** The company's ride rules with RYDO's feature switches applied on top (a switched-off feature wins). */
  async settings(organizationId: string): Promise<OrgSettings & { features: OrgFeatures }> {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
    const features = orgFeatures(org.features);
    const s = { ...DEFAULT_ORG_SETTINGS, ...(org.settings as Partial<OrgSettings>) };
    if (!features.womenOnly) s.womenOnlyEnabled = false;
    if (!features.costShare) s.costPerKmEstimate = null;
    return { ...s, features };
  }

  /**
   * Colleagues' vehicles around a pickup point (Find a ride map): rides under way, or leaving within NEARBY_VEHICLE_HOURS,
   * with a free seat, whose car is now (or whose ride starts) within NEARBY_VEHICLE_RADIUS_M. Same company only, not my own
   * rides, women-only rides only for women, nobody either side blocked. Positions are rounded to about 300 m for privacy.
   */
  async nearbyVehicles(org: { organizationId: string; membershipId: string }, at: { lat: number; lng: number }): Promise<NearbyVehicle[]> {
    const me = await this.prisma.membership.findUniqueOrThrow({ where: { id: org.membershipId }, include: { user: { select: { gender: true } } } });
    const female = me.user.gender === 'FEMALE';
    const rows = await this.prisma.$queryRaw<{ rideId: string; vehicleType: 'CAR' | 'BIKE'; lat: number; lng: number; live: boolean; departAt: Date; seatsFree: number; distanceMeters: number }[]>`
      WITH here AS (SELECT ST_SetSRID(ST_MakePoint(${at.lng}, ${at.lat}), 4326)::geography AS pt)
      SELECT r.id AS "rideId", v.type::text AS "vehicleType",
        ROUND((ST_Y(p.pt::geometry) / 0.003)::numeric) * 0.003 AS lat,
        ROUND((ST_X(p.pt::geometry) / 0.003)::numeric) * 0.003 AS lng,
        (l.location IS NOT NULL) AS live, r.depart_at AS "departAt",
        (r.seats_total - r.seats_booked)::int AS "seatsFree",
        ST_Distance(p.pt, here.pt)::int AS "distanceMeters"
      FROM rides r
      JOIN vehicles v ON v.id = r.vehicle_id
      CROSS JOIN here
      LEFT JOIN LATERAL (SELECT location FROM vehicle_locations WHERE ride_id = r.id AND r.status = 'IN_PROGRESS' ORDER BY recorded_at DESC LIMIT 1) l ON true
      CROSS JOIN LATERAL (SELECT COALESCE(l.location, r.origin) AS pt) p
      WHERE r.organization_id = ${org.organizationId}::uuid
        AND r.driver_membership_id <> ${org.membershipId}::uuid
        AND r.seats_total > r.seats_booked
        AND (r.status = 'IN_PROGRESS' OR (r.status = 'SCHEDULED' AND r.depart_at BETWEEN now() - interval '30 minutes' AND now() + ${NEARBY_VEHICLE_HOURS}::int * interval '1 hour'))
        AND (NOT r.women_only OR ${female})
        AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = r.driver_membership_id AND b.blocked_id = ${org.membershipId}::uuid) OR (b.blocked_id = r.driver_membership_id AND b.blocker_id = ${org.membershipId}::uuid))
        AND ST_DWithin(p.pt, here.pt, ${NEARBY_VEHICLE_RADIUS_M})
      ORDER BY "distanceMeters"
      LIMIT 30`;
    return rows.map((r) => ({ rideId: r.rideId, vehicleType: r.vehicleType, at: { lat: Number(r.lat), lng: Number(r.lng) }, live: r.live, departAt: r.departAt.toISOString(), seatsFree: r.seatsFree, distanceMeters: r.distanceMeters }));
  }

  async search(org: { organizationId: string; membershipId: string }, s: RideSearch, opts: { onlyRideIds?: string[]; excludeRideIds?: string[]; nearby?: boolean } = {}): Promise<RideMatch[]> {
    const settings = await this.settings(org.organizationId);
    const radius = settings.pickupRadiusMeters;
    const me = await this.prisma.membership.findUniqueOrThrow({ where: { id: org.membershipId }, include: { user: { select: { gender: true, ridePreferences: true } } } });
    const female = me.user.gender === 'FEMALE';
    const wishes = (me.user.ridePreferences ?? {}) as Record<string, boolean>;
    const only = opts.onlyRideIds ?? null;
    const exclude = opts.excludeRideIds ?? [];
    const orgIds = await rideOrgIds(this.prisma, org.organizationId);
    const nearby = !!opts.nearby;
    const reach = Math.max(PICKUP_MAX_METERS, nearbyRadius(radius));

    const rows = await this.prisma.$queryRaw<Row[]>`
      WITH q0 AS (
        SELECT ST_SetSRID(ST_MakePoint(${s.pickup.lng}, ${s.pickup.lat}), 4326)::geography AS p,
               ST_SetSRID(ST_MakePoint(${s.drop.lng}, ${s.drop.lat}), 4326)::geography AS d
      ), q AS (
        -- seg: the rider's own trip as a straight line; pd: its length
        SELECT p, d, ST_MakeLine(p::geometry, d::geometry)::geography AS seg, GREATEST(ST_Distance(p, d), 1) AS pd FROM q0
      )
      SELECT r.id, r.depart_at AS "departAt", r.duration_seconds AS "durationSeconds", (r.seats_total - r.seats_booked) AS "seatsLeft",
        r.women_only AS "womenOnly", r.origin_label AS "originLabel", r.destination_label AS "destinationLabel",
        ST_Distance(r.route_line, q.p) AS "pickupM", CASE WHEN ST_DWithin(r.destination, q.d, ${DROP_SAME_METERS}) THEN ST_Distance(r.destination, q.d) ELSE ST_Distance(r.route_line, q.d) END AS "dropM",
        ST_Y(c.mp) AS "pLat", ST_X(c.mp) AS "pLng", ST_Y(c.md) AS "dLat", ST_X(c.md) AS "dLng",
        (ST_DWithin(r.route_line, q.p, ${PICKUP_MAX_METERS}) AND ST_DWithin(r.destination, q.d, ${DROP_SAME_METERS})) AS direct,
        ST_LineLocatePoint(r.route_line::geometry, q.p::geometry) AS pf, ST_LineLocatePoint(r.route_line::geometry, q.d::geometry) AS df,
        ST_Y(c.mp) AS "pLat", ST_X(c.mp) AS "pLng", ST_Y(c.md) AS "dLat", ST_X(c.md) AS "dLng",
        ((${s.date}::date + ${s.fromTime}::time) AT TIME ZONE o.timezone) AS "wantFrom",
        ((${s.date}::date + ${s.toTime}::time) AT TIME ZONE o.timezone) AS "wantTo",
        m.id AS "driverMembershipId", u.name AS "driverName",
        EXISTS (SELECT 1 FROM driver_profiles dp WHERE dp.membership_id = m.id AND dp.status = 'VERIFIED') AS "driverVerified",
        v.type::text AS type, v.car_type::text AS "carType", v.make, v.model, v.color, v.plate_number AS "plateNumber", v.has_ac AS "hasAc", v.id AS "vehicleId", v.check_status::text AS "checkStatus",
        (SELECT avg(stars)::float FROM ratings WHERE ratee_membership_id = m.id) AS rating,
        (SELECT count(*)::int FROM ratings WHERE ratee_membership_id = m.id) AS "ratingCount",
        (SELECT x.status::text FROM ride_requests x WHERE x.ride_id = r.id AND x.rider_membership_id = ${org.membershipId}::uuid AND x.status IN ('PENDING', 'ACCEPTED') ORDER BY x.created_at DESC LIMIT 1) AS "requestStatus",
        o.timezone, o.name AS company, (r.organization_id <> ${org.organizationId}::uuid) AS "otherCompany",
        ST_AsEncodedPolyline(ST_Simplify(r.route_line::geometry, 0.00003)) AS route,
        EXISTS (SELECT 1 FROM preferred_drivers pd WHERE pd.rider_membership_id = ${org.membershipId}::uuid AND pd.driver_membership_id = m.id) AS preferred,
        (SELECT dp.preferences FROM driver_profiles dp WHERE dp.membership_id = m.id) AS "driverPrefs"
      FROM rides r
      CROSS JOIN q
      -- mp / md: the spots on the driver's route nearest to the rider's pickup and drop (where they meet and leave the car)
      CROSS JOIN LATERAL (SELECT ST_ClosestPoint(r.route_line::geometry, q.p::geometry) AS mp, ST_ClosestPoint(r.route_line::geometry, q.d::geometry) AS md) c
      JOIN organizations o ON o.id = r.organization_id
      JOIN memberships m ON m.id = r.driver_membership_id
      JOIN users u ON u.id = m.user_id
      JOIN vehicles v ON v.id = r.vehicle_id
      WHERE r.organization_id = ANY(${orgIds}::uuid[])
        AND r.status = 'SCHEDULED'
        AND r.driver_membership_id <> ${org.membershipId}::uuid
        AND m.status = 'ACTIVE'
        AND NOT (m.offer_paused_at IS NOT NULL AND (m.offer_paused_until IS NULL OR m.offer_paused_until > now()))
        AND r.seats_total - r.seats_booked >= ${s.seats}
        AND r.depart_at > now()
        AND r.depart_at BETWEEN ((${s.date}::date + ${s.fromTime}::time) AT TIME ZONE o.timezone) - interval '60 minutes'
                            AND ((${s.date}::date + ${s.toTime}::time) AT TIME ZONE o.timezone) + interval '30 minutes'
        AND (
          (ST_DWithin(r.route_line, q.p, ${PICKUP_MAX_METERS}) AND ST_DWithin(r.destination, q.d, ${DROP_SAME_METERS}))
          OR (${nearby}
            -- pickup: the route passes near it, or reaches the rider's trip somewhere before the drop
            AND (ST_DWithin(r.route_line, q.p, ${reach}) OR (ST_DWithin(c.mp::geography, q.seg, ${reach}) AND ST_Distance(c.mp::geography, q.d) < q.pd))
            -- drop: the same, from the other end
            AND (ST_DWithin(r.route_line, q.d, ${reach}) OR (ST_DWithin(c.md::geography, q.seg, ${reach}) AND ST_Distance(c.md::geography, q.p) < q.pd))
            -- the car carries the rider a real part of the way
            AND ST_Distance(c.mp::geography, c.md::geography) >= ${MIN_SHARE} * q.pd))
        AND ST_LineLocatePoint(r.route_line::geometry, q.p::geometry) < ST_LineLocatePoint(r.route_line::geometry, q.d::geometry)
        AND (${s.vehicleType ?? null}::text IS NULL OR v.type::text = ${s.vehicleType ?? null}::text)
        AND (${s.carTypes ?? null}::text[] IS NULL OR v.car_type::text = ANY(${s.carTypes ?? null}::text[]))
        AND (${s.ac ?? null}::boolean IS NULL OR v.has_ac = ${s.ac ?? null}::boolean)
        AND (NOT r.women_only OR ${female})
        AND (NOT ${s.womenOnly} OR r.women_only)
        AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ${org.membershipId}::uuid AND b.blocked_id = m.id) OR (b.blocker_id = m.id AND b.blocked_id = ${org.membershipId}::uuid))
        AND (${only}::uuid[] IS NULL OR r.id = ANY(${only}::uuid[]))
        AND NOT (r.id = ANY(${exclude}::uuid[]))
      ORDER BY r.depart_at
      LIMIT 80`;

    // Direct matches first (best score first), then up to 10 nearby suggestions.
    const scored = rows.map((r) => ({ r, m: this.score(r, radius, s, wishes) })).sort((a, b) => b.m.score - a.m.score);
    const top = [...scored.filter((x) => !x.m.nearby).slice(0, 20), ...scored.filter((x) => x.m.nearby).slice(0, 10)];
    // The rider sees the driver's photo and the vehicle's front photo, to check who and what arrives.
    const [people, cars] = await Promise.all([
      profilePhotoUrls(this.prisma, this.storage, top.map((x) => x.r.driverMembershipId)),
      vehicleFrontPhotoUrls(this.prisma, this.storage, top.map((x) => x.r.vehicleId)),
    ]);
    return top.map(({ r, m }) => ({ ...m, driver: { ...m.driver, photoUrl: people.get(r.driverMembershipId) ?? null }, vehicle: { ...m.vehicle, verified: r.checkStatus === 'VERIFIED', photoUrl: cars.get(r.vehicleId) ?? null } }));
  }

  /**
   * Rides whose route passes within `radius` of one spot (the rider's pickup), in either direction, departing in the window.
   * Same rules as the search (shared network, seats left, women-only, blocks, paused drivers); one query, at most 60 rides.
   * Only the spot on the route and the pass time are returned, never the driver or the route.
   */
  async around(org: { organizationId: string; membershipId: string }, a: RidesAround): Promise<RideAround[]> {
    const [me, orgIds] = await Promise.all([
      this.prisma.membership.findUniqueOrThrow({ where: { id: org.membershipId }, include: { user: { select: { gender: true } } } }),
      rideOrgIds(this.prisma, org.organizationId),
    ]);
    const female = me.user.gender === 'FEMALE';
    const rows = await this.prisma.$queryRaw<{ id: string; type: 'CAR' | 'BIKE'; lat: number; lng: number; f: number; departAt: Date; durationSeconds: number | null; m: number; seatsLeft: number; womenOnly: boolean; otherCompany: boolean }[]>`
      WITH q AS (SELECT ST_SetSRID(ST_MakePoint(${a.lng}, ${a.lat}), 4326)::geography AS p)
      SELECT r.id, v.type::text AS type, ST_Y(c.cp) AS lat, ST_X(c.cp) AS lng, ST_LineLocatePoint(r.route_line::geometry, q.p::geometry) AS f,
        r.depart_at AS "departAt", r.duration_seconds AS "durationSeconds", ST_Distance(r.route_line, q.p) AS m,
        (r.seats_total - r.seats_booked) AS "seatsLeft", r.women_only AS "womenOnly", (r.organization_id <> ${org.organizationId}::uuid) AS "otherCompany"
      FROM rides r
      CROSS JOIN q
      CROSS JOIN LATERAL (SELECT ST_ClosestPoint(r.route_line::geometry, q.p::geometry) AS cp) c
      JOIN organizations o ON o.id = r.organization_id
      JOIN memberships m ON m.id = r.driver_membership_id
      JOIN vehicles v ON v.id = r.vehicle_id
      WHERE r.organization_id = ANY(${orgIds}::uuid[])
        AND r.status = 'SCHEDULED'
        AND r.route_line IS NOT NULL
        AND r.driver_membership_id <> ${org.membershipId}::uuid
        AND m.status = 'ACTIVE'
        AND NOT (m.offer_paused_at IS NOT NULL AND (m.offer_paused_until IS NULL OR m.offer_paused_until > now()))
        AND r.seats_total > r.seats_booked
        AND r.depart_at > now()
        AND r.depart_at BETWEEN ((${a.date}::date + ${a.fromTime}::time) AT TIME ZONE o.timezone) - interval '60 minutes'
                            AND ((${a.date}::date + ${a.toTime}::time) AT TIME ZONE o.timezone) + interval '30 minutes'
        AND ST_DWithin(r.route_line, q.p, ${a.radius})
        AND (NOT r.women_only OR ${female})
        AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ${org.membershipId}::uuid AND b.blocked_id = m.id) OR (b.blocker_id = m.id AND b.blocked_id = ${org.membershipId}::uuid))
      ORDER BY r.depart_at
      LIMIT 60`;
    return rows.map((r) => ({
      rideId: r.id,
      type: r.type,
      at: { lat: r.lat, lng: r.lng },
      passesAt: new Date(new Date(r.departAt).getTime() + r.f * (r.durationSeconds ?? 0) * 1000).toISOString(),
      departAt: new Date(r.departAt).toISOString(),
      distanceMeters: Math.round(r.m),
      seatsLeft: r.seatsLeft,
      womenOnly: r.womenOnly,
      otherCompany: r.otherCompany,
    }));
  }

  private score(r: Row, radius: number, s: RideSearch, wishes: Record<string, boolean> = {}): RideMatch {
    // The driver's ride rules that are on; AC comes from the vehicle itself.
    const rules = (['quiet', 'musicOk', 'noSmoking'] as const).filter((k) => !!r.driverPrefs?.[k]) as ('quiet' | 'musicOk' | 'ac' | 'noSmoking')[];
    if (r.hasAc) rules.push('ac');
    const WISH: Record<string, string> = { quiet: 'quiet ride', musicOk: 'music', ac: 'AC', noSmoking: 'no smoking' };
    const matched = rules.filter((k) => wishes[k]);
    const depart = new Date(r.departAt).getTime();
    const pickupEta = new Date(depart + r.pf * r.durationSeconds * 1000);
    const dropEta = new Date(depart + r.df * r.durationSeconds * 1000);
    const from = new Date(r.wantFrom).getTime();
    const to = new Date(r.wantTo).getTime();
    const offMin = pickupEta.getTime() < from ? (from - pickupEta.getTime()) / 60000 : pickupEta.getTime() > to ? (pickupEta.getTime() - to) / 60000 : 0;
    const rating = r.ratingCount >= 3 && r.rating ? r.rating : null;

    const parts = {
      // Full marks inside the company's own pickup distance, then falling to zero at the furthest pickup we show.
      pickup: r.pickupM <= radius ? 1 : clamp(1 - (r.pickupM - radius) / Math.max(1, PICKUP_MAX_METERS - radius)),
      time: clamp(1 - offMin / 45),
      drop: r.direct ? clamp(1 - r.dropM / DROP_SAME_METERS) : clamp(1 - r.dropM / Math.max(PICKUP_MAX_METERS, nearbyRadius(radius))) * 0.5,
      rating: rating ? clamp((rating - 1) / 4) : 0.8,
      type: s.vehicleType ? 1 : 0.9,
    };
    // A driver the rider saved as preferred gets +10 (capped at 100), so they come first among similar rides.
    // +2 for each of the rider's comfort wishes the driver meets (a tie-breaker among similar rides).
    const score = Math.min(100, Math.round(100 * (W.pickup * parts.pickup + W.time * parts.time + W.drop * parts.drop + W.rating * parts.rating + W.type * parts.type)) + (r.preferred ? 10 : 0) + 2 * matched.length);

    const time = (d: Date) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: r.timezone }).format(d);
    const nearby = r.pickupM > radius || r.dropM > radius;
    const reasons = [
      r.pickupM < 50 ? 'Passes right by your pickup' : `Pickup ${r.pickupM >= 1000 ? `${(r.pickupM / 1000).toFixed(1)} km` : `${Math.round(r.pickupM / 10) * 10} m`} from the route`,
      offMin === 0 ? `Picks you up around ${time(pickupEta)}, in your window` : `Picks you up around ${time(pickupEta)} (${Math.round(offMin)} min ${pickupEta.getTime() < from ? 'early' : 'late'})`,
      r.dropM < 50 ? 'Drops you at your stop' : r.direct ? `Ends ${Math.round(r.dropM / 10) * 10} m from your drop` : `Leaves you ${distText(r.dropM)} from your stop`,
      rating ? `Rated ${rating.toFixed(1)} (${r.ratingCount} rides)` : 'New driver, verified by HR',
    ];
    if (!r.direct) reasons.unshift('Nearby suggestion: meet and leave the car at the marked spots');
    if (matched.length) reasons.push(`Matches your wishes: ${matched.map((k) => WISH[k]).join(', ')}`);
    if (r.womenOnly) reasons.push('Women-only ride');
    if (r.preferred) reasons.unshift('Your preferred driver');
    if (r.otherCompany) reasons.push(`Driver from ${r.company}, verified by their HR`);

    return {
      rideId: r.id,
      score,
      reasons,
      departAt: new Date(r.departAt).toISOString(),
      pickupEta: pickupEta.toISOString(),
      dropEta: dropEta.toISOString(),
      pickupDistanceMeters: Math.round(r.pickupM),
      dropDistanceMeters: Math.round(r.dropM),
      nearby: !r.direct,
      pickupPoint: { lat: r.pLat, lng: r.pLng },
      dropPoint: { lat: r.dLat, lng: r.dLng },
      seatsLeft: r.seatsLeft,
      womenOnly: r.womenOnly,
      alreadyRequested: r.requestStatus !== null,
      requestStatus: r.requestStatus,
      // From another company: first name only, and the company shown, so riders know who they are riding with.
      driver: { membershipId: r.driverMembershipId, name: r.otherCompany ? r.driverName.split(' ')[0] : r.driverName, rating, ratingCount: r.ratingCount, verified: r.driverVerified, rules },
      company: r.company,
      otherCompany: r.otherCompany,
      vehicle: { type: r.type, carType: r.carType, make: r.make, model: r.model, color: r.color, plateNumber: r.plateNumber, hasAc: r.hasAc },
      from: r.originLabel,
      to: r.destinationLabel,
      route: r.route,
      preferred: r.preferred,
    };
  }
}
