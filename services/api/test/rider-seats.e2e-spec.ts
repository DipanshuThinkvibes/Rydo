import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, HOME, MID, OFFICE, tomorrow, World } from './world';

/** A rider books one seat: search, seat requests and the waitlist refuse more; drivers still offer several seats. */
describe('One seat per rider', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const search = (seats?: number) => ({ pickup: { label: 'Home', ...HOME }, drop: { label: 'Office', ...OFFICE }, date: tomorrow, fromTime: '08:00', toTime: '09:00', womenOnly: false, ...(seats ? { seats } : {}) });

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'seat');
  });
  afterAll(() => app.close());

  it('search and waitlist refuse 2 seats with a clear message', async () => {
    const res = await api(app).post('/api/v1/rides/search').set(w.as('kiran')).send(search(2)).expect(400);
    expect(res.body.error.fields.seats).toMatch(/one seat/);
    await api(app).post('/api/v1/me/waitlist').set(w.as('kiran')).send({ ...search(2), autoRequest: false }).expect(400);
  });

  it('a seat request for 2 is refused; 1 (or left out) works', async () => {
    const body = { pickup: { label: 'Mid', ...MID }, drop: { label: 'Office', ...OFFICE } };
    await api(app).post(`/api/v1/rides/${w.rideId}/requests`).set(w.as('kiran')).send({ ...body, seats: 2 }).expect(400);
    const ok = (await api(app).post(`/api/v1/rides/${w.rideId}/requests`).set(w.as('kiran')).send(body).expect(201)).body.data;
    expect(await prisma.rideRequest.findUniqueOrThrow({ where: { id: ok.id } })).toMatchObject({ seats: 1 });
  });

  it('a search without seats still works (one seat); another company sees it only as a shared-network ride', async () => {
    await api(app).post('/api/v1/rides/search').set(w.as('kiran')).send(search()).expect(200);
    const theirs = (await api(app).post('/api/v1/rides/search').set(w.as('outsiderRider', w.other)).send(search(1)).expect(200)).body.data;
    for (const m of theirs) expect(m).toMatchObject({ otherCompany: true });
  });
});
