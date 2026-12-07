import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, HOME, OFFICE, tomorrow, World } from './world';

/**
 * Editing a posted ride (GET/PATCH /ride-plans/:id): times, seats, women-only, return trip; upcoming rides follow,
 * and booked riders are told about a new time only when the driver says so.
 */
describe('Editing a posted ride', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;
  let planId: string;
  let outId: string;

  const view = async () => (await api(app).get(`/api/v1/ride-plans/${planId}`).set(w.as('driver')).expect(200)).body.data;
  const patch = (body: object) => api(app).patch(`/api/v1/ride-plans/${planId}`).set(w.as('driver')).send(body);
  const localTime = async (rideId: string) => (await prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT to_char(depart_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') AS t FROM rides WHERE id = '${rideId}'`))[0].t;
  const changed = () => prisma.notification.count({ where: { userId: w.users.stranger, type: 'RIDE_CHANGED' } });

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'ped');
    planId = (await api(app).post('/api/v1/ride-plans').set(w.as('driver')).send({
      vehicleId: w.vehicleId, origin: { label: 'Home', ...HOME }, destination: { label: 'Office', ...OFFICE },
      departTime: '08:30', returnTime: '18:30', daysOfWeek: [], oneOffDate: tomorrow, seats: 3,
    }).expect(201)).body.data.id;
    const out = await prisma.ride.findFirstOrThrow({ where: { ridePlanId: planId }, orderBy: { departAt: 'asc' } });
    outId = out.id;
    const req = (await api(app).post(`/api/v1/rides/${outId}/requests`).set(w.as('stranger')).send({ pickup: { label: 'Home', ...HOME }, drop: { label: 'Office', ...OFFICE }, seats: 1 }).expect(201)).body.data;
    await api(app).post(`/api/v1/requests/${req.id}/accept`).set(w.as('driver')).expect(200);
  });
  afterAll(() => app.close());

  it('shows the posted ride with its upcoming rides and booked riders; "mine" still lists plans', async () => {
    const v = await view();
    expect(v).toMatchObject({ departTime: '08:30', returnTime: '18:30', seats: 3, bookedRiders: 1, vehicle: { id: w.vehicleId, seatCapacity: 3 } });
    expect(v.rides.map((r: { leg: string }) => r.leg)).toEqual(['OUT', 'RETURN']);
    expect(v.rides[0]).toMatchObject({ id: outId, riders: 1, seatsBooked: 1 });
    await api(app).get('/api/v1/ride-plans/mine').set(w.as('driver')).expect(200);
  });

  it('a new leave time moves the upcoming rides; riders are not told when the driver says no', async () => {
    const res = (await patch({ departTime: '09:15', notifyRiders: false }).expect(200)).body.data;
    expect(res).toMatchObject({ movedRides: 1, notified: 0 });
    expect(await localTime(outId)).toBe('09:15');
    expect(await changed()).toBe(0);
  });

  it('when the driver says yes, booked riders get a notification with the new time', async () => {
    const res = (await patch({ departTime: '09:30', notifyRiders: true }).expect(200)).body.data;
    expect(res).toMatchObject({ movedRides: 1, notified: 1 });
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: w.users.stranger, type: 'RIDE_CHANGED' } });
    expect(n.body).toMatch(/now leaves at 9:30 am \(was 9:15 am\)/i);
    expect((await view()).departTime).toBe('09:30');
  });

  it('seats: not below what is booked, not above the vehicle', async () => {
    await patch({ seats: 0 }).expect(400);
    expect((await patch({ seats: 4 }).expect(400)).body.error.fields.seats).toBeDefined();
    await patch({ seats: 2 }).expect(200);
    expect((await prisma.ride.findUniqueOrThrow({ where: { id: outId } })).seatsTotal).toBe(2);
  });

  it('the return trip can be removed (its rides are cancelled) and added again; it must be after the leave time', async () => {
    expect((await patch({ returnTime: '08:00' }).expect(400)).body.error.fields.returnTime).toBeDefined();
    const off = (await patch({ returnTime: null }).expect(200)).body.data;
    expect(off.cancelledReturns).toBe(1);
    expect((await view()).rides.map((r: { leg: string }) => r.leg)).toEqual(['OUT']);
    const on = (await patch({ returnTime: '19:00' }).expect(200)).body.data;
    expect(on.ridesCreated).toBe(1);
    expect((await view()).rides.map((r: { leg: string }) => r.leg)).toEqual(['OUT', 'RETURN']);
  });

  it('women-only cannot be switched on while men are booked; others cannot see or edit the plan', async () => {
    expect((await patch({ womenOnly: true }).expect(400)).body.error.fields.womenOnly).toBeDefined();
    await api(app).get(`/api/v1/ride-plans/${planId}`).set(w.as('priya')).expect(404);
    await api(app).patch(`/api/v1/ride-plans/${planId}`).set(w.as('priya')).send({ seats: 1 }).expect(404);
    await api(app).get(`/api/v1/ride-plans/${planId}`).set(w.as('outsiderRider', w.other)).expect(404);
    await patch({}).expect(400); // nothing to change
  });
});
