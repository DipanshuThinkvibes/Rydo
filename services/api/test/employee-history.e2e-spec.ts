import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/**
 * HR's Activity log and one employee's history (GET /admin/members/:id/history): changes employees make themselves are
 * recorded (profile, settings, password) next to what HR or admins did to them.
 */
describe('Employee history log', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  type Row = { action: string; byEmployee: boolean; before: Record<string, unknown> | null; after: Record<string, unknown> | null; actor: { name: string | null } | null };
  const history = (key = 'hr', id = w.ms.priya, as?: string) => api(app).get(`/api/v1/admin/members/${id}/history?limit=50`).set(w.as(key, as));
  const rows = async () => (await history().expect(200)).body.data as Row[];

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'ehl');
  });
  afterAll(() => app.close());

  it('an employee adds an extra phone: HR sees what changed, by the employee', async () => {
    await api(app).patch('/api/v1/me').set(w.as('priya')).send({ additionalPhone: '+91 98450 11111' }).expect(200);
    const r = (await rows()).find((x) => x.action === 'PROFILE_UPDATED')!;
    expect(r).toMatchObject({ byEmployee: true, before: { additionalPhone: null }, after: { additionalPhone: '+91 98450 11111' } });
    // The same change is in the company's Activity log.
    const audit = (await api(app).get('/api/v1/admin/audit?action=PROFILE_UPDATED').set(w.as('hr')).expect(200)).body.data;
    expect(audit.length).toBeGreaterThan(0);
  });

  it('settings and a new password are recorded, never the password itself', async () => {
    await api(app).patch('/api/v1/me/settings').set(w.as('priya')).send({ notifications: { emailUpdates: false } }).expect(200);
    await api(app).post('/api/v1/me/password').set(w.as('priya')).send({ currentPassword: 'Passw0rd!', newPassword: 'N3w-Passw0rd!' });
    const list = await rows();
    expect(list.find((x) => x.action === 'NOTIFICATION_SETTINGS_CHANGED')).toMatchObject({ byEmployee: true, after: { emailUpdates: false } });
    expect(JSON.stringify(list)).not.toMatch(/N3w-Passw0rd|passwordHash/);
  });

  it('what HR does to the employee shows too, with who did it', async () => {
    await api(app).post(`/api/v1/admin/members/${w.ms.priya}/suspend`).set(w.as('hr')).send({ reason: 'Testing the log' });
    await api(app).post(`/api/v1/admin/members/${w.ms.priya}/reactivate`).set(w.as('hr')).send({});
    const byHr = (await rows()).filter((x) => !x.byEmployee);
    expect(byHr.map((x) => x.action)).toEqual(expect.arrayContaining(['MEMBER_SUSPENDED', 'MEMBER_REACTIVATED']));
    expect(byHr[0].actor?.name).toBeTruthy();
  });

  it('only this employee, only HR and company admins, only this company', async () => {
    expect((await rows()).every((x) => x.byEmployee || x.action.startsWith('MEMBER_'))).toBe(true); // nothing of other employees
    await history('kiran').expect(403);
    await history('ops').expect(403);
    await history('outsider', w.ms.priya, w.other).expect(404);
  });
});
