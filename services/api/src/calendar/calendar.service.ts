import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { CalendarConflict, Prisma } from '@prisma/client';
import type { CalendarResolve, CalendarRideState, CalendarRideView, CalendarSettings, CalendarView } from '@rydo/shared';
import { CALENDAR_REMINDER_DEFAULT } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { env } from '../config/env';
import type { AuthContext, OrgContext } from '../common/request-context';
import { BusyTime, CalendarAccessRevoked, CalendarEventInput, GOOGLE_CALENDAR, GoogleCalendarAdapter } from '../adapters/google-calendar.adapter';

/** Rides this far ahead go into the calendar (rides are generated for the next 14 days). */
const AHEAD_DAYS = 14;
/** A ride stays "current" this long after it leaves, so a running ride is not removed. */
const GRACE_MS = 60 * 60_000;
/** The connect link from Google is valid this long. */
const STATE_TTL_MS = 15 * 60_000;
/** When Google does not know how long the drive takes. */
const DEFAULT_RIDE_MS = 45 * 60_000;
const CALENDAR_NAME = 'RYDO rides';

type Role = 'RIDER' | 'DRIVER';
interface Wanted {
  rideId: string;
  role: Role;
  start: Date;
  end: Date;
  summary: string;
  description: string;
  location: string;
}

const unavailable = () => new AppError('CALENDAR_UNAVAILABLE', 'Google Calendar is not set up on RYDO yet.', HttpStatus.SERVICE_UNAVAILABLE);
const notConnected = () => new AppError('CALENDAR_NOT_CONNECTED', 'Connect your Google Calendar first.', HttpStatus.CONFLICT);

/**
 * Keeps each rider's and driver's rides in a "RYDO rides" calendar in their own Google account.
 * sync() compares what should be there (booked seats and rides they drive, next 14 days) with what RYDO wrote before,
 * and only calls Google for the differences. It runs after every ride change that notifies the person, every 10 minutes,
 * and when they press "Sync now".
 */
@Injectable()
export class CalendarService {
  private readonly log = new Logger('Calendar');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(GOOGLE_CALENDAR) private readonly google: GoogleCalendarAdapter,
  ) {}

  // ---- secrets -------------------------------------------------------------------------------------------------

  /** 32-byte key for the stored refresh tokens: CALENDAR_TOKEN_KEY, or one derived from JWT_SECRET. */
  private key() {
    const e = env();
    return createHash('sha256').update(e.CALENDAR_TOKEN_KEY ?? `rydo-calendar-tokens:${e.JWT_SECRET}`).digest();
  }

  private encrypt(plain: string) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key(), iv);
    const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
  }

  private decrypt(stored: string) {
    const [, iv, tag, data] = stored.split('.');
    const d = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
  }

  /** The connect link carries who started it, signed, so a code cannot be attached to someone else's account. */
  private sign(payload: string) {
    return createHmac('sha256', `calendar-state:${env().JWT_SECRET}`).update(payload).digest('base64url');
  }

  private makeState(membershipId: string) {
    const payload = Buffer.from(JSON.stringify({ m: membershipId, x: Date.now() + STATE_TTL_MS, n: randomBytes(8).toString('hex') })).toString('base64url');
    return `${payload}.${this.sign(payload)}`;
  }

  private checkState(state: string, membershipId: string) {
    const [payload, sig] = state.split('.');
    const bad = () => new AppError('CALENDAR_STATE_INVALID', 'This Google link has expired or belongs to someone else. Start again from Calendar settings.', HttpStatus.BAD_REQUEST);
    if (!payload || !sig) throw bad();
    const want = Buffer.from(this.sign(payload));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) throw bad();
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { m: string; x: number };
    if (p.m !== membershipId || p.x < Date.now()) throw bad();
  }

  private redirectUri() {
    return `${env().WEB_ORIGIN.split(',')[0].trim().replace(/\/$/, '')}/calendar/callback`;
  }

  private webLink(path: string) {
    return `${env().WEB_ORIGIN.split(',')[0].trim().replace(/\/$/, '')}${path}`;
  }

  private async timeZone(organizationId: string) {
    return (await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timezone: true } })).timezone;
  }

  // ---- connect and settings ------------------------------------------------------------------------------------

  connectUrl(org: OrgContext) {
    if (!this.google.available()) throw unavailable();
    return { url: this.google.authUrl(this.makeState(org.membershipId), this.redirectUri()) };
  }

  async connect(auth: AuthContext, org: OrgContext, code: string, state: string) {
    if (!this.google.available()) throw unavailable();
    this.checkState(state, org.membershipId);
    const { refreshToken, email } = await this.google.exchangeCode(code, this.redirectUri());
    const token = await this.google.accessToken(refreshToken);
    const tz = await this.timeZone(org.organizationId);

    // Connecting again (a new Google account, or after access was taken back): the old RYDO calendar goes away first.
    const before = await this.prisma.calendarConnection.findUnique({ where: { membershipId: org.membershipId } });
    if (before) await this.dropGoogleSide(before).catch(() => undefined);

    const calendarId = await this.google.createCalendar(token, CALENDAR_NAME, tz);
    const data = { googleEmail: email, calendarId, refreshTokenEnc: this.encrypt(refreshToken), revokedAt: null, lastError: null, lastSyncedAt: null };
    await this.prisma.$transaction(async (tx) => {
      await tx.calendarEntry.deleteMany({ where: { membershipId: org.membershipId } });
      await tx.calendarConnection.upsert({
        where: { membershipId: org.membershipId },
        update: data,
        create: { ...data, organizationId: org.organizationId, membershipId: org.membershipId },
      });
      await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CALENDAR_CONNECTED', entityType: 'membership', entityId: org.membershipId, after: { googleEmail: email } }, tx);
    });
    await this.sync(org.membershipId);
    return this.view(org);
  }

  /** Removes the RYDO calendar from Google, takes back RYDO's access, and forgets the link. */
  async disconnect(auth: AuthContext, org: OrgContext) {
    const c = await this.prisma.calendarConnection.findUnique({ where: { membershipId: org.membershipId } });
    if (!c) return this.view(org);
    await this.dropGoogleSide(c).catch((e) => this.log.warn(`Could not remove the Google calendar: ${(e as Error).message}`));
    await this.prisma.$transaction(async (tx) => {
      await tx.calendarEntry.deleteMany({ where: { membershipId: org.membershipId } });
      await tx.calendarConnection.delete({ where: { id: c.id } });
      await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'CALENDAR_DISCONNECTED', entityType: 'membership', entityId: org.membershipId }, tx);
    });
    return this.view(org);
  }

  private async dropGoogleSide(c: { refreshTokenEnc: string; calendarId: string; revokedAt: Date | null }) {
    if (c.revokedAt) return;
    const refresh = this.decrypt(c.refreshTokenEnc);
    try {
      const token = await this.google.accessToken(refresh);
      await this.google.deleteCalendar(token, c.calendarId);
    } finally {
      await this.google.revoke(refresh);
    }
  }

  async updateSettings(org: OrgContext, b: CalendarSettings) {
    const c = await this.prisma.calendarConnection.findUnique({ where: { membershipId: org.membershipId } });
    if (!c) throw notConnected();
    await this.prisma.calendarConnection.update({ where: { id: c.id }, data: b });
    // A new reminder or colour changes every event; the sync sees the change and updates them.
    if (b.conflictPriority && b.conflictPriority !== 'ASK') {
      // Open clashes follow the new rule at once.
      await this.prisma.calendarEntry.updateMany({ where: { membershipId: org.membershipId, conflict: 'PENDING' }, data: { conflict: b.conflictPriority === 'RIDE' ? 'RIDE_FIRST' : 'EVENT_FIRST' } });
    }
    await this.sync(org.membershipId);
    return this.view(org);
  }

  // ---- per-ride choices ----------------------------------------------------------------------------------------

  /** The ride must be this person's: a seat they booked, or a ride they drive, in this company. Otherwise it does not exist. */
  private async ownRide(org: OrgContext, rideId: string): Promise<Role> {
    const ride = await this.prisma.ride.findFirst({ where: { id: rideId, organizationId: org.organizationId }, select: { driverMembershipId: true } });
    if (ride?.driverMembershipId === org.membershipId) return 'DRIVER';
    if (ride && (await this.prisma.booking.findFirst({ where: { rideId, riderMembershipId: org.membershipId }, select: { id: true } }))) return 'RIDER';
    throw new AppError('NOT_FOUND', 'Ride not found.', HttpStatus.NOT_FOUND);
  }

  /** The "In calendar" switch on one ride. Switching it on means the ride comes first if it clashes. */
  async setIncluded(org: OrgContext, rideId: string, included: boolean) {
    if (!(await this.prisma.calendarConnection.findUnique({ where: { membershipId: org.membershipId }, select: { id: true } }))) throw notConnected();
    const role = await this.ownRide(org, rideId);
    const existing = await this.prisma.calendarEntry.findUnique({ where: { membershipId_rideId: { membershipId: org.membershipId, rideId } } });
    const conflict: CalendarConflict | undefined = included && existing && existing.conflict !== 'NONE' ? 'RIDE_FIRST' : undefined;
    await this.prisma.calendarEntry.upsert({
      where: { membershipId_rideId: { membershipId: org.membershipId, rideId } },
      update: { included, ...(conflict ? { conflict } : {}) },
      create: { organizationId: org.organizationId, membershipId: org.membershipId, rideId, role, included },
    });
    await this.sync(org.membershipId);
    return this.view(org);
  }

  /** The person's choice for one clash: their ride first (add it) or their own event first (leave it out). */
  async resolve(org: OrgContext, rideId: string, b: CalendarResolve) {
    if (!(await this.prisma.calendarConnection.findUnique({ where: { membershipId: org.membershipId }, select: { id: true } }))) throw notConnected();
    await this.ownRide(org, rideId);
    const e = await this.prisma.calendarEntry.findUnique({ where: { membershipId_rideId: { membershipId: org.membershipId, rideId } } });
    if (!e || e.conflict === 'NONE') throw new AppError('CONFLICT', 'This ride has no clash to decide.', HttpStatus.CONFLICT);
    await this.prisma.calendarEntry.update({ where: { id: e.id }, data: { conflict: b.priority === 'RIDE' ? 'RIDE_FIRST' : 'EVENT_FIRST', included: true } });
    await this.sync(org.membershipId);
    return this.view(org);
  }

  // ---- what should be in the calendar --------------------------------------------------------------------------

  private async wanted(membershipId: string, now = new Date()): Promise<Wanted[]> {
    const from = new Date(now.getTime() - GRACE_MS);
    const to = new Date(now.getTime() + AHEAD_DAYS * 86_400_000);
    const [seats, driving] = await Promise.all([
      this.prisma.booking.findMany({
        where: { riderMembershipId: membershipId, status: { in: ['CONFIRMED', 'BOARDED'] }, ride: { departAt: { gte: from, lte: to }, status: { in: ['SCHEDULED', 'FULL', 'IN_PROGRESS'] } } },
        select: { pickupLabel: true, ride: { select: { id: true, departAt: true, durationSeconds: true, originLabel: true, destinationLabel: true, driverMembershipId: true } } },
      }),
      this.prisma.ride.findMany({
        where: { driverMembershipId: membershipId, departAt: { gte: from, lte: to }, status: { in: ['SCHEDULED', 'FULL', 'IN_PROGRESS'] } },
        select: { id: true, departAt: true, durationSeconds: true, originLabel: true, destinationLabel: true, seatsBooked: true, seatsTotal: true },
      }),
    ]);
    const drivers = await this.prisma.membership.findMany({ where: { id: { in: [...new Set(seats.map((s) => s.ride.driverMembershipId))] } }, select: { id: true, user: { select: { name: true } } } });
    const driverName = new Map(drivers.map((d) => [d.id, d.user.name ?? 'your driver']));
    const end = (start: Date, secs: number | null) => new Date(start.getTime() + (secs ? secs * 1000 : DEFAULT_RIDE_MS));

    return [
      ...seats.map((s) => ({
        rideId: s.ride.id,
        role: 'RIDER' as const,
        start: s.ride.departAt,
        end: end(s.ride.departAt, s.ride.durationSeconds),
        summary: `RYDO: ride with ${driverName.get(s.ride.driverMembershipId)}`,
        location: s.pickupLabel,
        // No PIN here: it is told to the driver only inside the car.
        description: `Meet at ${s.pickupLabel}.\n${s.ride.originLabel} → ${s.ride.destinationLabel}.\nYour PIN and the live car are in RYDO: ${this.webLink('/trips')}`,
      })),
      ...driving.map((r) => ({
        rideId: r.id,
        role: 'DRIVER' as const,
        start: r.departAt,
        end: end(r.departAt, r.durationSeconds),
        summary: `RYDO: you drive ${r.originLabel} → ${r.destinationLabel}`,
        location: r.originLabel,
        description: `${r.seatsBooked} of ${r.seatsTotal} seats booked.\nOpen the ride in RYDO: ${this.webLink(`/drive/rides/${r.id}`)}`,
      })),
    ];
  }

  // ---- sync ----------------------------------------------------------------------------------------------------

  /** Brings one person's RYDO calendar up to date. Calls Google only when something changed. */
  async sync(membershipId: string) {
    const c = await this.prisma.calendarConnection.findUnique({ where: { membershipId } });
    if (!c || c.revokedAt || !this.google.available()) return { changed: 0 };
    const [wanted, entries, tz] = await Promise.all([this.wanted(membershipId), this.prisma.calendarEntry.findMany({ where: { membershipId } }), this.timeZone(c.organizationId)]);
    const byRide = new Map(entries.map((e) => [e.rideId, e]));
    const wantedIds = new Set(wanted.map((w) => w.rideId));

    // Google is asked for an access token only once, and only if there is something to write.
    let token: string | null = null;
    const tokenNow = async () => (token ??= await this.google.accessToken(this.decrypt(c.refreshTokenEnc)));
    let changed = 0;

    try {
      for (const w of wanted) {
        const e = byRide.get(w.rideId);
        const input: CalendarEventInput = { ...w, timeZone: tz, reminderMinutes: c.reminderMinutes, colorId: c.colorId };
        const hash = createHash('sha1').update(JSON.stringify([w.summary, w.description, w.location, w.start, w.end, c.reminderMinutes, c.colorId])).digest('hex');
        const included = e ? e.included : c.autoAdd;
        let conflict: CalendarConflict = e?.conflict ?? 'NONE';
        let busy: BusyTime[] = (e?.busy as unknown as BusyTime[]) ?? [];

        // A ride that is new to the calendar is checked against the person's own calendar first.
        if (included && !e?.googleEventId && conflict === 'NONE') {
          busy = await this.google.busy(await tokenNow(), w.start, w.end, tz);
          if (busy.length) conflict = c.conflictPriority === 'RIDE' ? 'RIDE_FIRST' : c.conflictPriority === 'EVENT' ? 'EVENT_FIRST' : 'PENDING';
        }
        const show = included && (conflict === 'NONE' || conflict === 'RIDE_FIRST');

        let eventId = e?.googleEventId ?? null;
        let syncedHash = e?.syncedHash ?? null;
        if (show && (!eventId || syncedHash !== hash)) {
          eventId = await this.google.putEvent(await tokenNow(), c.calendarId, eventId, input);
          syncedHash = hash;
          changed++;
        } else if (!show && eventId) {
          await this.google.deleteEvent(await tokenNow(), c.calendarId, eventId);
          eventId = null;
          syncedHash = null;
          changed++;
        }

        const row = { included, googleEventId: eventId, syncedHash, conflict, busy: busy as unknown as Prisma.InputJsonValue };
        if (!e) await this.prisma.calendarEntry.create({ data: { ...row, organizationId: c.organizationId, membershipId, rideId: w.rideId, role: w.role } });
        else if (e.included !== row.included || e.googleEventId !== row.googleEventId || e.syncedHash !== row.syncedHash || e.conflict !== row.conflict || JSON.stringify(e.busy) !== JSON.stringify(busy)) {
          await this.prisma.calendarEntry.update({ where: { id: e.id }, data: row });
        }
      }

      // Rides that are gone: a cancelled ride or seat leaves the calendar; a finished ride stays there as history.
      const gone = entries.filter((e) => !wantedIds.has(e.rideId));
      if (gone.length) {
        const rides = await this.prisma.ride.findMany({ where: { id: { in: gone.map((g) => g.rideId) } }, select: { id: true, departAt: true } });
        const past = new Set(rides.filter((r) => r.departAt.getTime() < Date.now() - GRACE_MS).map((r) => r.id));
        for (const g of gone) {
          if (g.googleEventId && !past.has(g.rideId)) {
            await this.google.deleteEvent(await tokenNow(), c.calendarId, g.googleEventId);
            changed++;
          }
        }
        await this.prisma.calendarEntry.deleteMany({ where: { id: { in: gone.map((g) => g.id) } } });
      }
      await this.prisma.calendarConnection.update({ where: { id: c.id }, data: { lastSyncedAt: new Date(), lastError: null } });
    } catch (err) {
      if (err instanceof CalendarAccessRevoked) {
        await this.prisma.calendarConnection.update({ where: { id: c.id }, data: { revokedAt: new Date(), lastError: 'Google access was taken back. Connect again.' } });
        return { changed };
      }
      await this.prisma.calendarConnection.update({ where: { id: c.id }, data: { lastError: 'Google Calendar could not be reached. We will try again.' } });
      throw err;
    }
    return { changed };
  }

  /** Every 10 minutes: every working connection. One person's problem never stops the others. */
  async syncAll() {
    const all = await this.prisma.calendarConnection.findMany({ where: { revokedAt: null }, select: { membershipId: true } });
    let changed = 0;
    for (const c of all) changed += (await this.sync(c.membershipId).catch((e) => (this.log.warn(`Sync failed: ${(e as Error).message}`), { changed: 0 }))).changed;
    return { people: all.length, changed };
  }

  /** Sync now from the settings page. Errors show on the page instead of failing the request. */
  async syncNow(org: OrgContext) {
    if (!(await this.prisma.calendarConnection.findUnique({ where: { membershipId: org.membershipId }, select: { id: true } }))) throw notConnected();
    await this.sync(org.membershipId).catch(() => undefined);
    return this.view(org);
  }

  // ---- what the person sees ------------------------------------------------------------------------------------

  async view(org: OrgContext): Promise<CalendarView> {
    const available = this.google.available();
    const c = await this.prisma.calendarConnection.findUnique({ where: { membershipId: org.membershipId } });
    const base: CalendarView = {
      available,
      connected: !!c && !c.revokedAt,
      needsReconnect: !!c?.revokedAt,
      googleEmail: c?.googleEmail ?? null,
      autoAdd: c?.autoAdd ?? true,
      reminderMinutes: c?.reminderMinutes ?? CALENDAR_REMINDER_DEFAULT,
      colorId: c?.colorId ?? '7',
      conflictPriority: c?.conflictPriority ?? 'ASK',
      lastSyncedAt: c?.lastSyncedAt?.toISOString() ?? null,
      lastError: c?.lastError ?? null,
      rides: [],
    };
    if (!c) return base;

    const [wanted, entries] = await Promise.all([this.wanted(org.membershipId), this.prisma.calendarEntry.findMany({ where: { membershipId: org.membershipId } })]);
    const byRide = new Map(entries.map((e) => [e.rideId, e]));
    base.rides = wanted
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .map((w): CalendarRideView => {
        const e = byRide.get(w.rideId);
        const included = e ? e.included : c.autoAdd;
        const state: CalendarRideState = !e ? (included ? 'WAITING' : 'OFF') : !e.included ? 'OFF' : e.conflict === 'PENDING' ? 'CLASH' : e.conflict === 'EVENT_FIRST' ? 'EVENT_FIRST' : e.googleEventId ? 'IN_CALENDAR' : 'WAITING';
        return {
          rideId: w.rideId,
          role: w.role,
          state,
          included,
          departAt: w.start.toISOString(),
          endsAt: w.end.toISOString(),
          title: w.summary.replace(/^RYDO: /, ''),
          busy: (e?.busy as unknown as BusyTime[]) ?? [],
          decision: e?.conflict === 'RIDE_FIRST' || e?.conflict === 'EVENT_FIRST' ? e.conflict : null,
        };
      });
    return base;
  }
}
