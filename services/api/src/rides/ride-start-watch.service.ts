import { Injectable, Logger } from '@nestjs/common';
import { RIDE_START_LATE_MIN } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { BookingService } from './booking.service';

/** Reminder pushed to the driver: at the departure time, and once more an hour later ("last chance"). */
export const START_REMINDER = 'START_RIDE_REMINDER';
const LAST_CALL_MIN = 60;

/**
 * Every few minutes (job `rides.start-watch`): drivers whose ride should have started get a push to start their drive,
 * and a ride still not started RIDE_START_LATE_MIN minutes after its departure time is cancelled automatically
 * (riders are told, as when a driver cancels late).
 */
@Injectable()
export class RideStartWatchService {
  private readonly log = new Logger('RideStartWatch');

  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotificationsService,
    private readonly booking: BookingService,
  ) {}

  async run(now = new Date()) {
    const lateLimit = new Date(now.getTime() - RIDE_START_LATE_MIN * 60_000);
    const select = { id: true, organizationId: true, driverMembershipId: true, departAt: true } as const;
    const [due, overdue] = await Promise.all([
      this.prisma.ride.findMany({ where: { status: { in: ['SCHEDULED', 'FULL'] }, departAt: { lte: now, gt: lateLimit } }, select }),
      // Only the last day: older never-started rides (from before this rule) are left alone, so nobody gets stale emails.
      this.prisma.ride.findMany({ where: { status: { in: ['SCHEDULED', 'FULL'] }, departAt: { lte: lateLimit, gt: new Date(now.getTime() - 86_400_000) } }, select }),
    ]);

    const drivers = new Map(
      (await this.prisma.membership.findMany({ where: { id: { in: [...new Set(due.map((r) => r.driverMembershipId))] } }, select: { id: true, userId: true } })).map((m) => [m.id, m.userId]),
    );

    let reminded = 0;
    for (const r of due) {
      const userId = drivers.get(r.driverMembershipId);
      if (!userId) continue;
      const minutesLate = (now.getTime() - r.departAt.getTime()) / 60_000;
      const stage = minutesLate >= LAST_CALL_MIN ? 'LAST' : 'DUE';
      const sent = await this.prisma.notification.findFirst({
        where: { userId, type: START_REMINDER, AND: [{ data: { path: ['rideId'], equals: r.id } }, { data: { path: ['stage'], equals: stage } }] },
        select: { id: true },
      });
      if (sent) continue;
      const left = Math.max(1, Math.round(RIDE_START_LATE_MIN - minutesLate));
      await this.notify.notifyMembership(r.driverMembershipId, {
        type: START_REMINDER,
        title: stage === 'DUE' ? 'Time to start your drive' : 'Start your drive now',
        body:
          stage === 'DUE'
            ? 'Your ride is due to leave. Open RYDO and tap Start trip so your riders can follow you.'
            : `Your ride has not started yet. If it is not started in the next ${left} minutes, it is cancelled automatically.`,
        data: { rideId: r.id, stage },
      });
      reminded++;
    }

    let cancelled = 0;
    for (const r of overdue) {
      try {
        await this.booking.cancelRide({ organizationId: r.organizationId, membershipId: r.driverMembershipId }, r.id, null, `Not started within ${RIDE_START_LATE_MIN / 60} hours of the departure time`, { auto: true });
        cancelled++;
      } catch (e) {
        this.log.warn(`auto-cancel ${r.id}: ${(e as Error).message}`);
      }
    }
    return { reminded, cancelled };
  }
}
