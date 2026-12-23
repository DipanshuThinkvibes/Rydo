import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, HOME, World } from './world';

/**
 * GET /rides/nearby: colleagues' vehicles within 5 km of a pickup point. The world's ride starts at HOME; here it is moved
 * to leave in an hour so it counts as "leaving soon".
 */
describe('Vehicles near the pickup', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const near = (at: { lat: number; lng: number }, key = 'kiran', as?: string) => api(app).get(`/api/v1/rides/nearby?lat=${at.lat}&lng=${at.lng}`).set(w.as(key, as)).expect(200).then((r) => r.body.data as { rideId: string; live: boolean; at: { lat: number; lng: number }; distanceMeters: number; seatsFree: number }[]);
  const setRide = (data: object) => prisma.ride.update({ where: { id: w.rideId }, data });
  const inHours = (h: number) => new Date(Date.now() + h * 3_600_000);

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'nbv');
    await setRide({ departAt: inHours(1), seatsTotal: 4 });
  });
  afterAll(() => app.close());

  it('a ride leaving soon from near the pickup shows up, with a rounded position and no driver details', async () => {
    const list = await near({ lat: HOME.lat + 0.01, lng: HOME.lng }); // about 1.1 km away
    const v = list.find((x) => x.rideId === w.rideId)!;
    expect(v).toMatchObject({ live: false, vehicleType: 'CAR' });
    expect(v.distanceMeters).toBeGreaterThan(900);
    expect(v.distanceMeters).toBeLessThan(1300);
    expect(Math.abs(v.at.lat - HOME.lat)).toBeLessThan(0.002);
    expect(Math.round(v.at.lat * 1000) % 3).toBe(0); // on the ~300 m grid
    expect(JSON.stringify(v)).not.toMatch(/name|email|plate/i);
  });

  it('not further than 5 km, not leaving in more than 3 hours, not full', async () => {
    expect((await near({ lat: HOME.lat + 0.06, lng: HOME.lng })).some((x) => x.rideId === w.rideId)).toBe(false); // ~6.7 km
    await setRide({ departAt: inHours(5) });
    expect((await near(HOME)).some((x) => x.rideId === w.rideId)).toBe(false);
    const booked = (await prisma.ride.findUniqueOrThrow({ where: { id: w.rideId } })).seatsBooked;
    await setRide({ departAt: inHours(1), seatsTotal: booked });
    expect((await near(HOME)).some((x) => x.rideId === w.rideId)).toBe(false);
    await setRide({ seatsTotal: 4 });
  });

  it('a ride under way shows too; the driver does not see their own ride; another company sees nothing', async () => {
    await setRide({ status: 'IN_PROGRESS' });
    expect((await near(HOME)).some((x) => x.rideId === w.rideId)).toBe(true);
    expect((await near(HOME, 'driver')).some((x) => x.rideId === w.rideId)).toBe(false);
    expect(await near(HOME, 'outsiderRider', w.other)).toHaveLength(0);
    await setRide({ status: 'SCHEDULED' });
  });

  it('a women-only ride is hidden from men; a bad position is refused', async () => {
    await setRide({ womenOnly: true });
    const kiran = await prisma.user.findUniqueOrThrow({ where: { id: w.users.kiran } });
    const shown = (await near(HOME)).some((x) => x.rideId === w.rideId);
    expect(shown).toBe(kiran.gender === 'FEMALE');
    await setRide({ womenOnly: false });
    await api(app).get('/api/v1/rides/nearby?lat=200&lng=1').set(w.as('kiran')).expect(400);
  });
});
