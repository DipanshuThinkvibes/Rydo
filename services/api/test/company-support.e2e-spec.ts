import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

const issue = { category: 'APP_BUG', description: 'The map did not load on my phone today.' };

/** Each company has a support team: people HR gives the Support role. While nobody has it, HR handles support. */
describe('Company support team', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const told = (key: string, type: string) => prisma.notification.count({ where: { userId: w.users[key], type } });

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'sup');
  });
  afterAll(() => app.close());

  it('with no support team, HR handles support', async () => {
    const who = (await api(app).get('/api/v1/admin/members/support').set(w.as('hr')).expect(200)).body.data;
    expect(who.by).toBe('HR_ADMIN');
    await api(app).post('/api/v1/me/issues').set(w.as('priya')).send(issue).expect(200);
    expect(await told('hr', 'ISSUE_REPORTED')).toBe(1);
  });

  it('HR can give and take the Support role, but no other role', async () => {
    await api(app).patch(`/api/v1/admin/members/${w.ms.ops}/roles`).set(w.as('hr')).send({ roles: ['OPS_ADMIN', 'SUPPORT_AGENT'] }).expect(200);
    const refused = await api(app).patch(`/api/v1/admin/members/${w.ms.ops}/roles`).set(w.as('hr')).send({ roles: ['OPS_ADMIN', 'SUPPORT_AGENT', 'HR_ADMIN'] });
    expect(refused.status).toBe(403);
    expect(refused.body.error.message).toContain('Support role');
    // Support is a company staff role: it cannot be mixed with riding
    await api(app).patch(`/api/v1/admin/members/${w.ms.kiran}/roles`).set(w.as('hr')).send({ roles: ['RIDER', 'SUPPORT_AGENT'] }).expect(409);
  });

  it('once someone has the Support role, they handle support instead of HR', async () => {
    const who = (await api(app).get('/api/v1/admin/members/support').set(w.as('hr')).expect(200)).body.data;
    expect(who.by).toBe('SUPPORT_AGENT');
    expect(who.people.map((p: { membershipId: string }) => p.membershipId)).toEqual([w.ms.ops]);
    const hrBefore = await told('hr', 'ISSUE_REPORTED');
    await api(app).post('/api/v1/me/issues').set(w.as('arjun')).send(issue).expect(200);
    expect(await told('ops', 'ISSUE_REPORTED')).toBe(1);
    expect(await told('hr', 'ISSUE_REPORTED')).toBe(hrBefore);
  });

  it('a Support person works issues and feedback, but not employees', async () => {
    await w.person('helpdesk', ['SUPPORT_AGENT']);
    await api(app).get('/api/v1/admin/issues').set(w.as('helpdesk')).expect(200);
    await api(app).get('/api/v1/admin/feedback').set(w.as('helpdesk')).expect(200);
    await api(app).get('/api/v1/admin/members').set(w.as('helpdesk')).expect(403);
    // and, like every admin account, does not ride
    expect((await api(app).post('/api/v1/rides/search').set(w.as('helpdesk')).send({ pickup: { label: 'A', lat: 12.9, lng: 77.6 }, drop: { label: 'B', lat: 12.92, lng: 77.67 }, date: '2030-01-07', fromTime: '08:00', toTime: '09:00' })).status).toBe(403);
  });

  it('removing the last Support person hands support back to HR', async () => {
    await api(app).patch(`/api/v1/admin/members/${w.ms.ops}/roles`).set(w.as('hr')).send({ roles: ['OPS_ADMIN'] }).expect(200);
    await prisma.membership.update({ where: { id: w.ms.helpdesk }, data: { status: 'SUSPENDED' } });
    expect((await api(app).get('/api/v1/admin/members/support').set(w.as('hr')).expect(200)).body.data.by).toBe('HR_ADMIN');
  });

  it('another company cannot see who handles support here', async () => {
    const theirs = (await api(app).get('/api/v1/admin/members/support').set(w.as('outsider', w.other)).expect(200)).body.data;
    expect(theirs.people.map((p: { membershipId: string }) => p.membershipId)).not.toContain(w.ms.hr);
  });
});
