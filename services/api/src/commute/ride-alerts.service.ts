import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RIDE_ALERT_DAYS_AHEAD, RIDE_ALERTS_MAX, type RideAlertInput, type RideAlertView, type RideMatch } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/app-error';
import { NotificationsService } from '../notifications/notifications.service';
import { MatchingService } from '../rides/matching.service';
import { JOB_QUEUE, JobQueue } from '../adapters/job-queue';

type Org = { organizationId: string; membershipId: string };
const TZ = 'Asia/Kolkata';
/** How many announced ride ids an alert remembers. */
const REMEMBER = 200;

/** The next `n` days in India as { date: YYYY-MM-DD, dow: 1 (Mon) … 7 (Sun) }. */
function nextDays(n: number, now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  const dows: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return Array.from({ length: n }, (_, i) => {
    const parts = fmt.formatToParts(new Date(now.getTime() + i * 86_400_000));
    const p = (t: string) => parts.find((x) => x.type === t)!.value;
    return { date: `${p('year')}-${p('month')}-${p('day')}`, dow: dows[p('weekday')] };
  });
}

/**
 * Ride alerts: "tell me when a new ride matches my route". Unlike the waitlist (one date, books a seat), an alert stands on
 * chosen weekdays and only notifies. Checked shortly after a driver publishes or changes a ride, and nightly after rides are
 * generated. Matching is the strict search (direct matches only), so an alert never announces a ride that does not fit.
 */
@Injectable()
export class RideAlertsService {
  private readonly log = new Logger('RideAlerts');

  constructor(
    private readonly prisma: PrismaService,
    private readonly matching: MatchingService,
    private readonly notify: NotificationsService,
    @Inject(JOB_QUEUE) private readonly jobs: JobQueue,
  ) {}

  private view(a: { id: string; criteria: Prisma.JsonValue; active: boolean; lastNotifiedAt: Date | null; createdAt: Date }): RideAlertView {
    return { id: a.id, criteria: a.criteria as unknown as RideAlertInput, active: a.active, lastNotifiedAt: a.lastNotifiedAt?.toISOString() ?? null, createdAt: a.createdAt.toISOString() };
  }

  async list(org: Org) {
    const rows = await this.prisma.rideAlert.findMany({ where: { riderMembershipId: org.membershipId, active: true }, orderBy: { createdAt: 'desc' } });
    return rows.map((a) => this.view(a));
  }

  /** Rides that match now are taken as already known (the person just saw them in the search), so only new ones are announced. */
  async create(org: Org, b: RideAlertInput) {
    const count = await this.prisma.rideAlert.count({ where: { riderMembershipId: org.membershipId, active: true } });
    if (count >= RIDE_ALERTS_MAX) throw new AppError('CONFLICT', `You can keep up to ${RIDE_ALERTS_MAX} ride alerts. Remove one first.`, 409);
    const known = await this.matches(org, b);
    const a = await this.prisma.rideAlert.create({
      data: { organizationId: org.organizationId, riderMembershipId: org.membershipId, criteria: b as unknown as Prisma.InputJsonValue, notifiedRideIds: known.map((m) => m.rideId).slice(-REMEMBER) },
    });
    return { ...this.view(a), matchingNow: known.length };
  }

  async remove(org: Org, id: string) {
    const r = await this.prisma.rideAlert.updateMany({ where: { id, riderMembershipId: org.membershipId, active: true }, data: { active: false } });
    if (!r.count) throw new AppError('NOT_FOUND', 'Ride alert not found.', 404);
  }

  /** Run the check soon, once, however many rides were just published (a burst of publishes runs it one time). */
  async queue() {
    await this.jobs.send('alerts.check', {}, { singletonKey: 'alerts.check', startAfterSeconds: 15 }).catch((e) => this.log.warn(`queue: ${(e as Error).message}`));
  }

  /** Matching rides for an alert on its weekdays in the next week (strict search, one query per matching day). */
  private async matches(org: Org, c: RideAlertInput): Promise<RideMatch[]> {
    const days = nextDays(RIDE_ALERT_DAYS_AHEAD).filter((d) => c.daysOfWeek.includes(d.dow));
    const found = await Promise.all(
      days.map((d) => this.matching.search(org, { pickup: c.pickup, drop: c.drop, date: d.date, fromTime: c.fromTime, toTime: c.toTime, seats: 1, vehicleType: c.vehicleType, womenOnly: c.womenOnly })),
    );
    const seen = new Set<string>();
    return found.flat().filter((m) => !seen.has(m.rideId) && !!seen.add(m.rideId));
  }

  /** Checks every active alert (or the given ones). Returns how many people were told about new rides. */
  async check(opts: { alertIds?: string[] } = {}) {
    const alerts = await this.prisma.rideAlert.findMany({
      where: { active: true, ...(opts.alertIds ? { id: { in: opts.alertIds } } : {}) },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    // Only people still active in their company are told.
    const active = new Set((await this.prisma.membership.findMany({ where: { id: { in: alerts.map((a) => a.riderMembershipId) }, status: 'ACTIVE' }, select: { id: true } })).map((m) => m.id));
    let told = 0;
    for (const a of alerts) {
      if (!active.has(a.riderMembershipId)) continue;
      const c = a.criteria as unknown as RideAlertInput;
      try {
        const known = new Set(a.notifiedRideIds);
        const fresh = (await this.matches({ organizationId: a.organizationId, membershipId: a.riderMembershipId }, c)).filter((m) => !known.has(m.rideId));
        if (!fresh.length) continue;
        fresh.sort((x, y) => x.departAt.localeCompare(y.departAt));
        const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: TZ }).format(new Date(iso));
        const first = fresh[0];
        const date = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(first.pickupEta));
        const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(first.pickupEta));
        const link = `/ride?${new URLSearchParams({ pLat: String(c.pickup.lat), pLng: String(c.pickup.lng), pLabel: c.pickup.label, dLat: String(c.drop.lat), dLng: String(c.drop.lng), dLabel: c.drop.label, time, date })}`;
        await this.notify.notifyMembership(a.riderMembershipId, {
          type: 'RIDE_ALERT',
          title: fresh.length === 1 ? `New ride on your route: ${c.pickup.label} → ${c.drop.label}` : `${fresh.length} new rides on your route: ${c.pickup.label} → ${c.drop.label}`,
          body: fresh.slice(0, 3).map((m) => `${m.driver.name}, ${when(m.pickupEta)}`).join('\n') + (fresh.length > 3 ? `\nand ${fresh.length - 3} more` : ''),
          data: { link, rideId: first.rideId },
        });
        await this.prisma.rideAlert.update({ where: { id: a.id }, data: { notifiedRideIds: [...a.notifiedRideIds, ...fresh.map((m) => m.rideId)].slice(-REMEMBER), lastNotifiedAt: new Date() } });
        told++;
      } catch (e) {
        this.log.warn(`alert ${a.id}: ${(e as Error).message}`);
      }
    }
    return told;
  }
}
