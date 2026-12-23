import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { campusSettings } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService, type Notice } from '../notifications/notifications.service';
import { AppError } from '../common/app-error';
import { busProblems, dbDay, staffProblems, todayIn } from './campus-rules';

type Db = PrismaService | Prisma.TransactionClient;

/** Look-ups and checks that several Campus screens share. Every query is limited to one institute. */
@Injectable()
export class CampusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Institute basics in one query: time zone, rules, go-live, and what the Campus licence counts. */
  async institute(organizationId: string, db: Db = this.prisma) {
    const o = await db.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { name: true, kind: true, timezone: true, campusSettings: true, licenses: { where: { product: 'CAMPUS' }, select: { seatLimit: true, vehicleLimit: true, expiresAt: true } } },
    });
    const lic = o.licenses[0];
    return { name: o.name, kind: o.kind, timezone: o.timezone, today: todayIn(o.timezone), settings: campusSettings(o.campusSettings), seatLimit: lic?.seatLimit ?? null, vehicleLimit: lic?.vehicleLimit ?? null, licenseEndsAt: lic?.expiresAt ?? null };
  }

  /** Students with transport on, per route (students sit on a stop; the stop belongs to a route). */
  async studentsPerRoute(organizationId: string, db: Db = this.prisma) {
    const rows = await db.$queryRaw<{ routeId: string; n: number }[]>`
      SELECT st.route_id AS "routeId", count(*)::int AS n
      FROM students s JOIN campus_route_stops st ON st.id = s.stop_id
      WHERE s.organization_id = ${organizationId}::uuid AND s.transport = 'ACTIVE'
      GROUP BY st.route_id`;
    return new Map(rows.map((r) => [r.routeId, r.n]));
  }

  /** The licence counts students with transport on. Adding `extra` more must stay within it. */
  async ensureStudentSeats(organizationId: string, extra: number, db: Db = this.prisma) {
    const { seatLimit } = await this.institute(organizationId, db);
    if (seatLimit === null) return;
    const used = await db.student.count({ where: { organizationId, transport: 'ACTIVE' } });
    if (used + extra > seatLimit) {
      throw new AppError('SEAT_LIMIT', `Your Campus licence covers ${seatLimit} students and ${used} already use the bus. Ask RYDO to raise the limit.`, 409);
    }
  }

  /**
   * Students on a route cannot exceed the bus seats. Call before moving `adding` students onto a stop.
   * A route with no bus yet is not limited (the bus check happens when one is assigned).
   */
  async ensureRouteRoom(organizationId: string, stopId: string, adding: number, db: Db = this.prisma) {
    const stop = await db.campusRouteStop.findFirst({ where: { id: stopId, organizationId }, include: { route: { include: { bus: true } } } });
    if (!stop) throw new AppError('NOT_FOUND', 'Stop not found.', 404, { stopId: 'Pick a stop on one of your routes' });
    const bus = stop.route.bus;
    if (!bus) return stop;
    const now = (await this.studentsPerRoute(organizationId, db)).get(stop.routeId) ?? 0;
    if (now + adding > bus.seats) {
      throw new AppError('ROUTE_FULL', `${stop.route.name} is full: ${bus.number} has ${bus.seats} seats and ${now} students already use it.`, 409, { stopId: 'This route is full' });
    }
    return stop;
  }

  /** Everything that stops this crew from running today. Empty = the crew may run. */
  async crewProblems(organizationId: string, routeId: string, crew: { busId: string | null; driverId: string | null; attendantId: string | null }, db: Db = this.prisma) {
    const { today } = await this.institute(organizationId, db);
    const ids = [crew.driverId, crew.attendantId].filter((x): x is string => !!x);
    const [bus, staff, clashes, perRoute] = await Promise.all([
      crew.busId ? db.campusBus.findFirst({ where: { id: crew.busId, organizationId } }) : null,
      ids.length ? db.campusStaff.findMany({ where: { id: { in: ids }, organizationId } }) : [],
      db.campusRoute.findMany({
        where: { organizationId, active: true, id: { not: routeId }, OR: [...(crew.busId ? [{ busId: crew.busId }] : []), ...ids.flatMap((id) => [{ driverId: id }, { attendantId: id }])] },
        select: { name: true, busId: true, driverId: true, attendantId: true },
      }),
      this.studentsPerRoute(organizationId, db),
    ]);
    const out: string[] = [];
    if (crew.busId && !bus) throw new AppError('NOT_FOUND', 'Bus not found.', 404, { busId: 'Pick one of your buses' });
    const driver = staff.find((s) => s.id === crew.driverId);
    const attendant = staff.find((s) => s.id === crew.attendantId);
    if (crew.driverId && !driver) throw new AppError('NOT_FOUND', 'Driver not found.', 404, { driverId: 'Pick one of your drivers' });
    if (crew.attendantId && !attendant) throw new AppError('NOT_FOUND', 'Attendant not found.', 404, { attendantId: 'Pick one of your attendants' });
    if (driver && driver.kind !== 'DRIVER') out.push(`${driver.name} is an attendant, not a driver`);
    if (attendant && attendant.kind !== 'ATTENDANT') out.push(`${attendant.name} is a driver, not an attendant`);
    if (bus) out.push(...busProblems(bus, today, perRoute.get(routeId) ?? 0));
    for (const p of [driver, attendant]) if (p) out.push(...staffProblems(p, today));
    for (const c of clashes) {
      if (bus && c.busId === bus.id) out.push(`${bus.number} already runs ${c.name}`);
      for (const p of [driver, attendant]) if (p && (c.driverId === p.id || c.attendantId === p.id)) out.push(`${p.name} is already on ${c.name}`);
    }
    return out;
  }

  /**
   * Tell parents (approved links, transport on) of some stops. Parents see nothing until the institute goes live,
   * so before go-live this does nothing. Returns how many parents were told.
   */
  async notifyParentsOfStops(organizationId: string, stopIds: string[], n: Notice) {
    if (!stopIds.length) return 0;
    const { settings } = await this.institute(organizationId);
    if (!settings.goLiveAt) return 0;
    const links = await this.prisma.guardianLink.findMany({
      where: { organizationId, status: 'APPROVED', membershipId: { not: null }, student: { stopId: { in: stopIds }, transport: 'ACTIVE' } },
      select: { membershipId: true },
    });
    const ids = [...new Set(links.map((l) => l.membershipId!))];
    return this.notifications.notifyMany(ids, n);
  }

  /** Tell every approved parent whose child currently uses Campus transport. */
  async notifyAllParents(organizationId: string, n: Notice) {
    const { settings } = await this.institute(organizationId);
    if (!settings.goLiveAt) return 0;
    const links = await this.prisma.guardianLink.findMany({
      where: { organizationId, status: 'APPROVED', membershipId: { not: null }, student: { transport: 'ACTIVE' } },
      select: { membershipId: true },
    });
    return this.notifications.notifyMany([...new Set(links.map((l) => l.membershipId!))], n);
  }

  /**
   * W-05 Duty roster for one day. Each active route runs with its regular crew unless a duty change for that day
   * replaces the bus, driver or attendant. Problems are worked out for that day: leave, workshop, papers, licence,
   * police check, seats, and the same bus or person on two routes.
   */
  async roster(organizationId: string, date: string, db: Db = this.prisma) {
    const [routes, changes, buses, staff, perRoute, holiday] = await Promise.all([
      db.campusRoute.findMany({ where: { organizationId, active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, busId: true, driverId: true, attendantId: true, _count: { select: { stops: true } } } }),
      db.campusDutyChange.findMany({ where: { organizationId, date: dbDay(date)! } }),
      db.campusBus.findMany({ where: { organizationId }, orderBy: { number: 'asc' } }),
      db.campusStaff.findMany({ where: { organizationId }, orderBy: { name: 'asc' } }),
      this.studentsPerRoute(organizationId, db),
      db.campusHoliday.findFirst({ where: { organizationId, date: dbDay(date)! }, select: { name: true } }),
    ]);
    const busById = new Map(buses.map((b) => [b.id, b]));
    const staffById = new Map(staff.map((p) => [p.id, p]));
    const changeByRoute = new Map(changes.map((c) => [c.routeId, c]));

    const crews = routes.map((r) => {
      const c = changeByRoute.get(r.id);
      return { route: r, change: c ?? null, busId: c?.busId ?? r.busId, driverId: c?.driverId ?? r.driverId, attendantId: c?.attendantId ?? r.attendantId };
    });
    // Who is used where that day, to catch the same bus or person on two routes.
    const usedOn = new Map<string, string[]>();
    for (const c of crews) for (const id of [c.busId, c.driverId, c.attendantId]) if (id) usedOn.set(id, [...(usedOn.get(id) ?? []), c.route.name]);

    const busOut = (id: string | null) => {
      const b = id ? busById.get(id) : undefined;
      return b ? { id: b.id, number: b.number, plateNumber: b.plateNumber, seats: b.seats } : null;
    };
    const personOut = (id: string | null) => {
      const p = id ? staffById.get(id) : undefined;
      return p ? { id: p.id, name: p.name, phone: p.phone } : null;
    };
    const crewProblemsOn = (routeId: string, routeName: string, crew: { busId: string | null; driverId: string | null; attendantId: string | null }) => {
      const students = perRoute.get(routeId) ?? 0;
      const out: string[] = [];
      const bus = crew.busId ? busById.get(crew.busId) : undefined;
      const driver = crew.driverId ? staffById.get(crew.driverId) : undefined;
      const attendant = crew.attendantId ? staffById.get(crew.attendantId) : undefined;
      if (!bus) out.push('No bus');
      else out.push(...busProblems(bus, date, students));
      if (!driver) out.push('No driver');
      else {
        if (driver.kind !== 'DRIVER') out.push(`${driver.name} is an attendant, not a driver`);
        out.push(...staffProblems(driver, date));
      }
      if (!attendant) out.push('No attendant');
      else {
        if (attendant.kind !== 'ATTENDANT') out.push(`${attendant.name} is a driver, not an attendant`);
        out.push(...staffProblems(attendant, date));
      }
      return { out, bus, driver, attendant, students, routeName };
    };

    const rows = crews.map((c) => {
      const regular = crewProblemsOn(c.route.id, c.route.name, { busId: c.route.busId, driverId: c.route.driverId, attendantId: c.route.attendantId }).out;
      const now = crewProblemsOn(c.route.id, c.route.name, c);
      const problems = [...now.out];
      if (now.bus) for (const other of (usedOn.get(now.bus.id) ?? []).filter((n) => n !== c.route.name)) problems.push(`${now.bus.number} also runs ${other}`);
      for (const p of [now.driver, now.attendant]) if (p) for (const other of (usedOn.get(p.id) ?? []).filter((n) => n !== c.route.name)) problems.push(`${p.name} is also on ${other}`);
      return {
        id: c.route.id,
        name: c.route.name,
        stops: c.route._count.stops,
        students: now.students,
        regular: { bus: busOut(c.route.busId), driver: personOut(c.route.driverId), attendant: personOut(c.route.attendantId) },
        today: { bus: busOut(c.busId), driver: personOut(c.driverId), attendant: personOut(c.attendantId) },
        change: c.change
          ? { reason: c.change.reason, note: c.change.note, bus: !!c.change.busId, driver: !!c.change.driverId, attendant: !!c.change.attendantId, updatedAt: c.change.updatedAt.toISOString() }
          : null,
        regularProblems: regular,
        problems,
        ready: problems.length === 0,
      };
    });

    // The pool: everyone who could cover, with why they can't that day and where they already are.
    const routeOf = (id: string) => usedOn.get(id) ?? [];
    const pool = {
      buses: buses.map((b) => ({ ...busOut(b.id)!, problems: busProblems(b, date), usedOn: routeOf(b.id) })),
      drivers: staff.filter((p) => p.kind === 'DRIVER' && p.active).map((p) => ({ ...personOut(p.id)!, problems: staffProblems(p, date), usedOn: routeOf(p.id) })),
      attendants: staff.filter((p) => p.kind === 'ATTENDANT' && p.active).map((p) => ({ ...personOut(p.id)!, problems: staffProblems(p, date), usedOn: routeOf(p.id) })),
    };
    return { date, holiday: holiday?.name ?? null, routes: rows, pool };
  }

  async stopIdsOfRoute(organizationId: string, routeId: string) {
    return (await this.prisma.campusRouteStop.findMany({ where: { organizationId, routeId }, select: { id: true } })).map((s) => s.id);
  }
}
