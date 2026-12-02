import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb, signIn } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/** HR adds a new person straight onto the company support team, with the full employee details form. */
describe('Add a support person', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const details = (email: string) => ({
    fullName: 'Meena Rao',
    email,
    phone: '98765 43210',
    idType: 'AADHAAR',
    idLast4: '4321',
    employeeId: 'SUP-001',
    designation: 'Support lead',
    department: 'Customer care',
    office: 'Office',
    managerName: 'Hr Person',
    managerEmail: w.emails.hr,
  });

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'sadd');
  });
  afterAll(() => app.close());

  it('HR adds a support person: active at once, Support role only, details kept, welcome email sent', async () => {
    const email = `meena@${w.domain}`;
    const res = await api(app).post('/api/v1/admin/members/support').set(w.as('hr')).send(details(email)).expect(201);
    expect(res.body.data).toMatchObject({ status: 'ACTIVE', roles: ['SUPPORT_AGENT'] });

    const m = await prisma.membership.findUniqueOrThrow({ where: { id: res.body.data.id }, include: { roles: true, user: true } });
    expect(m.organizationId).toBe(w.org);
    expect(m.joinedVia).toBe('ADDED_BY_ADMIN');
    expect(m.roles.map((r) => r.role)).toEqual(['SUPPORT_AGENT']);
    expect(m.user.passwordHash).toBeNull();
    expect(m.user.phone).toBe('9876543210');
    const reg = await prisma.employeeRegistration.findUniqueOrThrow({ where: { membershipId: m.id } });
    expect(reg).toMatchObject({ employeeId: 'SUP-001', designation: 'Support lead', department: 'Customer care', office: 'Office', idLast4: '4321' });
    expect(messages.sent.some((x) => x.to === email && x.subject.includes('support team'))).toBe(true);

    // They now handle support, and can sign in with an email code and work issues.
    const who = (await api(app).get('/api/v1/admin/members/support').set(w.as('hr')).expect(200)).body.data;
    expect(who.by).toBe('SUPPORT_AGENT');
    expect(who.people.map((p: { membershipId: string }) => p.membershipId)).toContain(m.id);
    const { accessToken } = await signIn(app, messages, email);
    await api(app).get('/api/v1/admin/issues').set({ Authorization: `Bearer ${accessToken}`, 'x-org-id': w.org }).expect(200);
  });

  it('refuses an email outside the company domain, an email that already has an account, and missing details', async () => {
    const wrongDomain = await api(app).post('/api/v1/admin/members/support').set(w.as('hr')).send(details('meena@gmail.com'));
    expect(wrongDomain.status).toBe(400);
    expect(wrongDomain.body.error.fields.email).toBeDefined();
    await api(app).post('/api/v1/admin/members/support').set(w.as('hr')).send(details(w.emails.priya)).expect(409);
    await api(app).post('/api/v1/admin/members/support').set(w.as('hr')).send({ email: `x@${w.domain}`, fullName: 'X Y' }).expect(400);
  });

  it('only HR and the Org admin can add one', async () => {
    await api(app).post('/api/v1/admin/members/support').set(w.as('priya')).send(details(`a1@${w.domain}`)).expect(403);
    await api(app).post('/api/v1/admin/members/support').set(w.as('ops')).send(details(`a2@${w.domain}`)).expect(403);
  });

  it('another company cannot add a support person here, nor see the one HR added', async () => {
    // Not a member of this company: refused.
    await api(app).post('/api/v1/admin/members/support').set(w.as('outsider', w.org)).send(details(`a3@${w.domain}`)).expect(403);
    // In their own company, our domain is not theirs.
    await api(app).post('/api/v1/admin/members/support').set(w.as('outsider', w.other)).send({ ...details(`a4@${w.domain}`), managerEmail: w.emails.outsider }).expect(400);
    const theirs = (await api(app).get('/api/v1/admin/members').set(w.as('outsider', w.other)).expect(200)).body.data as { email: string }[];
    expect(theirs.map((x) => x.email)).not.toContain(`meena@${w.domain}`);
  });
});
