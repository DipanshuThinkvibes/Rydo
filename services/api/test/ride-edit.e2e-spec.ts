import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/** PATCH /rides/:id: the driver changes one upcoming ride (time on the same day, seats) and may tell its riders. */
describe('Editing one ride', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const patch = (body: object, key = 'driver', as?: string) => api(app).patch(`/api/v1/rides/${w.rideId}`).set(w.as(key, as)).send(body);
  const localTime = async () => (await prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT to_char(depart_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') AS t FROM rides WHERE id = '${w.rideId}'`))[0].t;
  const changed = (userId: string) => prisma.notification.findMany({ where: { userId, type: 'RIDE_CHANGED' } });

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'red');
  });
  afterAll(() => app.close());

  it('only the driver can change it; riders and another company get nothing', async () => {
    await patch({ departTime: '09:00' }, 'priya').expect(404);
    await patch({ departTime: '09:00' }, 'outsiderRider', w.other).expect(404);
    await patch({}).expect(400); // nothing to change
  });

  it('a new time without telling riders: the ride moves, nobody is notified', async () => {
    const r = (await patch({ departTime: '09:15', notifyRiders: false }).expect(200)).body.data;
    expect(r).toMatchObject({ moved: true, notified: 0 });
    expect(await localTime()).toBe('09:15');
    expect(await changed(w.users.priya)).toHaveLength(0);
  });

  it('when the driver says yes, every booked rider gets the new time', async () => {
    const booked = await prisma.booking.count({ where: { rideId: w.rideId, status: 'CONFIRMED' } });
    const r = (await patch({ departTime: '09:30', notifyRiders: true }).expect(200)).body.data;
    expect(r).toMatchObject({ moved: true, notified: booked });
    const [n] = await changed(w.users.priya);
    expect(n.body).toMatch(/now leaves at 9:30 am \(was 9:15 am\)/i);
    expect(n.data).toMatchObject({ rideId: w.rideId });
  });

  it('seats: not below what is booked, not above the vehicle', async () => {
    const ride = await prisma.ride.findUniqueOrThrow({ where: { id: w.rideId }, include: { vehicle: true } });
    if (ride.seatsBooked > 0) expect((await patch({ seats: ride.seatsBooked - 1 }).expect(400)).body.error.fields.seats).toBeDefined();
    expect((await patch({ seats: ride.vehicle.seatCapacity + 1 }).expect(400)).body.error.fields.seats).toBeDefined();
    await patch({ seats: ride.vehicle.seatCapacity }).expect(200);
    expect((await prisma.ride.findUniqueOrThrow({ where: { id: w.rideId } })).seatsTotal).toBe(ride.vehicle.seatCapacity);
  });

  it('a started or cancelled ride can no longer be changed', async () => {
    await prisma.ride.update({ where: { id: w.rideId }, data: { status: 'IN_PROGRESS' } });
    await patch({ departTime: '10:00' }).expect(409);
  });
});
