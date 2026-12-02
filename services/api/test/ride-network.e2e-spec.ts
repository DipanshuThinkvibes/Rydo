import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, HOME, OFFICE, tomorrow, World } from './world';

const search = { pickup: { label: 'Home', ...HOME }, drop: { label: 'Office', ...OFFICE }, date: tomorrow, fromTime: '08:00', toTime: '09:30', seats: 1 };

/** Every offered ride shows to riders of every company on RYDO, as long as both companies are active with Share on. */
describe('Rides shared across companies', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const find = async () => {
    const res = await api(app).post('/api/v1/rides/search').set(w.as('outsiderRider', w.other)).send(search).expect(200);
    return res.body.data as { rideId: string; company: string; otherCompany: boolean; driver: { name: string } }[];
  };

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'net');
  });
  afterAll(() => app.close());

  it('a rider of another company sees the ride, with no opt-in, showing the driver company and first name only', async () => {
    const r = await find();
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ rideId: w.rideId, company: 'net Co', otherCompany: true });
    expect(r[0].driver.name).toBe('driver');
  });

  it('a company whose Share licence is paused, or that is suspended, drops out', async () => {
    await prisma.license.updateMany({ where: { organizationId: w.org }, data: { status: 'SUSPENDED' } });
    expect(await find()).toHaveLength(0); // the driver's company is paused
    await prisma.license.updateMany({ where: { organizationId: w.org }, data: { status: 'ACTIVE' } });
    await prisma.organization.update({ where: { id: w.org }, data: { status: 'SUSPENDED' } });
    expect(await find()).toHaveLength(0);
    await prisma.organization.update({ where: { id: w.org }, data: { status: 'ACTIVE' } });
    expect(await find()).toHaveLength(1);
  });

  it('the rider asks for a seat, the driver accepts, and both see the trip and can chat', async () => {
    const req = await api(app).post(`/api/v1/rides/${w.rideId}/requests`).set(w.as('outsiderRider', w.other)).send({ pickup: search.pickup, drop: search.drop, seats: 1 });
    expect(req.status).toBe(201);
    const manage = (await api(app).get(`/api/v1/rides/${w.rideId}/manage`).set(w.as('driver')).expect(200)).body.data;
    const asked = manage.requests.find((x: { requestId: string }) => x.requestId === req.body.data.id);
    expect(asked).toBeDefined();
    await api(app).post(`/api/v1/requests/${req.body.data.id}/accept`).set(w.as('driver')).expect(200);
    const mine = (await api(app).get('/api/v1/me/bookings').set(w.as('outsiderRider', w.other)).expect(200)).body.data as { ride: { id: string } }[];
    expect(mine.some((b) => b.ride.id === w.rideId)).toBe(true);
    await api(app).get(`/api/v1/rides/${w.rideId}/chat/me/messages`).set(w.as('outsiderRider', w.other)).expect(200);
    await api(app).get(`/api/v1/rides/${w.rideId}/live`).set(w.as('outsiderRider', w.other)).expect(200);
  });

  it('admins of the rider company cannot watch the other company ride; strangers still cannot', async () => {
    await api(app).get(`/api/v1/rides/${w.rideId}/live`).set(w.as('outsider', w.other)).expect(404);
  });

  it('a mismatch report reaches both companies HR', async () => {
    const booking = await prisma.booking.findFirstOrThrow({ where: { rideId: w.rideId, riderMembershipId: w.ms.outsiderRider } });
    const before = await prisma.notification.count({ where: { userId: w.users.outsider, type: 'SAFETY_REPORT' } });
    await api(app).post(`/api/v1/bookings/${booking.id}/mismatch`).set(w.as('driver')).send({ kind: 'WRONG_PERSON' }).expect(200);
    expect(await prisma.notification.count({ where: { userId: w.users.outsider, type: 'SAFETY_REPORT' } })).toBeGreaterThan(before);
    expect(await prisma.notification.count({ where: { userId: w.users.hr, type: 'SAFETY_REPORT' } })).toBeGreaterThan(0);
  });
});
