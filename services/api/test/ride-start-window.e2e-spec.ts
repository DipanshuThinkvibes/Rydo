import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { RideStartWatchService } from '../src/rides/ride-start-watch.service';
import { buildWorld, World } from './world';

/**
 * Starting a ride: from 1 hour before the departure time to 2 hours after it. The driver gets a push to start when the
 * ride is due (and a last call an hour later); a ride not started 2 hours after departure is cancelled automatically.
 */
describe('Ride start window, reminders and automatic cancel', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;
  let watch: RideStartWatchService;

  const min = (n: number) => new Date(Date.now() + n * 60_000);
  const setRide = (departAt: Date, status: 'SCHEDULED' | 'IN_PROGRESS' = 'SCHEDULED') => prisma.ride.update({ where: { id: w.rideId }, data: { departAt, status, startedAt: null } });
  const start = (key = 'driver') => api(app).post(`/api/v1/rides/${w.rideId}/start`).set(w.as(key));
  const reminders = () => prisma.notification.findMany({ where: { userId: w.users.driver, type: 'START_RIDE_REMINDER' }, orderBy: { createdAt: 'asc' } });

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'stw');
    watch = app.get(RideStartWatchService);
  });
  afterAll(() => app.close());

  it('can start from 1 hour before departure, not earlier', async () => {
    await setRide(min(70));
    expect((await start().expect(409)).body.error.code).toBe('TOO_EARLY');
    await setRide(min(50));
    await start().expect(200);
    expect((await prisma.ride.findUniqueOrThrow({ where: { id: w.rideId } })).status).toBe('IN_PROGRESS');
  });

  it('can still start up to 2 hours late, not after', async () => {
    await setRide(min(-110));
    await start().expect(200);
    await setRide(min(-130));
    expect((await start().expect(409)).body.error.message).toMatch(/no longer be started/);
  });

  it('the driver gets one "time to start" push when the ride is due, and a last call an hour later', async () => {
    await setRide(min(-5));
    expect(await watch.run()).toMatchObject({ reminded: 1, cancelled: 0 });
    expect(await watch.run()).toMatchObject({ reminded: 0 }); // never twice
    await setRide(min(-65));
    await watch.run();
    const sent = await reminders();
    expect(sent.map((n) => (n.data as { stage: string }).stage)).toEqual(['DUE', 'LAST']);
    expect(sent[0]).toMatchObject({ title: 'Time to start your drive', data: { rideId: w.rideId } });
    expect(sent[1].body).toMatch(/cancelled automatically/);
    // A ride already under way gets no reminder.
    await setRide(min(-5), 'IN_PROGRESS');
    expect(await watch.run()).toMatchObject({ reminded: 0, cancelled: 0 });
  });

  it('a ride not started 2 hours after departure is cancelled, and its riders are told', async () => {
    await setRide(min(-125));
    expect(await watch.run()).toMatchObject({ cancelled: 1 });
    const ride = await prisma.ride.findUniqueOrThrow({ where: { id: w.rideId } });
    expect(ride.status).toBe('CANCELLED');
    expect(ride.cancelReason).toMatch(/Not started within 2 hours/);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: w.bookings.priya } })).status).toBe('CANCELLED_BY_DRIVER');
    const told = await prisma.notification.findFirstOrThrow({ where: { userId: w.users.priya, type: 'RIDE_CANCELLED' } });
    expect(told).toMatchObject({ title: 'Your ride was cancelled', data: { rideId: w.rideId } });
    expect(told.body).toMatch(/did not start the ride in time/);
  });

  it('rides from more than a day ago are left alone, and the driver cannot be reminded about other companies', async () => {
    await setRide(min(-26 * 60));
    expect(await watch.run()).toMatchObject({ reminded: 0, cancelled: 0 });
    expect((await prisma.ride.findUniqueOrThrow({ where: { id: w.rideId } })).status).toBe('SCHEDULED');
    // Another company's driver sees none of these reminders.
    expect(await prisma.notification.count({ where: { userId: w.users.outsider, type: 'START_RIDE_REMINDER' } })).toBe(0);
  });
});
