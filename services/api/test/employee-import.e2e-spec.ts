import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb, signIn } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { EmployeeImportService } from '../src/admin/employee-import.service';
import { buildWorld, World } from './world';

/** Adding many employees from a file: HR and the Org admin for their own company, the Super Admin for any client. */
describe('Import employees from a file', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;
  let root: { Authorization: string };
  const mine = '/api/v1/admin/members/import';
  const theirs = (orgId: string) => `/api/v1/admin/platform/organizations/${orgId}/employees/import`;

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'imp');
    await w.person('boss', ['ORG_ADMIN']);
    await prisma.department.createMany({ data: [{ organizationId: w.org, name: 'Engineering' }, { organizationId: w.org, name: 'Sales' }] });
    const staff = await prisma.user.create({ data: { email: 'owner@rydo.test', name: 'Owner' } });
    await prisma.platformAdmin.create({ data: { userId: staff.id, role: 'SUPER_ADMIN' } });
    root = { Authorization: `Bearer ${(await signIn(app, messages, 'owner@rydo.test')).accessToken}` };
  });
  afterAll(() => app.close());

  it('checks every row first and changes nothing on a dry run', async () => {
    const rows = [
      { name: 'Rahul Sharma', email: `rahul@${w.domain}`, employeeId: 'E1', team: 'engineering', designation: 'Engineer', office: 'office', phone: '+91 98765 43210', role: 'employee' },
      { name: 'Meera Iyer', email: `meera@gmail.com`, team: 'Sales' },
      { name: 'Anil', email: `anil@${w.domain}`, team: 'Marketing' },
      { name: 'Rahul Again', email: `RAHUL@${w.domain}` },
      { name: 'Priya Existing', email: w.emails.priya },
      { name: 'Nina Rao', email: `nina@${w.domain}`, role: 'hr' },
      { name: 'Om Das', email: `om@${w.domain}`, office: 'Moon base' },
    ];
    const res = await api(app).post(mine).set(w.as('hr')).send({ rows }).expect(200);
    const r = res.body.data;
    expect(r.dryRun).toBe(true);
    expect(r.rows.map((x: { status: string }) => x.status)).toEqual(['READY', 'ERROR', 'ERROR', 'ERROR', 'SKIPPED', 'ERROR', 'ERROR']);
    expect(r.rows[0]).toMatchObject({ line: 2, team: 'Engineering', role: 'employee' });
    expect(r.rows[1].problems.join(' ')).toContain(`@${w.domain}`);
    expect(r.rows[2].problems.join(' ')).toContain('Create missing teams');
    expect(r.rows[3].problems.join(' ')).toContain('line 2');
    expect(r.rows[4].problems).toEqual(['Already in this company.']);
    expect(r.rows[5].problems.join(' ')).toContain('Org admin');
    expect(r.rows[6].problems.join(' ')).toContain('Moon base');
    expect(r.counts).toEqual({ ready: 1, added: 0, skipped: 1, errors: 5 });
    expect(r.missingTeams).toEqual(['Marketing']);
    expect(await prisma.user.count({ where: { email: `rahul@${w.domain}` } })).toBe(0);
  });

  it('HR imports: active accounts in the right team, no password, a welcome email, and a line in the log', async () => {
    const rows = [
      { name: 'Rahul Sharma', email: `rahul@${w.domain}`, employeeId: 'E1', team: 'engineering', designation: 'Engineer', office: 'office', phone: '+91 98765 43210', managerEmail: w.emails.hr },
      { name: 'Sana Khan', email: `sana@${w.domain}`, team: 'Sales', role: 'Support' },
      { name: 'Bad Row', email: 'bad@gmail.com' },
    ];
    const r = (await api(app).post(mine).set(w.as('hr')).send({ rows, dryRun: false }).expect(200)).body.data;
    expect(r.counts).toMatchObject({ added: 2, errors: 1 });

    const rahul = await prisma.membership.findFirstOrThrow({ where: { organizationId: w.org, user: { email: `rahul@${w.domain}` } }, include: { user: true, roles: true, department: true } });
    expect(rahul).toMatchObject({ status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', employeeCode: 'E1', decidedById: w.ms.hr });
    expect(rahul.department?.name).toBe('Engineering');
    expect(rahul.roles.map((x) => x.role)).toEqual(['RIDER']);
    expect(rahul.user.passwordHash).toBeNull();
    expect(rahul.user.phone).toBe('9876543210');
    const reg = await prisma.employeeRegistration.findUniqueOrThrow({ where: { membershipId: rahul.id } });
    expect(reg).toMatchObject({ designation: 'Engineer', office: 'Office', department: 'Engineering', idLast4: null, managerEmail: w.emails.hr });
    const sana = await prisma.membership.findFirstOrThrow({ where: { user: { email: `sana@${w.domain}` } }, include: { roles: true } });
    expect(sana.roles.map((x) => x.role)).toEqual(['SUPPORT_AGENT']);

    // The welcome emails go out in a background job after the import answers; run that job's work here.
    expect(messages.sent.some((m) => m.to === `rahul@${w.domain}` && m.subject.includes('added to'))).toBe(false);
    const ids = (await prisma.membership.findMany({ where: { organizationId: w.org, user: { email: { in: [`rahul@${w.domain}`, `sana@${w.domain}`] } } }, select: { id: true } })).map((m) => m.id);
    expect(await app.get(EmployeeImportService).sendWelcome(w.org, ids)).toEqual({ sent: 2, failed: 0 });
    expect(messages.sent.some((m) => m.to === `rahul@${w.domain}` && m.subject.includes('added to') && m.text.includes('Engineering'))).toBe(true);
    // Another company's id is never emailed from this company's job.
    expect(await app.get(EmployeeImportService).sendWelcome(w.other, ids)).toEqual({ sent: 0, failed: 0 });
    expect(await prisma.auditLog.count({ where: { organizationId: w.org, action: 'EMPLOYEES_IMPORTED' } })).toBe(1);

    // The new person signs in with an email code and sees their work details.
    const { accessToken } = await signIn(app, messages, `rahul@${w.domain}`);
    const details = (await api(app).get('/api/v1/me/profile-details').set({ Authorization: `Bearer ${accessToken}`, 'x-org-id': w.org }).expect(200)).body.data;
    expect(details.work).toMatchObject({ employeeId: 'E1', designation: 'Engineer', department: 'Engineering' });

    // Importing the same file again adds nobody.
    const again = (await api(app).post(mine).set(w.as('hr')).send({ rows: rows.slice(0, 2), dryRun: false }).expect(200)).body.data;
    expect(again.counts).toMatchObject({ added: 0, skipped: 2 });
  });

  it('the Org admin may add HR and Ops people, but never another Org admin', async () => {
    const rows = [{ name: 'Nina Rao', email: `nina@${w.domain}`, role: 'HR' }, { name: 'Raj Mehta', email: `raj@${w.domain}`, role: 'org admin' }];
    const r = (await api(app).post(mine).set(w.as('boss')).send({ rows, dryRun: false }).expect(200)).body.data;
    expect(r.rows.map((x: { status: string }) => x.status)).toEqual(['ADDED', 'ERROR']);
    const nina = await prisma.membership.findFirstOrThrow({ where: { user: { email: `nina@${w.domain}` } }, include: { roles: true } });
    expect(nina.roles.map((x) => x.role)).toEqual(['HR_ADMIN']);
  });

  it('stops the whole import when it would go past the seat limit', async () => {
    const active = await prisma.membership.count({ where: { organizationId: w.org, status: 'ACTIVE' } });
    await prisma.organization.update({ where: { id: w.org }, data: { maxEmployees: active + 1 } });
    const rows = [{ name: 'Seat One', email: `s1@${w.domain}` }, { name: 'Seat Two', email: `s2@${w.domain}` }];
    const res = await api(app).post(mine).set(w.as('hr')).send({ rows, dryRun: false }).expect(409);
    expect(res.body.error.code).toBe('SEAT_LIMIT');
    expect(await prisma.user.count({ where: { email: { in: [`s1@${w.domain}`, `s2@${w.domain}`] } } })).toBe(0);
    await prisma.organization.update({ where: { id: w.org }, data: { maxEmployees: null } });
  });

  it('the Super Admin imports into any client, can add an Org admin and create missing teams (only for rows that are added)', async () => {
    const rows = [
      { name: 'Raj Mehta', email: `raj@${w.domain}`, role: 'Org Admin', team: 'Marketing' },
      { name: 'Tara Sen', email: `tara@${w.domain}`, team: 'marketing' },
      { name: 'Wrong Domain', email: 'x@gmail.com', team: 'Finance' },
    ];
    const noTeams = (await api(app).post(theirs(w.org)).set(root).send({ rows }).expect(200)).body.data;
    expect(noTeams.rows[0].problems.join(' ')).toContain('Create missing teams');
    expect(noTeams.missingTeams).toEqual(['Marketing']);

    const r = (await api(app).post(theirs(w.org)).set(root).send({ rows, dryRun: false, createTeams: true }).expect(200)).body.data;
    expect(r.counts).toMatchObject({ added: 2, errors: 1 });
    expect(r.newTeams).toEqual(['Marketing']);
    const teams = await prisma.department.findMany({ where: { organizationId: w.org }, select: { name: true } });
    expect(teams.map((t) => t.name).sort()).toEqual(['Engineering', 'Marketing', 'Sales']);
    const raj = await prisma.membership.findFirstOrThrow({ where: { user: { email: `raj@${w.domain}` } }, include: { roles: true, department: true } });
    expect(raj.roles.map((x) => x.role)).toEqual(['ORG_ADMIN']);
    expect(raj.department?.name).toBe('Marketing');
    expect(raj.decidedById).toBeNull();
  });

  it('HR can create missing teams from a file too, only in their own company', async () => {
    const rows = [{ name: 'Fin Person', email: `fin@${w.domain}`, team: 'Finance' }];
    const r = (await api(app).post(mine).set(w.as('hr')).send({ rows, dryRun: false, createTeams: true }).expect(200)).body.data;
    expect(r.newTeams).toEqual(['Finance']);
    expect(await prisma.department.count({ where: { organizationId: w.org, name: 'Finance' } })).toBe(1);
    expect(await prisma.department.count({ where: { organizationId: w.other, name: 'Finance' } })).toBe(0);
  });

  it('only HR, the Org admin and the Super Admin can import', async () => {
    const rows = [{ name: 'Zed Roy', email: `zed@${w.domain}` }];
    await api(app).post(mine).set(w.as('priya')).send({ rows }).expect(403);
    await api(app).post(mine).set(w.as('ops')).send({ rows }).expect(403);
    await api(app).post(theirs(w.org)).set(w.as('boss')).send({ rows }).expect(403);
    await api(app).post(mine).set(w.as('hr')).send({ rows: [] }).expect(400);
  });

  it('another company cannot import into this one: its import only adds people to itself', async () => {
    // The outsider's company header decides the company; a row with this company's domain is refused there.
    const rows = [{ name: 'Sneaky Person', email: `sneaky@${w.domain}` }];
    const r = (await api(app).post(mine).set(w.as('outsider', w.other)).send({ rows, dryRun: false }).expect(200)).body.data;
    expect(r.rows[0].status).toBe('ERROR');
    await api(app).post(mine).set(w.as('outsider', w.org)).send({ rows, dryRun: false }).expect(403);
    expect(await prisma.user.count({ where: { email: `sneaky@${w.domain}` } })).toBe(0);
  });
});
