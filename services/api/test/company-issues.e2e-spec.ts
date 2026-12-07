import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb, signIn } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

const iso = (daysFromNow: number) => new Date(Date.now() + daysFromNow * 86_400_000).toISOString().slice(0, 10);

/** Super admin: company issues from org admins, licence updates, setup progress and a company's history. */
describe('Super admin: company issues, licence update, setup', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;
  let root: { Authorization: string };
  const base = '/api/v1/admin/platform';
  const mine = '/api/v1/admin/company-issues';

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'ci');
    await w.person('boss', ['ORG_ADMIN']);
    const staff = await prisma.user.create({ data: { email: 'owner@rydo.test', name: 'Owner' } });
    await prisma.platformAdmin.create({ data: { userId: staff.id, role: 'SUPER_ADMIN' } });
    root = { Authorization: `Bearer ${(await signIn(app, messages, 'owner@rydo.test')).accessToken}` };
  });
  afterAll(() => app.close());

  describe('company issues', () => {
    let id: string;

    it('only an org admin raises one, and it must say enough', async () => {
      await api(app).post(mine).send({ type: 'LICENCE', description: 'Please renew our licence.' }).expect(401);
      await api(app).post(mine).set(w.as('hr')).send({ type: 'LICENCE', description: 'Please renew our licence.' }).expect(403);
      await api(app).post(mine).set(w.as('priya')).send({ type: 'LICENCE', description: 'Please renew our licence.' }).expect(403);
      await api(app).post(mine).set(w.as('boss')).send({ type: 'LICENCE', description: 'short' }).expect(400);
      await api(app).post(mine).set(w.as('boss')).send({ type: 'RIDES', description: 'Please renew our licence.' }).expect(400);
      const res = (await api(app).post(mine).set(w.as('boss')).send({ type: 'LICENCE', description: 'Please renew our licence.' }).expect(201)).body.data;
      expect(res).toMatchObject({ type: 'LICENCE', status: 'OPEN', raisedBy: { name: 'boss person' }, owner: null });
      id = res.id;
    });

    it('a company sees only its own issues (company wall)', async () => {
      await api(app).post(mine).set(w.as('outsider', w.other)).send({ type: 'SIGN_IN', description: 'New people get no sign-in code.' }).expect(201);
      const ours = (await api(app).get(mine).set(w.as('boss')).expect(200)).body.data;
      expect(ours.map((i: { id: string }) => i.id)).toEqual([id]);
      const theirs = (await api(app).get(mine).set(w.as('outsider', w.other)).expect(200)).body.data;
      expect(theirs).toHaveLength(1);
      expect(theirs[0].id).not.toBe(id);
      // An org admin cannot read another company by switching the header.
      await api(app).get(mine).set(w.as('outsider', w.org)).expect(403);
    });

    it('RYDO sees one queue from every company; org admins cannot use it', async () => {
      await api(app).get(base + '/company-issues').set(w.as('boss')).expect(403);
      const all = await api(app).get(base + '/company-issues').set(root).expect(200);
      expect(all.body.data).toHaveLength(2);
      expect(all.body.meta.open).toBe(2);
      const one = (await api(app).get(`${base}/company-issues?orgId=${w.org}&type=LICENCE`).set(root).expect(200)).body.data;
      expect(one).toHaveLength(1);
      expect(one[0].organization.id).toBe(w.org);
    });

    it('RYDO takes it, must say how it was solved, and the org admin is emailed', async () => {
      await api(app).patch(`${base}/company-issues/${id}`).set(w.as('boss')).send({ takeIt: true }).expect(403);
      const taken = (await api(app).patch(`${base}/company-issues/${id}`).set(root).send({ takeIt: true }).expect(200)).body.data;
      expect(taken).toMatchObject({ status: 'IN_PROGRESS', owner: { name: 'Owner' } });
      await api(app).patch(`${base}/company-issues/${id}`).set(root).send({ status: 'RESOLVED' }).expect(400);
      await api(app).patch(`${base}/company-issues/${id}`).set(root).send({}).expect(400);
      const done = (await api(app).patch(`${base}/company-issues/${id}`).set(root).send({ status: 'RESOLVED', resolution: 'Renewed for one year.' }).expect(200)).body.data;
      expect(done).toMatchObject({ status: 'RESOLVED', resolution: 'Renewed for one year.' });
      expect(done.resolvedAt).toBeTruthy();
      const mail = messages.sent.find((m) => m.to === w.emails.boss && /solved/.test(m.subject));
      expect(mail?.text).toContain('Renewed for one year.');
      expect(await prisma.auditLog.count({ where: { organizationId: w.org, action: { in: ['COMPANY_ISSUE_RAISED', 'COMPANY_ISSUE_UPDATED', 'COMPANY_ISSUE_RESOLVED'] } } })).toBe(3);
      await api(app).patch(`${base}/company-issues/00000000-0000-0000-0000-000000000000`).set(root).send({ takeIt: true }).expect(404);
    });
  });

  describe('licence update', () => {
    const lic = () => `${base}/organizations/${w.org}/licenses/SHARE`;

    it('is for RYDO only, and needs an issued licence and a change', async () => {
      await api(app).patch(lic()).set(w.as('boss')).send({ notes: 'x' }).expect(403);
      await api(app).patch(`${base}/organizations/${w.org}/licenses/CAMPUS`).set(root).send({ notes: 'x' }).expect(404);
      await api(app).patch(lic()).set(root).send({}).expect(400);
      await api(app).patch(lic()).set(root).send({ startsAt: iso(10), expiresAt: iso(5) }).expect(400);
    });

    it('changes dates and notes without un-pausing the licence', async () => {
      await api(app).post(lic() + '/suspend').set(root).send({ reason: 'Invoice not settled' }).expect(200);
      const res = (await api(app).patch(lic()).set(root).send({ expiresAt: iso(200), notes: '250 seats' }).expect(200)).body.data;
      expect(res).toMatchObject({ state: 'SUSPENDED', notes: '250 seats' });
      expect(res.daysLeft).toBeGreaterThan(198);
      const log = await prisma.auditLog.findFirst({ where: { organizationId: w.org, action: 'LICENSE_UPDATED' } });
      expect(log?.after).toMatchObject({ notes: '250 seats' });
      // Clearing the end date and the notes.
      const open = (await api(app).patch(lic()).set(root).send({ expiresAt: null, notes: null }).expect(200)).body.data;
      expect(open).toMatchObject({ expiresAt: null, notes: null, state: 'SUSPENDED' });
      await api(app).post(lic() + '/resume').set(root).send({ reason: 'Invoice paid now' }).expect(200);
    });
  });

  describe('setup progress and history', () => {
    it('shows each setup step from live data, and what happened', async () => {
      const c = (await api(app).get(`${base}/organizations/${w.org}`).set(root).expect(200)).body.data;
      const done = Object.fromEntries(c.setup.map((s: { key: string; done: boolean }) => [s.key, s.done]));
      expect(done).toEqual({ ADMIN_ADDED: true, ADMIN_SIGNED_IN: true, OFFICE_ADDED: true, SHARE_LICENCE: true, EMPLOYEES_JOINED: true, FIRST_RIDE: true });
      expect(c.recent[0]).toMatchObject({ action: 'LICENSE_RESUMED' });
      expect(c.recent.some((r: { action: string; after: unknown }) => r.action === 'LICENSE_UPDATED' && r.after)).toBe(true);
    });

    it('reminds the org admins of the steps left, and refuses when nothing is left', async () => {
      await api(app).post(`${base}/organizations/${w.org}/remind-setup`).set(root).expect(409);
      const fresh = await prisma.organization.create({ data: { name: 'New Co', slug: 'new-co', emailDomains: ['new.test'], status: 'ACTIVE' } });
      await api(app).post(`${base}/organizations/${fresh.id}/remind-setup`).set(root).expect(409); // no org admin yet
      const u = await prisma.user.create({ data: { email: 'admin@new.test', name: 'Neha' } });
      await prisma.membership.create({ data: { organizationId: fresh.id, userId: u.id, status: 'ACTIVE', roles: { create: [{ role: 'ORG_ADMIN' }] } } });
      await api(app).post(`${base}/organizations/${fresh.id}/remind-setup`).set(w.as('boss')).expect(403);
      const res = (await api(app).post(`${base}/organizations/${fresh.id}/remind-setup`).set(root).expect(200)).body.data;
      expect(res).toEqual({ sentTo: 1, missing: ['ADMIN_SIGNED_IN', 'OFFICE_ADDED', 'SHARE_LICENCE', 'EMPLOYEES_JOINED', 'FIRST_RIDE'] });
      const mail = messages.sent.find((m) => m.to === 'admin@new.test');
      expect(mail?.text).toContain('- Main office added');
      expect(await prisma.auditLog.count({ where: { organizationId: fresh.id, action: 'SETUP_REMINDER_SENT' } })).toBe(1);
    });
  });
});
