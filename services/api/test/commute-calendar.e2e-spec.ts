import { INestApplication } from '@nestjs/common';
import { COMMUTE_DAYS_AHEAD } from '@rydo/shared';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/** My week calendar: GET /me/commute?from=YYYY-MM-DD loads any month ahead, never the past or beyond COMMUTE_DAYS_AHEAD. */
describe('Commute calendar months', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const iso = (offset: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86_400_000));
  const today = iso(0);
  const later = iso(40); // a day well past the old two-week list
  const month = (as: Record<string, string>, from: string, days = 31) => api(app).get(`/api/v1/me/commute?from=${from}&days=${days}`).set(as).expect(200);

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'cal');
  });
  afterAll(() => app.close());

  it('a day 40 days ahead can be planned and is shown in its month', async () => {
    await api(app).put('/api/v1/me/commute').set(w.as('kiran')).send({ days: [{ date: later, status: 'OFFICE', toOfficeTime: '08:30', toHomeTime: '18:30' }] }).expect(200);
    const days = (await month(w.as('kiran'), later, 5)).body.data;
    expect(days[0]).toMatchObject({ date: later, status: 'OFFICE', toOfficeTime: '08:30', toHomeTime: '18:30' });
    expect(days).toHaveLength(5);
  });

  it('a month that starts in the past begins today; nothing beyond the planning limit', async () => {
    expect((await month(w.as('kiran'), iso(-10), 3)).body.data[0].date).toBe(today);
    const edge = (await month(w.as('kiran'), iso(COMMUTE_DAYS_AHEAD - 2), 31)).body.data;
    expect(edge.map((d: { date: string }) => d.date)).toEqual([iso(COMMUTE_DAYS_AHEAD - 2), iso(COMMUTE_DAYS_AHEAD - 1)]);
    expect((await month(w.as('kiran'), iso(COMMUTE_DAYS_AHEAD + 5))).body.data).toEqual([]);
  });

  it('without from it still starts today (web); a bad date is refused', async () => {
    expect((await api(app).get('/api/v1/me/commute?days=3').set(w.as('kiran')).expect(200)).body.data[0].date).toBe(today);
    await api(app).get('/api/v1/me/commute?from=next-week').set(w.as('kiran')).expect(400);
  });

  it('another person, and another company, see none of it', async () => {
    expect((await month(w.as('priya'), later, 1)).body.data[0]).toMatchObject({ date: later, planned: false, status: null });
    expect((await month(w.as('outsiderRider', w.other), later, 1)).body.data[0]).toMatchObject({ planned: false, status: null });
  });
});
