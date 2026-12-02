import { Inject, Injectable } from '@nestjs/common';
import { DEFAULT_ORG_SETTINGS, DROP_SAME_METERS, PICKUP_MAX_METERS, orgFeatures, type OrgFeatures, type OrgSettings, type RideMatch, type RideSearch } from '@rydo/shared';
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
  wantFrom: Date;
  wantTo: Date;
  driverMembershipId: string;
  driverName: string;
  type: 'CAR' | 'BIKE';
  carType: 'HATCHBACK' | 'SEDAN' | 'SUV' | null;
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
}

/**
 * Weights from docs/phase-0 (proposed starting point). Return-trip fit (15%) is not used for a one-way
 * search, so its share went to pickup proximity and time fit.
 */
const W = { pickup: 0.3, time: 0.3, drop: 0.15, rating: 0.15, type: 0.1 };
const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** Finds rides whose road route passes near the pickup and then the drop, inside the rider's time window. */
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

  async search(org: { organizationId: string; membershipId: string }, s: RideSearch, opts: { onlyRideIds?: string[]; excludeRideIds?: string[] } = {}): Promise<RideMatch[]> {
    const settings = await this.settings(org.organizationId);
    const radius = settings.pickupRadiusMeters;
    const me = await this.prisma.membership.findUniqueOrThrow({ where: { id: org.membershipId }, include: { user: { select: { gender: true } } } });
    const female = me.user.gender === 'FEMALE';
    const only = opts.onlyRideIds ?? null;
    const exclude = opts.excludeRideIds ?? [];
    const orgIds = await rideOrgIds(this.prisma, org.organizationId);

    const rows = await this.prisma.$queryRaw<Row[]>`
      WITH q AS (
        SELECT ST_SetSRID(ST_MakePoint(${s.pickup.lng}, ${s.pickup.lat}), 4326)::geography AS p,
               ST_SetSRID(ST_MakePoint(${s.drop.lng}, ${s.drop.lat}), 4326)::geography AS d
      )
      SELECT r.id, r.depart_at AS "departAt", r.duration_seconds AS "durationSeconds", (r.seats_total - r.seats_booked) AS "seatsLeft",
        r.women_only AS "womenOnly", r.origin_label AS "originLabel", r.destination_label AS "destinationLabel",
        ST_Distance(r.route_line, q.p) AS "pickupM", ST_Distance(r.destination, q.d) AS "dropM",
        ST_LineLocatePoint(r.route_line::geometry, q.p::geometry) AS pf, ST_LineLocatePoint(r.route_line::geometry, q.d::geometry) AS df,
        ((${s.date}::date + ${s.fromTime}::time) AT TIME ZONE o.timezone) AS "wantFrom",
        ((${s.date}::date + ${s.toTime}::time) AT TIME ZONE o.timezone) AS "wantTo",
        m.id AS "driverMembershipId", u.name AS "driverName",
        v.type::text AS type, v.car_type::text AS "carType", v.make, v.model, v.color, v.plate_number AS "plateNumber", v.has_ac AS "hasAc", v.id AS "vehicleId", v.check_status::text AS "checkStatus",
        (SELECT avg(stars)::float FROM ratings WHERE ratee_membership_id = m.id) AS rating,
        (SELECT count(*)::int FROM ratings WHERE ratee_membership_id = m.id) AS "ratingCount",
        (SELECT x.status::text FROM ride_requests x WHERE x.ride_id = r.id AND x.rider_membership_id = ${org.membershipId}::uuid AND x.status IN ('PENDING', 'ACCEPTED') ORDER BY x.created_at DESC LIMIT 1) AS "requestStatus",
        o.timezone, o.name AS company, (r.organization_id <> ${org.organizationId}::uuid) AS "otherCompany",
        ST_AsEncodedPolyline(ST_Simplify(r.route_line::geometry, 0.00003)) AS route,
        EXISTS (SELECT 1 FROM preferred_drivers pd WHERE pd.rider_membership_id = ${org.membershipId}::uuid AND pd.driver_membership_id = m.id) AS preferred
      FROM rides r
      CROSS JOIN q
      JOIN organizations o ON o.id = r.organization_id
      JOIN memberships m ON m.id = r.driver_membership_id
      JOIN users u ON u.id = m.user_id
      JOIN vehicles v ON v.id = r.vehicle_id
      WHERE r.organization_id = ANY(${orgIds}::uuid[])
        AND r.status = 'SCHEDULED'
        AND r.driver_membership_id <> ${org.membershipId}::uuid
        AND m.status = 'ACTIVE'
        AND r.seats_total - r.seats_booked >= ${s.seats}
        AND r.depart_at > now()
        AND r.depart_at BETWEEN ((${s.date}::date + ${s.fromTime}::time) AT TIME ZONE o.timezone) - interval '60 minutes'
                            AND ((${s.date}::date + ${s.toTime}::time) AT TIME ZONE o.timezone) + interval '30 minutes'
        AND ST_DWithin(r.route_line, q.p, ${PICKUP_MAX_METERS}) AND ST_DWithin(r.destination, q.d, ${DROP_SAME_METERS})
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
      LIMIT 50`;

    const top = rows.map((r) => ({ r, m: this.score(r, radius, s) })).sort((a, b) => b.m.score - a.m.score).slice(0, 20);
    // The rider sees the driver's photo and the vehicle's front photo, to check who and what arrives.
    const [people, cars] = await Promise.all([
      profilePhotoUrls(this.prisma, this.storage, top.map((x) => x.r.driverMembershipId)),
      vehicleFrontPhotoUrls(this.prisma, this.storage, top.map((x) => x.r.vehicleId)),
    ]);
    return top.map(({ r, m }) => ({ ...m, driver: { ...m.driver, photoUrl: people.get(r.driverMembershipId) ?? null }, vehicle: { ...m.vehicle, verified: r.checkStatus === 'VERIFIED', photoUrl: cars.get(r.vehicleId) ?? null } }));
  }

  private score(r: Row, radius: number, s: RideSearch): RideMatch {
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
      drop: clamp(1 - r.dropM / DROP_SAME_METERS),
      rating: rating ? clamp((rating - 1) / 4) : 0.8,
      type: s.vehicleType ? 1 : 0.9,
    };
    // A driver the rider saved as preferred gets +10 (capped at 100), so they come first among similar rides.
    const score = Math.min(100, Math.round(100 * (W.pickup * parts.pickup + W.time * parts.time + W.drop * parts.drop + W.rating * parts.rating + W.type * parts.type)) + (r.preferred ? 10 : 0));

    const time = (d: Date) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: r.timezone }).format(d);
    const reasons = [
      r.pickupM < 50 ? 'Passes right by your pickup' : `Pickup ${r.pickupM >= 1000 ? `${(r.pickupM / 1000).toFixed(1)} km` : `${Math.round(r.pickupM / 10) * 10} m`} from the route`,
      offMin === 0 ? `Picks you up around ${time(pickupEta)}, in your window` : `Picks you up around ${time(pickupEta)} (${Math.round(offMin)} min ${pickupEta.getTime() < from ? 'early' : 'late'})`,
      r.dropM < 50 ? 'Drops you at your stop' : `Ends ${Math.round(r.dropM / 10) * 10} m from your drop`,
      rating ? `Rated ${rating.toFixed(1)} (${r.ratingCount} rides)` : 'New driver, verified by HR',
    ];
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
      seatsLeft: r.seatsLeft,
      womenOnly: r.womenOnly,
      alreadyRequested: r.requestStatus !== null,
      requestStatus: r.requestStatus,
      // From another company: first name only, and the company shown, so riders know who they are riding with.
      driver: { membershipId: r.driverMembershipId, name: r.otherCompany ? r.driverName.split(' ')[0] : r.driverName, rating, ratingCount: r.ratingCount },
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