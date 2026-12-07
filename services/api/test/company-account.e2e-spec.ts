import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/** The Org admin's Company profile: plan, seats, licences, bills and this month, for their own company only. */
describe('Company profile (Org admin)', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;
  const url = '/api/v1/admin/company-account';

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'acct');
    await w.person('boss', ['ORG_ADMIN']);
    await prisma.organization.update({ where: { id: w.org }, data: { planName: 'Growth', seatPrice: 150, maxEmployees: 50, details: { legalName: 'Acct Private Limited', pan: 'ABCDE1234F', gstin: '' } } });
    await prisma.department.create({ data: { organizationId: w.org, name: 'Engineering' } });
    const day = (s: string) => new Date(`${s}T00:00:00Z`);
    await prisma.invoice.createMany({
      data: [
        { organizationId: w.org, number: 'RYDO-T-0001', periodStart: day('2026-10-01'), periodEnd: day('2026-10-31'), seats: 9, seatPrice: 150, amount: 1350, dueAt: day('2026-11-15'), status: 'PAID', paidAt: new Date() },
        { organizationId: w.org, number: 'RYDO-T-0002', periodStart: day('2026-11-01'), periodEnd: day('2026-11-30'), seats: 9, seatPrice: 150, amount: 1350, dueAt: day('2020-01-01') },
        { organizationId: w.org, number: 'RYDO-T-0003', periodStart: day('2026-09-01'), periodEnd: day('2026-09-30'), seats: 9, seatPrice: 150, amount: 1350, dueAt: day('2026-10-15'), status: 'CANCELLED' },
        { organizationId: w.other, number: 'RYDO-T-0099', periodStart: day('2026-11-01'), periodEnd: day('2026-11-30'), seats: 2, seatPrice: 100, amount: 200, dueAt: day('2020-01-01') },
      ],
    });
    await prisma.companyIssue.create({ data: { organizationId: w.org, raisedById: w.users.boss, type: 'LICENCE', description: 'Please renew our licence soon.' } });
  });
  afterAll(() => app.close());

  it('shows plan, seats, licences, unpaid bills and this month', async () => {
    const d = (await api(app).get(url).set(w.as('boss')).expect(200)).body.data;
    expect(d.company).toMatchObject({ name: 'acct Co', teams: 1, offices: [{ name: 'Office', address: 'ORR', isDefault: true }], emailDomains: ['acct.test'] });
    expect(d.company.details).toEqual([{ key: 'legalName', label: 'Registered name', value: 'Acct Private Limited' }, { key: 'pan', label: 'PAN', value: 'ABCDE1234F' }]);
    expect(d.extras.map((x: { label: string }) => x.label)).toContain('Women-only rides');
    expect(d.plan).toMatchObject({ name: 'Growth', seatPrice: 150, billingCycle: 'MONTHLY' });
    expect(d.seats).toMatchObject({ limit: 50, pending: 0 });
    expect(d.seats.active).toBe(await prisma.membership.count({ where: { organizationId: w.org, status: 'ACTIVE' } }));
    expect(d.licences).toEqual([expect.objectContaining({ product: 'SHARE', label: 'RYDO Share', state: 'ACTIVE', daysLeft: null })]);
    expect(d.licences[0].includes.length).toBeGreaterThan(3);
    // Newest first; cancelled bills are hidden; a sent bill past its due date is overdue.
    expect(d.bills.map((b: { number: string; status: string }) => [b.number, b.status])).toEqual([['RYDO-T-0002', 'OVERDUE'], ['RYDO-T-0001', 'PAID']]);
    expect(d.due).toEqual({ count: 1, amount: 1350, overdue: 1 });
    expect(d.openIssues).toBe(1);
    expect(d.month).toMatchObject({ ridesOffered: expect.any(Number), tripsCompleted: 0, sharedKm: 0 });
    expect(d.month.from).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it('only the Org admin sees it', async () => {
    await api(app).get(url).set(w.as('hr')).expect(403);
    await api(app).get(url).set(w.as('ops')).expect(403);
    await api(app).get(url).set(w.as('priya')).expect(403);
  });

  it('another company sees only its own account, never this one', async () => {
    const theirs = (await api(app).get(url).set(w.as('outsider', w.other)).expect(200)).body.data;
    expect(theirs.company.name).toBe('acct Other');
    expect(theirs.bills.map((b: { number: string }) => b.number)).toEqual(['RYDO-T-0099']);
    expect(theirs.openIssues).toBe(0);
    await api(app).get(url).set(w.as('outsider', w.org)).expect(403);
  });
});
