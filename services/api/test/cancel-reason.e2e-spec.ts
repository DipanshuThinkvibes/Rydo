import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/** Cancelling with a reason: picked from the list, or typed for "Something else". Stored and passed to the other person. */
describe('Cancel reasons', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const cancelSeat = (bookingId: string, body: object, key: string, as?: string) => api(app).post(`/api/v1/bookings/${bookingId}/cancel`).set(w.as(key, as)).send(body);

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'cxr');
  });
  afterAll(() => app.close());

  it('refuses an unknown reason, and "Something else" without words', async () => {
    await cancelSeat(w.bookings.priya, { reasonCode: 'BORED' }, 'priya').expect(400);
    const res = await cancelSeat(w.bookings.priya, { reasonCode: 'OTHER' }, 'priya').expect(400);
    expect(res.body.error.fields.reason).toBeDefined();
    await cancelSeat(w.bookings.priya, { reasonCode: 'PLANS_CHANGED' }, 'outsiderRider', w.other).expect(404); // another company
  });

  it('a rider cancels with a reason from the list: it is stored, and the driver is told why', async () => {
    await cancelSeat(w.bookings.priya, { reasonCode: 'FOUND_OTHER_RIDE' }, 'priya').expect(200);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: w.bookings.priya } })).cancelReason).toBe('I found another ride');
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: w.users.driver, type: 'BOOKING_CANCELLED' }, orderBy: { createdAt: 'desc' } });
    expect(n.body).toMatch(/^Reason: I found another ride\./);
  });

  it('a rider cancels with a typed reason ("Something else")', async () => {
    await cancelSeat(w.bookings.arjun, { reasonCode: 'OTHER', reason: 'Meeting moved to the afternoon' }, 'arjun').expect(200);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: w.bookings.arjun } })).cancelReason).toBe('Meeting moved to the afternoon');
  });

  it('a driver cancels a ride with a reason: stored on the ride, and booked riders are told why', async () => {
    const stranger = await prisma.booking.findFirst({ where: { rideId: w.rideId, status: 'CONFIRMED' } });
    await api(app).post(`/api/v1/rides/${w.rideId}/cancel`).set(w.as('driver')).send({ reasonCode: 'VEHICLE_PROBLEM' }).expect(200);
    expect((await prisma.ride.findUniqueOrThrow({ where: { id: w.rideId } })).cancelReason).toBe('Problem with my vehicle');
    if (stranger) {
      const rider = await prisma.membership.findUniqueOrThrow({ where: { id: stranger.riderMembershipId } });
      const n = await prisma.notification.findFirstOrThrow({ where: { userId: rider.userId, type: 'RIDE_CANCELLED' } });
      expect(n.body).toMatch(/Reason: Problem with my vehicle\./);
    }
  });
});
