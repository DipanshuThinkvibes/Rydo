import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, HOME, OFFICE, tomorrow, World } from './world';

/** POST /rides/search/alternatives: the same day at other times, and the next two days. The world's ride is tomorrow 08:30. */
describe('Search alternatives', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const body = (date: string, fromTime: string, toTime: string) => ({ pickup: { label: 'Home', ...HOME }, drop: { label: 'Office', ...OFFICE }, date, fromTime, toTime, seats: 1, womenOnly: false });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'alt');
  });
  afterAll(() => app.close());

  it('an afternoon search finds nothing, but the morning ride that day is suggested', async () => {
    expect((await api(app).post('/api/v1/rides/search').set(w.as('kiran')).send(body(tomorrow, '15:00', '16:00')).expect(200)).body.data).toHaveLength(0);
    const alt = (await api(app).post('/api/v1/rides/search/alternatives').set(w.as('kiran')).send(body(tomorrow, '15:00', '16:00')).expect(200)).body.data;
    expect(alt.sameDay.map((m: { rideId: string }) => m.rideId)).toEqual([w.rideId]);
  });

  it('rides already in the results are not repeated as same-day ideas', async () => {
    const alt = (await api(app).post('/api/v1/rides/search/alternatives').set(w.as('kiran')).send(body(tomorrow, '08:00', '09:00')).expect(200)).body.data;
    expect(alt.sameDay).toHaveLength(0);
  });

  it('a search for today lists tomorrow’s ride under the next days', async () => {
    const alt = (await api(app).post('/api/v1/rides/search/alternatives').set(w.as('kiran')).send(body(today, '08:00', '09:00')).expect(200)).body.data;
    expect(alt.nextDays).toEqual([expect.objectContaining({ date: tomorrow, rides: [expect.objectContaining({ rideId: w.rideId })] })]);
  });

  it('another company sees the ride only as a shared-network ride (company shown, first name only); a bad search is refused', async () => {
    const alt = (await api(app).post('/api/v1/rides/search/alternatives').set(w.as('outsiderRider', w.other)).send(body(tomorrow, '15:00', '16:00')).expect(200)).body.data;
    for (const m of alt.sameDay) expect(m).toMatchObject({ otherCompany: true, company: 'alt Co' });
    expect(JSON.stringify(alt)).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/); // never an email (a route polyline may contain @)
    await api(app).post('/api/v1/rides/search/alternatives').set(w.as('kiran')).send({ date: tomorrow }).expect(400);
  });
});
