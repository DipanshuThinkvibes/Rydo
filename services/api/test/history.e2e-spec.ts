import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, HOME, MID, OFFICE, pt, World } from './world';

/**
 * Ride history: the rider's past bookings (GET /me/bookings/history) and the driver's past rides (GET /rides/driving/history).
 * The world's own ride (tomorrow, priya and arjun booked) is upcoming, so it must not show in either history.
 */
describe('Ride history', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  /** A ride by the world's driver `daysAgo` days ago, with an optional booking for priya. */
  async function pastRide(daysAgo: number, status: 'COMPLETED' | 'CANCELLED' | 'SCHEDULED', priya?: 'COMPLETED' | 'CANCELLED_BY_DRIVER') {
    const [r] = await prisma.$queryRawUnsafe<{ id: string }[]>(`
      INSERT INTO rides (id, organization_id, driver_membership_id, vehicle_id, direction, origin_label, origin, destination_label, destination, route_line,
        distance_meters, duration_seconds, depart_at, seats_total, seats_booked, women_only, status, created_at, updated_at)
      VALUES (gen_random_uuid(), '${w.org}', '${w.ms.driver}', '${w.vehicleId}', 'TO_OFFICE', 'Home', ${pt(HOME)}, 'Office', ${pt(OFFICE)},
        ST_GeogFromText('LINESTRING(${HOME.lng} ${HOME.lat}, ${MID.lng} ${MID.lat}, ${OFFICE.lng} ${OFFICE.lat})'),
        3500, 1200, now() - interval '${daysAgo} days', 3, ${priya ? 1 : 0}, false, '${status}', now(), now()) RETURNING id`);
    if (priya) {
      const [rq] = await prisma.$queryRawUnsafe<{ id: string }[]>(`
        INSERT INTO ride_requests (id, organization_id, ride_id, rider_membership_id, seats, pickup_label, pickup, drop_label, drop, auto_rematch, status, expires_at, created_at)
        VALUES (gen_random_uuid(), '${w.org}', '${r.id}', '${w.ms.priya}', 1, 'Stop', ${pt(MID)}, 'Office', ${pt(OFFICE)}, false, 'ACCEPTED', now(), now()) RETURNING id`);
      await prisma.$executeRawUnsafe(`
        INSERT INTO bookings (id, organization_id, ride_id, request_id, rider_membership_id, seats, pickup_label, pickup, drop_label, drop, pin, status, created_at, updated_at)
        VALUES (gen_random_uuid(), '${w.org}', '${r.id}', '${rq.id}', '${w.ms.priya}', 1, 'Stop', ${pt(MID)}, 'Office', ${pt(OFFICE)}, '4321', '${priya}', now(), now())`);
    }
    return r.id;
  }

  let done: string;
  let cancelled: string;
  let empty: string;

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'his');
    done = await pastRide(3, 'COMPLETED', 'COMPLETED');
    cancelled = await pastRide(2, 'CANCELLED', 'CANCELLED_BY_DRIVER');
    empty = await pastRide(1, 'SCHEDULED'); // a plan's ride that passed with nobody on it
  });
  afterAll(() => app.close());

  it('the driver sees rides that ran or had riders, newest first, without upcoming or empty ones', async () => {
    const res = (await api(app).get('/api/v1/rides/driving/history').set(w.as('driver')).expect(200)).body;
    expect(res.data.map((r: { id: string }) => r.id)).toEqual([cancelled, done]);
    expect(res.data[1]).toMatchObject({ status: 'COMPLETED', ridersCarried: 1, originLabel: 'Home', destinationLabel: 'Office' });
    expect(res.data.map((r: { id: string }) => r.id)).not.toContain(empty);
    expect(res.data.map((r: { id: string }) => r.id)).not.toContain(w.rideId);
    expect(res.meta.nextBefore).toBeNull();
  });

  it('pages with `before`', async () => {
    const older = (await api(app).get(`/api/v1/rides/driving/history?before=${encodeURIComponent(new Date(Date.now() - 2.5 * 86_400_000).toISOString())}`).set(w.as('driver')).expect(200)).body.data;
    expect(older.map((r: { id: string }) => r.id)).toEqual([done]);
    await api(app).get('/api/v1/rides/driving/history?before=yesterday').set(w.as('driver')).expect(400);
  });

  it('the rider sees past bookings with the driver and status, not the upcoming one', async () => {
    const res = (await api(app).get('/api/v1/me/bookings/history').set(w.as('priya')).expect(200)).body;
    expect(res.data.map((b: { ride: { id: string } }) => b.ride.id)).toEqual([cancelled, done]);
    expect(res.data[1]).toMatchObject({ status: 'COMPLETED', ride: { status: 'COMPLETED', driverName: 'driver person', ratedDriver: false } });
    expect(res.data[0].status).toBe('CANCELLED_BY_DRIVER');
    expect(res.data.some((b: { ride: { id: string } }) => b.ride.id === w.rideId)).toBe(false);
  });

  it('counts how many times: my completed, cancelled and no-show trips, and completed rides per driver', async () => {
    const meta = (await api(app).get('/api/v1/me/bookings/history').set(w.as('priya')).expect(200)).body.meta;
    expect(meta.totals).toEqual({ completed: 1, cancelled: 1, noShow: 0 });
    expect(meta.completedWithDriver).toEqual({ [w.ms.driver]: 1 });
    const drv = (await api(app).get('/api/v1/rides/driving/history').set(w.as('driver')).expect(200)).body.meta;
    expect(drv.totals).toEqual({ completed: 1, ridersCarried: 1 });
    // older pages do not count again
    expect((await api(app).get(`/api/v1/me/bookings/history?before=${encodeURIComponent(new Date().toISOString())}`).set(w.as('priya')).expect(200)).body.meta.totals).toBeNull();
    // someone with no trips, and another company, count nothing here
    expect((await api(app).get('/api/v1/me/bookings/history').set(w.as('kiran')).expect(200)).body.meta).toMatchObject({ totals: { completed: 0, cancelled: 0, noShow: 0 }, completedWithDriver: {} });
    expect((await api(app).get('/api/v1/rides/driving/history').set(w.as('outsiderRider', w.other)).expect(200)).body.meta.totals).toEqual({ completed: 0, ridersCarried: 0 });
  });

  it('only my own history, inside my company', async () => {
    expect((await api(app).get('/api/v1/me/bookings/history').set(w.as('kiran')).expect(200)).body.data).toHaveLength(0);
    expect((await api(app).get('/api/v1/rides/driving/history').set(w.as('priya')).expect(200)).body.data).toHaveLength(0);
    // another company's rider sees nothing of this company, and cannot ask as this company
    expect((await api(app).get('/api/v1/me/bookings/history').set(w.as('outsiderRider', w.other)).expect(200)).body.data).toHaveLength(0);
    await api(app).get('/api/v1/me/bookings/history').set(w.as('outsiderRider', w.org)).expect(403);
    await api(app).get('/api/v1/rides/driving/history').set(w.as('outsiderRider', w.org)).expect(403);
  });

  it('a past ride opens for its driver with riders (and their member id for chat)', async () => {
    const ride = (await api(app).get(`/api/v1/rides/${done}/manage`).set(w.as('driver')).expect(200)).body.data;
    expect(ride.riders).toEqual([expect.objectContaining({ membershipId: w.ms.priya, status: 'COMPLETED' })]);
    await api(app).get(`/api/v1/rides/${done}/manage`).set(w.as('priya')).expect(404);
  });
});
