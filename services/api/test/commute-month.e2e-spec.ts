import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/** My week's month calendar: the plan for any month within a year. */
describe('My week: month view', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'cm');
  });
  afterAll(() => app.close());

  const first = () => {
    const d = new Date();
    d.setUTCMonth(d.getUTCMonth() + 1, 1);
    return d.toISOString().slice(0, 10);
  };

  it('returns a whole month from its first day, with what is planned', async () => {
    const from = first();
    await api(app).put('/api/v1/me/commute').set(w.as('priya')).send({ days: [{ date: from, status: 'OFFICE', toOfficeTime: '09:00', toHomeTime: '18:00' }] }).expect(200);
    const days = (await api(app).get(`/api/v1/me/commute?from=${from}&days=31`).set(w.as('priya')).expect(200)).body.data as { date: string; status: string | null }[];
    expect(days).toHaveLength(31);
    expect(days[0]).toMatchObject({ date: from, status: 'OFFICE' });
  });

  it('refuses a bad start or one far away', async () => {
    await api(app).get('/api/v1/me/commute?from=nope&days=31').set(w.as('priya')).expect(400);
    await api(app).get('/api/v1/me/commute?from=2099-01-01&days=31').set(w.as('priya')).expect(400);
  });

  it('a leave can be cut short or cancelled: cleared days are not planned any more, only my own', async () => {
    const day = (n: number) => { const d = new Date(first()); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const leave = [1, 2, 3, 4].map((n) => ({ date: day(n), status: 'LEAVE' }));
    await api(app).put('/api/v1/me/commute').set(w.as('priya')).send({ days: leave }).expect(200);
    await api(app).put('/api/v1/me/commute').set(w.as('kiran')).send({ days: leave }).expect(200);
    // back two days early
    await api(app).post('/api/v1/me/commute/clear').set(w.as('priya')).send({ dates: [day(3), day(4)] }).expect(200);
    const month = async (who: string) => Object.fromEntries(((await api(app).get(`/api/v1/me/commute?from=${first()}&days=31`).set(w.as(who)).expect(200)).body.data as { date: string; status: string | null }[]).map((d) => [d.date, d.status]));
    const p = await month('priya');
    expect([p[day(1)], p[day(2)], p[day(3)], p[day(4)]]).toEqual(['LEAVE', 'LEAVE', null, null]);
    const k = await month('kiran');
    expect(k[day(4)]).toBe('LEAVE');
    // the past cannot be changed, and the body is checked
    await api(app).post('/api/v1/me/commute/clear').set(w.as('priya')).send({ dates: ['2020-01-01'] }).expect(400);
    await api(app).post('/api/v1/me/commute/clear').set(w.as('priya')).send({ dates: [] }).expect(400);
    // another company cannot clear here
    await api(app).post('/api/v1/me/commute/clear').set(w.as('outsiderRider', w.org)).send({ dates: [day(1)] }).expect(403);
  });

  it('without a start it still gives the next days from today', async () => {
    const days = (await api(app).get('/api/v1/me/commute').set(w.as('priya')).expect(200)).body.data as unknown[];
    expect(days).toHaveLength(14);
  });
});
