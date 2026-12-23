import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb, signIn } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClientCareService } from '../src/admin/client-care.service';
import { buildWorld, World } from './world';

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Super admin: licence reminders, plans and bills, issue priority and replies, policy templates, monthly report, messages, export and delete. */
describe('Super admin: client care', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let care: ClientCareService;
  let w: World;
  let root: { Authorization: string };
  const base = '/api/v1/admin/platform';
  const mine = '/api/v1/admin/company-issues';
  const to = (email: string) => messages.sent.filter((m) => m.to === email);

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'cc');
    await w.person('boss', ['ORG_ADMIN']);
    care = app.get(ClientCareService);
    const staff = await prisma.user.create({ data: { email: 'owner@rydo.test', name: 'Owner' } });
    await prisma.platformAdmin.create({ data: { userId: staff.id, role: 'SUPER_ADMIN' } });
    root = { Authorization: `Bearer ${(await signIn(app, messages, 'owner@rydo.test')).accessToken}` };
  });
  afterAll(() => app.close());

  const bossEmail = async () => (await prisma.membership.findFirstOrThrow({ where: { organizationId: w.org, roles: { some: { role: 'ORG_ADMIN' } } }, include: { user: true } })).user.email;

  describe('licence reminders', () => {
    it('emails the org admins at 30, 7 and 1 days before the end, each stage once, and starts again after a renewal', async () => {
      const now = new Date();
      const set = (organizationId: string, days: number) =>
        prisma.license.upsert({
          where: { organizationId_product: { organizationId, product: 'SHARE' } },
          update: { status: 'ACTIVE', startsAt: new Date(now.getTime() - 30 * DAY), expiresAt: new Date(now.getTime() + days * DAY), remindedDays: null },
          create: { organizationId, product: 'SHARE', startsAt: new Date(now.getTime() - 30 * DAY), expiresAt: new Date(now.getTime() + days * DAY) },
        });
      await prisma.license.updateMany({ data: { expiresAt: null } });
      const lic = await set(w.org, 20);
      // A licence of the other company far from its end gets nothing.
      await set(w.other, 200);
      const email = await bossEmail();
      const before = to(email).length;
      expect(await care.licenceReminders(now)).toEqual({ reminded: 1 });
      expect(to(email).length).toBe(before + 1);
      expect(to(email).at(-1)!.subject).toMatch(/RYDO Share licence ends in 20 days/);
      expect(await care.licenceReminders(now)).toEqual({ reminded: 0 }); // same stage: no repeat
      expect(await care.licenceReminders(new Date(now.getTime() + 14 * DAY))).toEqual({ reminded: 1 }); // 6 days left: 7-day stage
      expect(await care.licenceReminders(new Date(now.getTime() + 19.5 * DAY))).toEqual({ reminded: 1 }); // last day
      expect((await prisma.license.findUniqueOrThrow({ where: { id: lic.id } })).remindedDays).toBe(1);
      // Changing the end date clears the stage, and the client page shows it.
      await api(app).patch(`${base}/organizations/${w.org}/licenses/SHARE`).set(root).send({ expiresAt: iso(new Date(now.getTime() + 25 * DAY)) }).expect(200);
      expect((await prisma.license.findUniqueOrThrow({ where: { id: lic.id } })).remindedDays).toBeNull();
      expect((await api(app).get(`${base}/audit?organizationId=${w.org}&action=LICENSE_REMINDER_SENT`).set(root).expect(200)).body.data).toHaveLength(3);
    });
  });

  describe('plans and bills', () => {
    let invoiceId: string;

    it('only RYDO sets a plan, and a bill needs one', async () => {
      await api(app).patch(`${base}/organizations/${w.org}/plan`).set(w.as('boss')).send({ planName: 'Growth', seatPrice: 99, billingCycle: 'MONTHLY' }).expect(403);
      await api(app).post(`${base}/organizations/${w.org}/invoices`).set(root).send({ periodStart: '2026-12-01', periodEnd: '2026-12-31', dueOn: '2027-01-10' }).expect(409);
      await api(app).patch(`${base}/organizations/${w.org}/plan`).set(root).send({ planName: 'Growth', seatPrice: -1, billingCycle: 'MONTHLY' }).expect(400);
      const plan = (await api(app).patch(`${base}/organizations/${w.org}/plan`).set(root).send({ planName: 'Growth', seatPrice: 99, billingCycle: 'QUARTERLY' }).expect(200)).body.data;
      expect(plan).toEqual({ name: 'Growth', seatPrice: 99, billingCycle: 'QUARTERLY' });
      expect((await api(app).get(`${base}/organizations/${w.org}`).set(root).expect(200)).body.data.plan).toEqual(plan);
    });

    it('bills employees on RYDO × seat price × months, numbers it and emails the org admins', async () => {
      const seats = (await api(app).get(`${base}/organizations/${w.org}/invoices`).set(root).expect(200)).body.meta.seatsNow;
      expect(seats).toBeGreaterThan(0);
      await api(app).post(`${base}/organizations/${w.org}/invoices`).set(root).send({ periodStart: '2026-12-31', periodEnd: '2026-12-01', dueOn: '2027-01-10' }).expect(400);
      const email = await bossEmail();
      const bill = (await api(app).post(`${base}/organizations/${w.org}/invoices`).set(root).send({ periodStart: '2026-10-01', periodEnd: '2026-12-31', dueOn: '2026-11-01' }).expect(201)).body.data;
      expect(bill).toMatchObject({ number: 'RYDO-2026-0001', seats, seatPrice: 99, amount: seats * 99 * 3, status: 'SENT', overdue: true });
      expect(to(email).at(-1)!.subject).toContain('RYDO-2026-0001');
      invoiceId = bill.id;
      const second = (await api(app).post(`${base}/organizations/${w.org}/invoices`).set(root).send({ periodStart: '2027-01-01', periodEnd: '2027-03-31', dueOn: '2099-01-10', seats: 5, send: false }).expect(201)).body.data;
      expect(second).toMatchObject({ number: 'RYDO-2027-0001', amount: 5 * 99 * 3, overdue: false, sentTo: 0 });
    });

    it('lists bills with an overdue filter and totals, and marks one paid only once', async () => {
      const all = (await api(app).get(`${base}/invoices`).set(root).expect(200)).body;
      expect(all.data).toHaveLength(2);
      expect(all.meta.overdueCount).toBe(1);
      const late = (await api(app).get(`${base}/invoices?status=OVERDUE`).set(root).expect(200)).body.data;
      expect(late.map((i: { id: string }) => i.id)).toEqual([invoiceId]);
      await api(app).get(`${base}/invoices`).set(w.as('boss')).expect(403);
      await api(app).patch(`${base}/invoices/${invoiceId}`).set(root).send({ status: 'SENT' }).expect(400);
      expect((await api(app).patch(`${base}/invoices/${invoiceId}`).set(root).send({ status: 'PAID' }).expect(200)).body.data).toMatchObject({ status: 'PAID', overdue: false });
      await api(app).patch(`${base}/invoices/${invoiceId}`).set(root).send({ status: 'CANCELLED' }).expect(409);
      expect((await api(app).get(`${base}/invoices?status=OVERDUE`).set(root).expect(200)).body.data).toHaveLength(0);
    });
  });

  describe('company issues: priority, answer time, replies', () => {
    let id: string;

    it('the org admin picks a priority; RYDO sees when the answer is due and which are late', async () => {
      const res = (await api(app).post(mine).set(w.as('boss')).send({ type: 'SIGN_IN', description: 'Nobody can sign in today.', priority: 'HIGH' }).expect(201)).body.data;
      expect(res).toMatchObject({ priority: 'HIGH', late: false, firstAnswerAt: null });
      expect(new Date(res.answerDue).getTime() - new Date(res.createdAt).getTime()).toBe(4 * 3_600_000);
      id = res.id;
      // Make it 5 hours old: now late.
      await prisma.companyIssue.update({ where: { id }, data: { createdAt: new Date(Date.now() - 5 * 3_600_000) } });
      const list = (await api(app).get(`${base}/company-issues?late=true`).set(root).expect(200)).body;
      expect(list.data.map((i: { id: string }) => i.id)).toEqual([id]);
      expect(list.meta.late).toBe(1);
      expect((await api(app).get(`${base}/company-issues?priority=LOW`).set(root).expect(200)).body.data).toHaveLength(0);
    });

    it('RYDO replies: the clock stops, the issue moves to in progress, the org admin is emailed', async () => {
      await api(app).post(`${base}/company-issues/${id}/replies`).set(root).send({ body: 'x' }).expect(400);
      const t = (await api(app).post(`${base}/company-issues/${id}/replies`).set(root).send({ body: 'We are looking at the sign-in codes now.' }).expect(201)).body.data;
      expect(t).toMatchObject({ status: 'IN_PROGRESS', late: false, owner: { name: 'Owner' } });
      expect(t.firstAnswerAt).toBeTruthy();
      expect(t.replies).toEqual([expect.objectContaining({ fromRydo: true, author: expect.objectContaining({ name: 'Owner' }) })]);
      expect(to(await bossEmail()).at(-1)!.subject).toMatch(/RYDO replied/);
      expect((await api(app).get(`${base}/company-issues?late=true`).set(root).expect(200)).body.meta.late).toBe(0);
      await api(app).patch(`${base}/company-issues/${id}`).set(root).send({ priority: 'LOW' }).expect(200);
    });

    it('the org admin reads and answers only its own company’s issues (company wall); answering a solved one opens it again', async () => {
      await api(app).get(`${mine}/${id}`).set(w.as('outsider', w.other)).expect(404);
      await api(app).post(`${mine}/${id}/replies`).set(w.as('outsider', w.other)).send({ body: 'Not my issue.' }).expect(404);
      await api(app).get(`${mine}/${id}`).set(w.as('priya')).expect(403);
      await api(app).patch(`${base}/company-issues/${id}`).set(root).send({ status: 'RESOLVED', resolution: 'Codes work again.' }).expect(200);
      const t = (await api(app).post(`${mine}/${id}/replies`).set(w.as('boss')).send({ body: 'Still broken for two people.' }).expect(201)).body.data;
      expect(t).toMatchObject({ status: 'OPEN', priority: 'LOW' });
      expect(t.replies.map((r: { fromRydo: boolean }) => r.fromRydo)).toEqual([true, false]);
    });
  });

  describe('ride policy templates', () => {
    it('applies a template to the company’s ride rules and keeps the rest', async () => {
      await api(app).post(`${base}/organizations/${w.org}/policy`).set(root).send({ template: 'NOPE' }).expect(400);
      await api(app).post(`${base}/organizations/${w.org}/policy`).set(w.as('boss')).send({ template: 'STRICT' }).expect(403);
      const r = (await api(app).post(`${base}/organizations/${w.org}/policy`).set(root).send({ template: 'STRICT' }).expect(200)).body.data;
      expect(r.settings).toMatchObject({ pickupRadiusMeters: 500, freeCancelHours: 6, driverPopupSeconds: 20 });
      const org = await prisma.organization.findUniqueOrThrow({ where: { id: w.org } });
      expect(org.settings).toMatchObject({ pickupRadiusMeters: 500, waitFreeMinutes: 2 });
      const other = await prisma.organization.findUniqueOrThrow({ where: { id: w.other } });
      expect(other.settings).not.toMatchObject({ pickupRadiusMeters: 500 });
    });
  });

  describe('monthly report', () => {
    it('sends last month’s numbers once per month automatically; "Send now" always sends', async () => {
      const email = await bossEmail();
      const now = new Date();
      const first = await care.monthlyReports(now);
      expect(first.sent).toBeGreaterThanOrEqual(1);
      expect(to(email).at(-1)!.text).toMatch(/Employees on RYDO: \d+/);
      expect((await care.monthlyReports(now)).sent).toBe(0);
      const r = (await api(app).get(`${base}/organizations/${w.org}/report`).set(root).expect(200)).body.data;
      expect(r.lastSentAt).toBeTruthy();
      expect(r.employees).toBeGreaterThan(0);
      const n = to(email).length;
      await api(app).post(`${base}/organizations/${w.org}/report`).set(root).expect(200);
      expect(to(email).length).toBe(n + 1);
      await api(app).post(`${base}/organizations/${w.org}/report`).set(w.as('boss')).expect(403);
    });

    it('shows and downloads the report for a month the Super admin picks; RYDO only', async () => {
      const now = new Date();
      const ym = (y: number, m: number) => new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
      const thisMonth = ym(now.getUTCFullYear(), now.getUTCMonth());
      const earlier = ym(now.getUTCFullYear(), now.getUTCMonth() - 3);
      const next = ym(now.getUTCFullYear(), now.getUTCMonth() + 1);

      const r = (await api(app).get(`${base}/organizations/${w.org}/report?month=${earlier}`).set(root).expect(200)).body.data;
      expect(r.month).toBe(earlier);
      expect(r.employees).toBeGreaterThan(0);
      expect((await api(app).get(`${base}/organizations/${w.org}/report?month=${thisMonth}`).set(root).expect(200)).body.data.month).toBe(thisMonth);
      await api(app).get(`${base}/organizations/${w.org}/report?month=${next}`).set(root).expect(400);
      await api(app).get(`${base}/organizations/${w.org}/report?month=2026-13`).set(root).expect(400);

      const file = await api(app).get(`${base}/organizations/${w.org}/report.csv?month=${earlier}`).set(root).expect(200);
      expect(file.headers['content-type']).toMatch(/text\/csv/);
      expect(file.headers['content-disposition']).toContain(`-rydo-report-${earlier}.csv`);
      const label = new Date(`${earlier}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      expect(file.text).toContain('"RYDO monthly report"');
      expect(file.text).toContain(`"Month","${label}"`);
      expect(file.text).toMatch(/"PEOPLE","Number"[\s\S]*"RIDES","Number"[\s\S]*"COMPANY ISSUES","Number"/);
      expect(file.text).toMatch(/"Employees on RYDO \(today\)","\d+"/);
      expect(await prisma.auditLog.count({ where: { organizationId: w.org, action: 'REPORT_EXPORTED', entityId: `monthly-${earlier}` } })).toBe(1);
      await api(app).get(`${base}/organizations/${w.org}/report.csv?month=${next}`).set(root).expect(400);

      // Not RYDO: an org admin cannot read or download any company's report, not even their own or another company's.
      await api(app).get(`${base}/organizations/${w.org}/report?month=${earlier}`).set(w.as('boss')).expect(403);
      await api(app).get(`${base}/organizations/${w.org}/report.csv`).set(w.as('boss')).expect(403);
      await api(app).get(`${base}/organizations/${w.org}/report.csv`).set(w.as('outsider', w.other)).expect(403);
      await api(app).get(`${base}/organizations/00000000-0000-4000-8000-000000000000/report.csv`).set(root).expect(404);
    });
  });

  describe('messages to org admins', () => {
    it('sends to the picked clients or to all, once per person, and keeps a history', async () => {
      await api(app).post(`${base}/broadcasts`).set(root).send({ subject: 'Hello', body: 'Short', audience: 'ALL' }).expect(400);
      await api(app).post(`${base}/broadcasts`).set(root).send({ subject: 'Hello', body: 'Planned maintenance on Sunday.', audience: 'SELECTED' }).expect(400);
      await api(app).post(`${base}/broadcasts`).set(w.as('boss')).send({ subject: 'Hello', body: 'Planned maintenance on Sunday.', audience: 'ALL' }).expect(403);
      const outsider = (await prisma.membership.findFirstOrThrow({ where: { organizationId: w.other, roles: { some: { role: 'ORG_ADMIN' } } }, include: { user: true } })).user.email;
      const before = to(outsider).length;
      const one = (await api(app).post(`${base}/broadcasts`).set(root).send({ subject: 'Your account', body: 'Only for this company, about its plan.', audience: 'SELECTED', organizationIds: [w.org] }).expect(201)).body.data;
      expect(one.clients).toBe(1);
      expect(to(outsider).length).toBe(before);
      const all = (await api(app).post(`${base}/broadcasts`).set(root).send({ subject: 'New feature', body: 'Monthly reports now arrive on the 1st.', audience: 'ALL' }).expect(201)).body.data;
      expect(all.clients).toBe(2);
      expect(to(outsider).at(-1)!.subject).toBe('New feature');
      const history = (await api(app).get(`${base}/broadcasts`).set(root).expect(200)).body.data;
      expect(history.map((h: { subject: string }) => h.subject)).toEqual(['New feature', 'Your account']);
      expect(history[1].clients).toHaveLength(1);
    });
  });

  describe('export and delete', () => {
    it('exports the company’s data for RYDO only', async () => {
      await api(app).get(`${base}/organizations/${w.other}/export`).set(w.as('outsider', w.other)).expect(403);
      const d = (await api(app).get(`${base}/organizations/${w.other}/export`).set(root).expect(200)).body.data;
      expect(d.company.name).toBeTruthy();
      expect(d.people.length).toBeGreaterThan(0);
      expect(d.people.every((p: { email: string }) => p.email)).toBe(true);
    });

    it('deletes a paused company after its name is typed, erases its people, and leaves the other company alone', async () => {
      const org = await prisma.organization.findUniqueOrThrow({ where: { id: w.other } });
      const users = (await prisma.membership.findMany({ where: { organizationId: w.other } })).map((m) => m.userId);
      await api(app).delete(`${base}/organizations/${w.other}`).set(root).send({ confirmName: org.name }).expect(409); // not paused
      await api(app).patch(`${base}/organizations/${w.other}`).set(root).send({ status: 'SUSPENDED' }).expect(200);
      await api(app).delete(`${base}/organizations/${w.other}`).set(root).send({ confirmName: 'wrong' }).expect(400);
      await api(app).delete(`${base}/organizations/${w.other}`).set(w.as('boss')).send({ confirmName: org.name }).expect(403);
      const ours = await prisma.membership.count({ where: { organizationId: w.org } });
      const r = (await api(app).delete(`${base}/organizations/${w.other}`).set(root).send({ confirmName: org.name.toUpperCase() }).expect(200)).body.data;
      expect(r).toEqual({ deleted: true, peopleErased: users.length });
      expect(await prisma.organization.findUnique({ where: { id: w.other } })).toBeNull();
      expect(await prisma.user.count({ where: { id: { in: users } } })).toBe(0);
      expect(await prisma.membership.count({ where: { organizationId: w.org } })).toBe(ours);
      const log = (await api(app).get(`${base}/audit?action=CLIENT_DELETED`).set(root).expect(200)).body.data;
      expect(log).toHaveLength(1);
    });
  });
});
