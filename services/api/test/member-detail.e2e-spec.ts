import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, HOME, MID, OFFICE, tomorrow, World } from './world';

/** HR's page for one employee: full details, corrections, and pausing offering or booking rides for a while. */
describe('Employee detail and pauses', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;
  const url = (key: string, rest = '') => `/api/v1/admin/members/${w.ms[key]}${rest}`;
  const search = () => ({ pickup: { label: 'Stop', ...MID }, drop: { label: 'Office', ...OFFICE }, date: tomorrow, fromTime: '08:00', toTime: '09:30' });

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'mem');
    await w.person('boss', ['ORG_ADMIN']);
    const eng = await prisma.department.create({ data: { organizationId: w.org, name: 'Engineering' } });
    await prisma.membership.update({ where: { id: w.ms.driver }, data: { departmentId: eng.id } });
    await prisma.employeeRegistration.create({ data: { organizationId: w.org, membershipId: w.ms.driver, userId: w.users.driver, fullName: 'driver person', designation: 'Engineer', office: 'Office', employeeId: 'E7' } });
  });
  afterAll(() => app.close());

  it('shows one person in full: work details, team, car and numbers', async () => {
    const d = (await api(app).get(url('driver')).set(w.as('hr')).expect(200)).body.data;
    expect(d).toMatchObject({ name: 'driver person', status: 'ACTIVE', roles: ['RIDER', 'DRIVER'], team: { name: 'Engineering' }, work: { employeeId: 'E7', designation: 'Engineer', office: 'Office' } });
    expect(d.driver.vehicles[0]).toMatchObject({ carType: 'SEDAN', make: 'Honda', model: 'City', plateNumber: 'KA 01 EE 0001', seats: 3, hasAc: true });
    expect(d.numbers).toMatchObject({ ridesOffered: 1, tripsTaken: 0 });
    expect(d.pauses).toMatchObject({ offer: { on: false }, book: { on: false } });
  });

  it('HR corrects work details; the manager must be a colleague; it is logged', async () => {
    const d = (await api(app).patch(url('kiran', '/details')).set(w.as('hr')).send({ name: 'Kiran Rao', designation: 'Analyst', office: 'Office', managerEmail: w.emails.hr }).expect(200)).body.data;
    expect(d).toMatchObject({ name: 'Kiran Rao', work: { designation: 'Analyst', office: 'Office', managerEmail: w.emails.hr } });
    await api(app).patch(url('kiran', '/details')).set(w.as('hr')).send({ managerEmail: 'boss@gmail.com' }).expect(400);
    await api(app).patch(url('kiran', '/details')).set(w.as('hr')).send({}).expect(400);
    const cleared = (await api(app).patch(url('kiran', '/details')).set(w.as('hr')).send({ designation: '' }).expect(200)).body.data;
    expect(cleared.work.designation).toBeNull();
    expect(await prisma.auditLog.count({ where: { organizationId: w.org, action: 'MEMBER_DETAILS_CHANGED', entityId: w.ms.kiran } })).toBe(2);
  });

  it('pausing offering hides the driver\'s rides and stops new ones; lifting it brings them back', async () => {
    expect((await api(app).post('/api/v1/rides/search').set(w.as('kiran')).send(search()).expect(200)).body.data).toHaveLength(1);
    const d = (await api(app).post(url('driver', '/pause')).set(w.as('hr')).send({ feature: 'OFFER', days: 7, reason: 'Two late cancels this week' }).expect(200)).body.data;
    expect(d.pauses.offer.on).toBe(true);
    expect(d.pauses.reason).toBe('Two late cancels this week');
    expect(messages.sent.some((m) => m.to === w.emails.driver && m.subject.includes('Offering rides is paused'))).toBe(true);
    expect((await api(app).post('/api/v1/rides/search').set(w.as('kiran')).send(search()).expect(200)).body.data).toHaveLength(0);
    const plan = { vehicleId: w.vehicleId, origin: { label: 'Home', ...HOME }, destination: { label: 'Office', ...OFFICE }, departTime: '09:00', daysOfWeek: [1, 2, 3], seats: 2 };
    const refused = await api(app).post('/api/v1/ride-plans').set(w.as('driver')).send(plan).expect(403);
    expect(refused.body.error.code).toBe('FEATURE_PAUSED');
    // Booking still works for the driver; only offering is paused.
    expect((await api(app).get(url('driver')).set(w.as('hr')).expect(200)).body.data.pauses.book.on).toBe(false);
    await api(app).post(url('driver', '/resume')).set(w.as('hr')).send({ feature: 'OFFER' }).expect(200);
    expect((await api(app).post('/api/v1/rides/search').set(w.as('kiran')).send(search()).expect(200)).body.data).toHaveLength(1);
  });

  it('pausing booking stops ride requests until lifted, and an ended pause no longer counts', async () => {
    await api(app).post(url('kiran', '/pause')).set(w.as('boss')).send({ feature: 'BOOK', days: null, reason: 'Repeated no-shows' }).expect(200);
    const res = await api(app).post(`/api/v1/rides/${w.rideId}/requests`).set(w.as('kiran')).send({ pickup: { label: 'Stop', ...MID }, drop: { label: 'Office', ...OFFICE } }).expect(403);
    expect(res.body.error.code).toBe('FEATURE_PAUSED');
    await prisma.membership.update({ where: { id: w.ms.kiran }, data: { bookPausedUntil: new Date(Date.now() - 1000) } });
    expect((await api(app).get(url('kiran')).set(w.as('hr')).expect(200)).body.data.pauses.book.on).toBe(false);
    await api(app).post(`/api/v1/rides/${w.rideId}/requests`).set(w.as('kiran')).send({ pickup: { label: 'Stop', ...MID }, drop: { label: 'Office', ...OFFICE } }).expect(201);
  });

  it('refuses bad pauses: yourself, admin accounts, riders who ask, no reason', async () => {
    await api(app).post(url('hr', '/pause')).set(w.as('hr')).send({ feature: 'BOOK', days: 1, reason: 'Testing myself' }).expect(409);
    await api(app).post(url('ops', '/pause')).set(w.as('hr')).send({ feature: 'BOOK', days: 1, reason: 'Admin account' }).expect(409);
    await api(app).post(url('arjun', '/pause')).set(w.as('priya')).send({ feature: 'BOOK', days: 1, reason: 'Not allowed' }).expect(403);
    await api(app).post(url('arjun', '/pause')).set(w.as('hr')).send({ feature: 'BOOK', days: 1, reason: 'no' }).expect(400);
    await api(app).post(url('arjun', '/pause')).set(w.as('hr')).send({ feature: 'BOOK', days: 2, reason: 'Two days is not a choice' }).expect(400);
  });

  it('lists a team\'s people and counts teams per office', async () => {
    const eng = await prisma.department.findFirstOrThrow({ where: { organizationId: w.org, name: 'Engineering' } });
    const people = (await api(app).get(`/api/v1/admin/members?team=${eng.id}`).set(w.as('hr')).expect(200)).body.data;
    expect(people.map((p: { name: string }) => p.name)).toEqual(['driver person']);
    const noTeam = (await api(app).get('/api/v1/admin/members?team=none&status=ACTIVE').set(w.as('hr')).expect(200)).body.data;
    expect(noTeam.some((p: { name: string }) => p.name === 'driver person')).toBe(false);
    const inOffice = (await api(app).get('/api/v1/admin/members?office=office').set(w.as('hr')).expect(200)).body.data;
    expect(inOffice.map((p: { name: string }) => p.name).sort()).toEqual(['Kiran Rao', 'driver person']);

    const all = (await api(app).get('/api/v1/admin/departments').set(w.as('hr')).expect(200)).body;
    expect(all.data).toEqual([{ id: eng.id, name: 'Engineering', members: 1 }]);
    expect(all.meta.noTeam).toBeGreaterThan(0);
    const elsewhere = (await api(app).get('/api/v1/admin/departments?office=Moon%20base').set(w.as('hr')).expect(200)).body;
    expect(elsewhere.data[0].members).toBe(0);
    expect(elsewhere.meta.noTeam).toBe(0);
  });

  it('one employee\'s history shows only changes about them, never who blocked them', async () => {
    await prisma.auditLog.create({ data: { organizationId: w.org, actorUserId: w.users.priya, action: 'USER_BLOCKED', entityType: 'membership', entityId: w.ms.kiran } });
    const hist = (await api(app).get(`/api/v1/admin/audit?memberId=${w.ms.kiran}`).set(w.as('hr')).expect(200)).body.data;
    const actions = hist.map((r: { action: string }) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['MEMBER_DETAILS_CHANGED', 'MEMBER_FEATURE_PAUSED']));
    expect(actions).not.toContain('USER_BLOCKED');
    expect(hist.every((r: { entityId: string }) => r.entityId === w.ms.kiran)).toBe(true);
    // The driver's history also has their driver-profile changes.
    const driverProfile = await prisma.driverProfile.findUniqueOrThrow({ where: { membershipId: w.ms.driver } });
    await prisma.auditLog.create({ data: { organizationId: w.org, action: 'DRIVER_VERIFIED', entityType: 'driver_profile', entityId: driverProfile.id } });
    expect((await api(app).get(`/api/v1/admin/audit?memberId=${w.ms.driver}`).set(w.as('hr')).expect(200)).body.data.map((r: { action: string }) => r.action)).toEqual(expect.arrayContaining(['DRIVER_VERIFIED', 'MEMBER_FEATURE_PAUSED']));
    await api(app).get(`/api/v1/admin/audit?memberId=${w.ms.kiran}`).set(w.as('ops')).expect(403);
  });

  it('another company never sees, edits or pauses this company\'s people', async () => {
    await api(app).get(`/api/v1/admin/audit?memberId=${w.ms.driver}`).set(w.as('outsider', w.other)).expect(404);
    await api(app).get(url('driver')).set(w.as('outsider', w.other)).expect(404);
    await api(app).patch(url('driver', '/details')).set(w.as('outsider', w.other)).send({ designation: 'Hacked' }).expect(404);
    await api(app).post(url('driver', '/pause')).set(w.as('outsider', w.other)).send({ feature: 'OFFER', days: 1, reason: 'Not my company' }).expect(404);
    await api(app).post(url('driver', '/resume')).set(w.as('outsider', w.other)).send({ feature: 'OFFER' }).expect(404);
    const eng = await prisma.department.findFirstOrThrow({ where: { organizationId: w.org, name: 'Engineering' } });
    expect((await api(app).get(`/api/v1/admin/members?team=${eng.id}`).set(w.as('outsider', w.other)).expect(200)).body.data).toEqual([]);
    expect((await prisma.membership.findUniqueOrThrow({ where: { id: w.ms.driver } })).offerPausedAt).toBeNull();
  });
});
