import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/** Edit profile extras: work details, personal details, alternate contact. Each person sees and changes only their own. */
describe('Profile details', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'pd');
    await prisma.employeeRegistration.create({
      data: { organizationId: w.org, userId: w.users.priya, membershipId: w.ms.priya, fullName: 'Priya P', phone: '9876543210', idType: 'PAN', idLast4: '1234', employeeId: 'EMP-7', designation: 'Engineer', department: 'Tech', office: 'HQ', managerName: 'Ravi K', managerEmail: `ravi@${w.domain}` },
    });
  });
  afterAll(() => app.close());

  it('shows the work details from sign-up and empty personal ones', async () => {
    const d = (await api(app).get('/api/v1/me/profile-details').set(w.as('priya')).expect(200)).body.data;
    expect(d.work).toMatchObject({ employeeId: 'EMP-7', designation: 'Engineer', department: 'Tech', office: 'HQ', managerName: 'Ravi K', editable: true });
    expect(d.personal).toEqual({ dateOfBirth: null, bloodGroup: null, homeAddress: null });
  });

  it('saves personal details and an alternate contact, and clears with an empty box', async () => {
    const d = (await api(app).patch('/api/v1/me/profile-details').set(w.as('priya')).send({
      work: { designation: 'Senior Engineer' },
      personal: { dateOfBirth: '1995-04-21', bloodGroup: 'O+', homeAddress: '12 Lake Road, Bengaluru' },
      alternate: { altPhone: '+91 99000 11122', personalEmail: 'Priya.Home@Gmail.com' },
    }).expect(200)).body.data;
    expect(d.work.designation).toBe('Senior Engineer');
    expect(d.personal).toEqual({ dateOfBirth: '1995-04-21', bloodGroup: 'O+', homeAddress: '12 Lake Road, Bengaluru' });
    expect(d.alternate).toEqual({ altPhone: '+91 99000 11122', personalEmail: 'priya.home@gmail.com' });
    const c = (await api(app).patch('/api/v1/me/profile-details').set(w.as('priya')).send({ personal: { homeAddress: '' } }).expect(200)).body.data;
    expect(c.personal.homeAddress).toBeNull();
    expect(c.personal.bloodGroup).toBe('O+');
  });

  it('checks the values', async () => {
    const bad = await api(app).patch('/api/v1/me/profile-details').set(w.as('priya')).send({ personal: { bloodGroup: 'Z', dateOfBirth: '2999-01-01' }, alternate: { personalEmail: 'nope' } });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(['personal.bloodGroup', 'personal.dateOfBirth', 'alternate.personalEmail']));
    const mgr = await api(app).patch('/api/v1/me/profile-details').set(w.as('priya')).send({ work: { managerEmail: 'boss@elsewhere.com' } });
    expect(mgr.status).toBe(400);
  });

  it('without sign-up details, work details come from the company and cannot be changed here', async () => {
    const d = (await api(app).get('/api/v1/me/profile-details').set(w.as('arjun')).expect(200)).body.data;
    expect(d.work.editable).toBe(false);
    await api(app).patch('/api/v1/me/profile-details').set(w.as('arjun')).send({ work: { designation: 'CEO' } }).expect(409);
  });

  it('nobody reads someone else; another company is a different profile', async () => {
    const other = (await api(app).get('/api/v1/me/profile-details').set(w.as('arjun')).expect(200)).body.data;
    expect(other.personal.bloodGroup).toBeNull();
    await api(app).get('/api/v1/me/profile-details').set(w.as('outsiderRider', w.org)).expect(403);
  });
});
