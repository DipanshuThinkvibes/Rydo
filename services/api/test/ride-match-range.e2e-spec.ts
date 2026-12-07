import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, HOME, OFFICE, tomorrow, World } from './world';

const at = (p: { lat: number; lng: number }, label: string) => ({ label, lat: p.lat, lng: p.lng });
/** About 111 m per 0.001 degree of latitude. */
const north = (p: { lat: number; lng: number }, km: number) => ({ lat: p.lat + km / 111, lng: p.lng });

/** The drop must be the ride's own drop; the pickup may be some way off the route, and the closer it is the higher the match percent. */
describe('Ride matching by percent', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'rng');
  });
  afterAll(() => app.close());

  const search = async (pickup: ReturnType<typeof at>, drop: ReturnType<typeof at>) => {
    const res = await api(app).post('/api/v1/rides/search').set(w.as('kiran')).send({ pickup, drop, date: tomorrow, fromTime: '08:00', toTime: '09:30', seats: 1 }).expect(200);
    return res.body.data as { rideId: string; score: number; pickupDistanceMeters: number; reasons: string[]; nearby: boolean }[];
  };

  it('a pickup on the route and the same drop gives a high match', async () => {
    const r = await search(at(HOME, 'Home'), at(OFFICE, 'Office'));
    expect(r).toHaveLength(1);
    expect(r[0].score).toBeGreaterThanOrEqual(85);
  });

  it('a pickup a few km from the route is still shown, with a lower percent', async () => {
    const near = await search(at(HOME, 'Home'), at(OFFICE, 'Office'));
    const far = await search(at(north(HOME, 3), 'Further away'), at(OFFICE, 'Office'));
    expect(far).toHaveLength(1);
    expect(far[0].pickupDistanceMeters).toBeGreaterThan(1500);
    expect(far[0].score).toBeLessThan(near[0].score);
    expect(far[0].reasons.join(' ')).toContain('km from the route');
  });

  it('a pickup further than 5 km is not shown', async () => {
    expect(await search(at(north(HOME, 7), 'Too far'), at(OFFICE, 'Office'))).toHaveLength(0);
  });

  it('a different drop is never a direct match; on the way it is only a nearby suggestion', async () => {
    const elsewhere = north(OFFICE, 3);
    const other = await search(at(HOME, 'Home'), at(elsewhere, 'Another place'));
    expect(other.every((m) => m.nearby)).toBe(true);
    const nearby = await search(at(HOME, 'Home'), at(north(OFFICE, 0.4), 'Office gate'));
    expect(nearby).toHaveLength(1); // within 1 km of the ride's drop counts as the same place
    expect(nearby[0].nearby).toBe(false);
  });
});
