import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, HOME, OFFICE, tomorrow, World } from './world';

/**
 * Cancelling around a trip that has started: a rider who never got in can still cancel, a driver can cancel a started
 * trip with nobody on board, and stopping a ride plan cancels its rides properly (bookings end, riders are told).
 */
describe('Cancelling rides and bookings', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const startRide = (rideId: string) => prisma.$executeRawUnsafe(`UPDATE rides SET status = 'IN_PROGRESS', started_at = now(), depart_at = now() - interval '30 minutes' WHERE id = '${rideId}'`);
  const booking = (rideId: string, key: string) => prisma.booking.findFirstOrThrow({ where: { rideId, riderMembershipId: w.ms[key] } });

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'cxl');
  });
  afterAll(() => app.close());

  it('a rider who has not got in can cancel after the trip started (it counts as late)', async () => {
    await startRide(w.rideId);
    const res = await api(app).post(`/api/v1/bookings/${w.bookings.priya}/cancel`).set(w.as('priya')).send({}).expect(200);
    expect(res.body.data.late).toBe(true);
    expect((await booking(w.rideId, 'priya')).status).toBe('CANCELLED_BY_RIDER');
  });

  it('the driver can cancel a started trip while nobody is on board; the other rider is told', async () => {
    const before = await prisma.notification.count({ where: { userId: w.users.arjun, type: 'RIDE_CANCELLED' } });
    await api(app).post(`/api/v1/rides/${w.rideId}/cancel`).set(w.as('driver')).send({ reason: 'Car trouble' }).expect(200);
    expect((await booking(w.rideId, 'arjun')).status).toBe('CANCELLED_BY_DRIVER');
    expect(await prisma.notification.count({ where: { userId: w.users.arjun, type: 'RIDE_CANCELLED' } })).toBe(before + 1);
    // a booking on a ride the driver already cancelled is closed, with nothing more to cancel
    await api(app).post(`/api/v1/bookings/${w.bookings.arjun}/cancel`).set(w.as('arjun')).send({}).expect(409);
  });

  it('a trip with a rider on board cannot be cancelled, and a finished ride cannot be cancelled by the rider', async () => {
    const [r] = await prisma.$queryRawUnsafe<{ id: string }[]>(`
      INSERT INTO rides (id, organization_id, driver_membership_id, vehicle_id, direction, origin_label, origin, destination_label, destination, route_line,
        distance_meters, duration_seconds, depart_at, started_at, seats_total, seats_booked, women_only, status, created_at, updated_at)
      SELECT gen_random_uuid(), organization_id, driver_membership_id, vehicle_id, direction, origin_label, origin, destination_label, destination, route_line,
        distance_meters, duration_seconds, now() - interval '10 minutes', now(), 3, 1, false, 'IN_PROGRESS', now(), now() FROM rides WHERE id = '${w.rideId}' RETURNING id`);
    const [rq] = await prisma.$queryRawUnsafe<{ id: string }[]>(`
      INSERT INTO ride_requests (id, organization_id, ride_id, rider_membership_id, seats, pickup_label, pickup, drop_label, drop, auto_rematch, status, expires_at, created_at)
      SELECT gen_random_uuid(), organization_id, '${r.id}', '${w.ms.kiran}', 1, 'Stop', pickup, 'Office', drop, false, 'ACCEPTED', now(), now() FROM ride_requests WHERE ride_id = '${w.rideId}' LIMIT 1 RETURNING id`);
    const [b] = await prisma.$queryRawUnsafe<{ id: string }[]>(`
      INSERT INTO bookings (id, organization_id, ride_id, request_id, rider_membership_id, seats, pickup_label, pickup, drop_label, drop, pin, status, created_at, updated_at)
      SELECT gen_random_uuid(), organization_id, '${r.id}', '${rq.id}', '${w.ms.kiran}', 1, 'Stop', pickup, 'Office', drop, '5555', 'BOARDED', now(), now() FROM bookings WHERE ride_id = '${w.rideId}' LIMIT 1 RETURNING id`);
    const res = await api(app).post(`/api/v1/rides/${r.id}/cancel`).set(w.as('driver')).send({}).expect(409);
    expect(res.body.error.message).toMatch(/on board/);
    await prisma.$executeRawUnsafe(`UPDATE rides SET status = 'COMPLETED' WHERE id = '${r.id}'`);
    await prisma.$executeRawUnsafe(`UPDATE bookings SET status = 'CONFIRMED' WHERE id = '${b.id}'`);
    expect((await api(app).post(`/api/v1/bookings/${b.id}/cancel`).set(w.as('kiran')).send({}).expect(409)).body.error.message).toMatch(/already over/);
  });

  it('stopping a ride plan cancels its rides the normal way: bookings end and riders are told, even on a started empty trip', async () => {
    const plan = (await api(app).post('/api/v1/ride-plans').set(w.as('driver')).send({
      vehicleId: w.vehicleId, origin: { label: 'Home', ...HOME }, destination: { label: 'Office', ...OFFICE },
      departTime: '08:30', daysOfWeek: [], oneOffDate: tomorrow, seats: 2,
    }).expect(201)).body.data;
    const ride = await prisma.ride.findFirstOrThrow({ where: { ridePlanId: plan.id } });
    const req = (await api(app).post(`/api/v1/rides/${ride.id}/requests`).set(w.as('stranger')).send({ pickup: { label: 'Home', ...HOME }, drop: { label: 'Office', ...OFFICE }, seats: 1 }).expect(201)).body.data;
    await api(app).post(`/api/v1/requests/${req.id}/accept`).set(w.as('driver')).expect(200);
    await startRide(ride.id); // the driver pressed Start, but nobody got in

    const res = (await api(app).delete(`/api/v1/ride-plans/${plan.id}`).set(w.as('driver')).expect(200)).body.data;
    expect(res).toMatchObject({ cancelledRides: 1, keptRunning: 0 });
    expect((await prisma.ride.findUniqueOrThrow({ where: { id: ride.id } })).status).toBe('CANCELLED');
    expect((await booking(ride.id, 'stranger')).status).toBe('CANCELLED_BY_DRIVER');
    expect(await prisma.notification.count({ where: { userId: w.users.stranger, type: 'RIDE_CANCELLED' } })).toBe(1);
    // another company's driver cannot stop this plan
    await api(app).delete(`/api/v1/ride-plans/${plan.id}`).set(w.as('outsiderRider', w.other)).expect(404);
  });
});
