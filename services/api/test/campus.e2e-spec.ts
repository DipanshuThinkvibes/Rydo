import { INestApplication } from '@nestjs/common';
import { OrgRole } from '@prisma/client';
import { api, createApp, FakeMessages, resetDb, signIn } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';

const iso = (daysFromNow: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + daysFromNow * 86_400_000));
const C = '/api/v1/admin/campus';

/** RYDO Campus, Phase 1: set up the institute. */
describe('Campus setup', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let school: string;
  let other: string;
  let company: string;
  let root: { Authorization: string };
  const tokens: Record<string, string> = {};
  const as = (key: string, orgId = school) => ({ Authorization: `Bearer ${tokens[key]}`, 'x-org-id': orgId });

  async function person(key: string, orgId: string, domain: string, roles: OrgRole[]) {
    const user = await prisma.user.create({ data: { email: `${key}@${domain}`, name: `${key} person` } });
    await prisma.membership.create({ data: { organizationId: orgId, userId: user.id, status: 'ACTIVE', roles: { create: roles.map((role) => ({ role })) } } });
    tokens[key] = (await signIn(app, messages, `${key}@${domain}`)).accessToken;
  }

  const goodBus = (n: string, plate: string, seats = 40) => ({ number: n, plateNumber: plate, seats, hasCctv: true, hasGps: true, fitnessUntil: iso(200), insuranceUntil: iso(200), permitUntil: iso(200), pucUntil: iso(100) });
  const stop = (name: string, pickupTime: string, dropTime: string) => ({ name, lat: 26.9, lng: 75.8, pickupTime, dropTime });

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    school = (await prisma.organization.create({ data: { name: 'Greenfield School', slug: 'greenfield', kind: 'SCHOOL', emailDomains: ['greenfield.test'], status: 'ACTIVE', features: { share: false, campus: true }, licenses: { create: [{ product: 'CAMPUS', seatLimit: 3, vehicleLimit: 2 }] } } })).id;
    other = (await prisma.organization.create({ data: { name: 'Aravali Public School', slug: 'aravali', kind: 'SCHOOL', emailDomains: ['aravali.test'], status: 'ACTIVE', features: { share: false, campus: true }, licenses: { create: [{ product: 'CAMPUS' }] } } })).id;
    company = (await prisma.organization.create({ data: { name: 'Thinkvibes', slug: 'thinkvibes', emailDomains: ['tv.test'], status: 'ACTIVE', licenses: { create: [{ product: 'SHARE' }] } } })).id;
    await person('sunita', school, 'greenfield.test', ['ORG_ADMIN', 'TRANSPORT_INCHARGE']);
    await person('principal', school, 'greenfield.test', ['PRINCIPAL']);
    await person('front', school, 'greenfield.test', ['FRONT_OFFICE']);
    await person('ravi', other, 'aravali.test', ['ORG_ADMIN', 'TRANSPORT_INCHARGE']);
    await person('vivek', company, 'tv.test', ['ORG_ADMIN', 'HR_ADMIN']);
    const staff = await prisma.user.create({ data: { email: 'owner@rydo.test', name: 'Owner' } });
    await prisma.platformAdmin.create({ data: { userId: staff.id, role: 'SUPER_ADMIN' } });
    root = { Authorization: `Bearer ${(await signIn(app, messages, 'owner@rydo.test')).accessToken}` };
  });
  afterAll(() => app.close());

  describe('licences follow the kind of client', () => {
    it('a company cannot hold Campus, and a school cannot hold Share or Enterprise', async () => {
      const lic = (org: string, p: string) => `/api/v1/admin/platform/organizations/${org}/licenses/${p}`;
      expect((await api(app).put(lic(company, 'CAMPUS')).set(root).send({ expiresAt: null }).expect(400)).body.error.code).toBe('PRODUCT_NOT_ALLOWED');
      expect((await api(app).put(lic(school, 'SHARE')).set(root).send({ expiresAt: null }).expect(400)).body.error.code).toBe('PRODUCT_NOT_ALLOWED');
      expect((await api(app).put(lic(school, 'ENTERPRISE')).set(root).send({ expiresAt: null }).expect(400)).body.error.code).toBe('PRODUCT_NOT_ALLOWED');
    });

    it('renewing Campus keeps or changes the student and bus limits', async () => {
      const lic = `/api/v1/admin/platform/organizations/${school}/licenses/CAMPUS`;
      const kept = (await api(app).put(lic).set(root).send({ expiresAt: iso(300) }).expect(200)).body.data;
      expect(kept).toMatchObject({ seatLimit: 3, vehicleLimit: 2 });
    });

    it('onboarding a school issues only Campus and makes the first admin the transport in-charge', async () => {
      const res = await api(app)
        .post('/api/v1/admin/platform/clients')
        .set(root)
        .send({
          kind: 'SCHOOL',
          company: { name: 'Greenfield College', slug: 'gfc', emailDomains: ['gfc.test'] },
          contact: { name: 'Office', email: 'office@gfc.test' },
          admin: { name: 'Meera', email: 'meera@gfc.test' },
          sendWelcome: false,
        })
        .expect(201);
      const id = res.body.data.id;
      const lics = await prisma.license.findMany({ where: { organizationId: id } });
      expect(lics.map((l) => l.product)).toEqual(['CAMPUS']);
      const roles = await prisma.membershipRole.findMany({ where: { membershipId: res.body.data.adminMembershipId } });
      expect(roles.map((r) => r.role).sort()).toEqual(['ORG_ADMIN', 'TRANSPORT_INCHARGE']);
      // A company cannot switch Campus on in the wizard.
      await api(app)
        .post('/api/v1/admin/platform/clients')
        .set(root)
        .send({ company: { name: 'Acme', slug: 'acme', emailDomains: ['acme.test'] }, contact: { name: 'A', email: 'a@acme.test' }, admin: { name: 'A', email: 'a@acme.test' }, features: { campus: true }, sendWelcome: false })
        .expect(400);
    });

    it('a company has no Campus screens, and the session shows each client its kind', async () => {
      expect((await api(app).get(`${C}/buses`).set(as('vivek', company)).expect(403)).body.error.code).toBe('FEATURE_OFF');
      const me = (await api(app).get('/api/v1/me').set(as('sunita')).expect(200)).body.data;
      expect(me.memberships[0].organization).toMatchObject({ kind: 'SCHOOL', features: { campus: true, share: false } });
    });
  });

  describe('roles', () => {
    it('the principal only looks; front office cannot change buses', async () => {
      await api(app).get(`${C}/buses`).set(as('principal')).expect(200);
      await api(app).post(`${C}/buses`).set(as('principal')).send(goodBus('Bus 9', 'RJ14 PA 9999')).expect(403);
      await api(app).post(`${C}/buses`).set(as('front')).send(goodBus('Bus 9', 'RJ14 PA 9999')).expect(403);
    });
  });

  let bus7: string;
  let bus3: string;
  let driver: string;
  let attendant: string;
  let route7: string;
  let stops: string[] = [];

  describe('buses and staff', () => {
    it('adds buses up to the licence limit and refuses a second bus with the same plate', async () => {
      bus7 = (await api(app).post(`${C}/buses`).set(as('sunita')).send(goodBus('Bus 7', 'rj14 pa 7009', 2)).expect(201)).body.data.id;
      await api(app).post(`${C}/buses`).set(as('sunita')).send(goodBus('Bus 8', 'RJ14 PA 7009')).expect(409);
      bus3 = (await api(app).post(`${C}/buses`).set(as('sunita')).send({ ...goodBus('Bus 3', 'RJ14 PA 3003'), insuranceUntil: iso(-1) }).expect(201)).body.data.id;
      expect((await api(app).post(`${C}/buses`).set(as('sunita')).send(goodBus('Bus 4', 'RJ14 PA 4004')).expect(409)).body.error.code).toBe('SEAT_LIMIT');
      const list = (await api(app).get(`${C}/buses`).set(as('sunita')).expect(200)).body.data;
      expect(list.find((b: { id: string }) => b.id === bus7)).toMatchObject({ plateNumber: 'RJ14 PA 7009', problems: [] });
      expect(list.find((b: { id: string }) => b.id === bus3).problems[0]).toMatch(/insurance ended/);
    });

    it('a driver needs a licence; an attendant with an email gets an app sign-in', async () => {
      await api(app).post(`${C}/staff`).set(as('sunita')).send({ kind: 'DRIVER', name: 'Suresh Meena', phone: '98290 11111' }).expect(400);
      driver = (await api(app).post(`${C}/staff`).set(as('sunita')).send({ kind: 'DRIVER', name: 'Suresh Meena', phone: '98290 11111', licenceNumber: 'RJ14 2011 0001', licenceUntil: iso(400) }).expect(201)).body.data.id;
      attendant = (await api(app).post(`${C}/staff`).set(as('sunita')).send({ kind: 'ATTENDANT', name: 'Sunita Devi', phone: '98290 22222', email: 'sunita.devi@greenfield.test', policeCheck: 'VERIFIED' }).expect(201)).body.data.id;
      const s = await prisma.campusStaff.findUniqueOrThrow({ where: { id: attendant }, include: {} });
      const roles = await prisma.membershipRole.findMany({ where: { membershipId: s.membershipId! } });
      expect(roles.map((r) => r.role)).toEqual(['ATTENDANT']);
    });
  });

  describe('routes, stops and crew', () => {
    it('creates a route with stops in morning order and reorders them', async () => {
      route7 = (await api(app).post(`${C}/routes`).set(as('sunita')).send({ name: 'Route 7 Vaishali Nagar' }).expect(201)).body.data.id;
      await api(app).post(`${C}/routes`).set(as('sunita')).send({ name: 'Route 7 Vaishali Nagar' }).expect(409);
      await api(app).post(`${C}/routes/${route7}/stops`).set(as('sunita')).send(stop('Amrapali Marg', '07:05', '14:34')).expect(201);
      await api(app).post(`${C}/routes/${route7}/stops`).set(as('sunita')).send(stop('Chitrakoot', '07:15', '14:10')).expect(201);
      const r = (await api(app).post(`${C}/routes/${route7}/stops`).set(as('sunita')).send(stop('Queens Road', '07:25', '14:02')).expect(201)).body.data;
      stops = r.stops.map((s: { id: string }) => s.id);
      expect(r.stops.map((s: { position: number }) => s.position)).toEqual([1, 2, 3]);
      await api(app).put(`${C}/routes/${route7}/stop-order`).set(as('sunita')).send({ stopIds: [stops[0], stops[1]] }).expect(400);
      const re = (await api(app).put(`${C}/routes/${route7}/stop-order`).set(as('sunita')).send({ stopIds: [stops[2], stops[0], stops[1]] }).expect(200)).body.data;
      expect(re.stops.map((s: { name: string }) => s.name)).toEqual(['Queens Road', 'Amrapali Marg', 'Chitrakoot']);
      await api(app).post(`${C}/routes/${route7}/stops`).set(as('sunita')).send(stop('Bad time', '7:5', '14:00')).expect(400);
    });

    it('refuses a crew that cannot run, with the reasons', async () => {
      const res = await api(app).put(`${C}/routes/${route7}/crew`).set(as('sunita')).send({ busId: bus3, driverId: driver, attendantId: attendant }).expect(409);
      expect(res.body.error.code).toBe('CREW_BLOCKED');
      expect(res.body.error.message).toMatch(/insurance ended/);
      expect(res.body.error.message).toMatch(/Suresh Meena's police check is pending/);
      // A driver in the attendant seat is refused too.
      expect((await api(app).put(`${C}/routes/${route7}/crew`).set(as('sunita')).send({ busId: bus7, driverId: driver, attendantId: driver }).expect(409)).body.error.message).toMatch(/not an attendant/);
    });

    it('accepts the crew once the police check is verified, and refuses the same bus on a second route', async () => {
      await api(app).patch(`${C}/staff/${driver}`).set(as('sunita')).send({ kind: 'DRIVER', name: 'Suresh Meena', phone: '98290 11111', licenceNumber: 'RJ14 2011 0001', licenceUntil: iso(400), policeCheck: 'VERIFIED' }).expect(200);
      const r = (await api(app).put(`${C}/routes/${route7}/crew`).set(as('sunita')).send({ busId: bus7, driverId: driver, attendantId: attendant }).expect(200)).body.data;
      expect(r).toMatchObject({ ready: true, problems: [], bus: { number: 'Bus 7' } });
      const r12 = (await api(app).post(`${C}/routes`).set(as('sunita')).send({ name: 'Route 12 Jagatpura' }).expect(201)).body.data.id;
      expect((await api(app).put(`${C}/routes/${r12}/crew`).set(as('sunita')).send({ busId: bus7, driverId: null, attendantId: null }).expect(409)).body.error.message).toMatch(/Bus 7 already runs Route 7/);
      await api(app).delete(`${C}/routes/${r12}`).set(as('sunita')).expect(200);
    });

    it('a person on leave is blocked from the roster', async () => {
      await api(app).put(`${C}/staff/${attendant}/leave`).set(as('sunita')).send({ from: iso(0), until: iso(2) }).expect(200);
      const list = (await api(app).get(`${C}/routes`).set(as('sunita')).expect(200)).body.data;
      expect(list[0].problems.join(' ')).toMatch(/Sunita Devi is on leave/);
      await api(app).put(`${C}/staff/${attendant}/leave`).set(as('sunita')).send({ from: null, until: null }).expect(200);
    });
  });

  let aarav: string;
  describe('students and parents', () => {
    it('adds students up to the bus seats and the licence', async () => {
      aarav = (await api(app).post(`${C}/students`).set(as('front')).send({ admissionNo: 'GF-101', name: 'Aarav Mehta', className: '4', section: 'B', stopId: stops[0], staffNote: 'Inhaler in bag' }).expect(201)).body.data.id;
      await api(app).post(`${C}/students`).set(as('front')).send({ admissionNo: 'GF-102', name: 'Siya Mehta', className: 'LKG', stopId: stops[0] }).expect(201);
      // Bus 7 has 2 seats.
      expect((await api(app).post(`${C}/students`).set(as('front')).send({ admissionNo: 'GF-103', name: 'Dev Malhotra', className: '2', stopId: stops[1] }).expect(409)).body.error.code).toBe('ROUTE_FULL');
      await api(app).post(`${C}/students`).set(as('front')).send({ admissionNo: 'GF-103', name: 'Dev Malhotra', className: '2' }).expect(201);
      // The licence covers 3 students.
      expect((await api(app).post(`${C}/students`).set(as('front')).send({ admissionNo: 'GF-104', name: 'Tanya', className: '6' }).expect(409)).body.error.code).toBe('SEAT_LIMIT');
      await api(app).post(`${C}/students`).set(as('front')).send({ admissionNo: 'GF-101', name: 'Copy', className: '4' }).expect(409);
      const list = await api(app).get(`${C}/students`).set(as('principal')).expect(200);
      expect(list.body.meta).toMatchObject({ seatLimit: 3, seatsUsed: 3 });
      expect(list.body.data.find((s: { name: string }) => s.name === 'Siya Mehta')).toMatchObject({ needsHandoverCode: true, route: { name: 'Route 7 Vaishali Nagar' } });
    });

    it('moving a child within the same full route is allowed', async () => {
      await api(app).patch(`${C}/students/${aarav}`).set(as('front')).send({ admissionNo: 'GF-101', name: 'Aarav Mehta', className: '4', section: 'B', stopId: stops[1], staffNote: 'Inhaler in bag' }).expect(200);
    });

    it('a stop with students cannot be deleted', async () => {
      expect((await api(app).delete(`${C}/stops/${stops[1]}`).set(as('sunita')).expect(409)).body.error.code).toBe('STOP_IN_USE');
    });

    it('invites a parent, who can then sign in; removing access signs them out at once', async () => {
      await api(app).post(`${C}/students/${aarav}/guardians`).set(as('front')).send({ name: 'Neha Mehta', relation: 'Mother', email: 'neha@gmail.test', isPrimary: true }).expect(201);
      expect(messages.sent.some((m) => m.to === 'neha@gmail.test' && /follow Aarav Mehta/.test(m.subject))).toBe(true);
      const parent = await signIn(app, messages, 'neha@gmail.test');
      expect(parent.memberships[0].roles).toEqual(['PARENT']);
      const parents = (await api(app).get(`${C}/parents`).set(as('sunita')).expect(200)).body;
      expect(parents.data[0]).toMatchObject({ email: 'neha@gmail.test', status: 'INVITED', joined: true });
      await api(app).post(`${C}/guardians/${parents.data[0].id}/approve`).set(as('front')).expect(200);
      await api(app).post(`${C}/guardians/${parents.data[0].id}/remove`).set(as('front')).expect(200);
      const sessions = await prisma.session.findMany({ where: { user: { email: 'neha@gmail.test' } } });
      expect(sessions.every((s) => s.revokedAt)).toBe(true);
      expect(await prisma.membershipRole.count({ where: { role: 'PARENT', membership: { user: { email: 'neha@gmail.test' } } } })).toBe(0);
      expect((await prisma.membership.findFirstOrThrow({ where: { organizationId: school, user: { email: 'neha@gmail.test' } } })).status).toBe('LEFT');
    });

    it('stopping transport frees a seat; restarting needs one', async () => {
      await api(app).post(`${C}/students/${aarav}/transport`).set(as('front')).send({ transport: 'STOPPED' }).expect(200);
      await api(app).post(`${C}/students`).set(as('front')).send({ admissionNo: 'GF-104', name: 'Tanya', className: '6' }).expect(201);
      expect((await api(app).post(`${C}/students/${aarav}/transport`).set(as('front')).send({ transport: 'ACTIVE' }).expect(409)).body.error.code).toBe('SEAT_LIMIT');
    });

    it('import shows every error first and saves nothing until the file is clean', async () => {
      await prisma.license.updateMany({ where: { organizationId: school }, data: { seatLimit: 50 } });
      const rows = [
        { admissionNo: 'GF-201', name: 'Kabir', className: '3', route: 'Route 7 Vaishali Nagar', stop: 'Nowhere', parentName: 'Ritu', parentEmail: 'ritu@gmail.test' },
        { admissionNo: 'GF-201', name: 'Kabir again', className: '3' },
        { admissionNo: 'GF-101', name: 'Old', className: '4' },
        { admissionNo: 'GF-202', name: 'Meher', className: '1', parentEmail: 'not-an-email', parentName: 'X' },
      ];
      const pre = (await api(app).post(`${C}/students/import`).set(as('front')).send({ preview: false, rows }).expect(200)).body.data;
      expect(pre.summary).toMatchObject({ rows: 4, withErrors: 4, saved: false });
      expect(pre.rows[0].errors[0]).toMatch(/no stop called "Nowhere"/);
      expect(pre.rows[1].errors[0]).toMatch(/twice in this file/);
      expect(pre.rows[2].errors[0]).toMatch(/already on RYDO/);
      expect(await prisma.student.count({ where: { admissionNo: 'GF-201' } })).toBe(0);

      const ok = [
        { admissionNo: 'GF-201', name: 'Kabir', className: '3', route: 'route 7 vaishali nagar', stop: 'Queens Road', parentName: 'Ritu', parentEmail: 'ritu@gmail.test' },
        { admissionNo: 'GF-202', name: 'Meher', className: '1' },
      ];
      const preview = (await api(app).post(`${C}/students/import`).set(as('front')).send({ preview: true, rows: ok }).expect(200)).body.data;
      expect(preview.summary).toMatchObject({ withErrors: 0, saved: false });
      const saved = (await api(app).post(`${C}/students/import`).set(as('front')).send({ preview: false, rows: ok }).expect(200)).body.data;
      expect(saved.summary.saved).toBe(true);
      expect(await prisma.guardianLink.count({ where: { organizationId: school, email: 'ritu@gmail.test', status: 'INVITED' } })).toBe(1);
    });
  });

  describe('go-live checklist', () => {
    it('is worked out from the data, and go-live waits until every step is done', async () => {
      const s = (await api(app).get(`${C}/setup`).set(as('principal')).expect(200)).body.data;
      expect(s.readyToGoLive).toBe(false);
      expect(s.steps.find((x: { key: string }) => x.key === 'rules').done).toBe(false);
      await api(app).post(`${C}/go-live`).set(as('principal')).expect(403);
      expect((await api(app).post(`${C}/go-live`).set(as('sunita')).expect(409)).body.error.message).toMatch(/Finish these first/);
      await api(app).post(`${C}/holidays`).set(as('sunita')).send({ date: iso(20), name: 'Winter break' }).expect(201);
      await api(app).post(`${C}/holidays`).set(as('sunita')).send({ date: iso(20), name: 'Twice' }).expect(409);
      const after = (await api(app).get(`${C}/setup`).set(as('sunita')).expect(200)).body.data;
      expect(after.steps.find((x: { key: string }) => x.key === 'rules').done).toBe(true);
    });

    it('settings keep their defaults and only the transport team changes them', async () => {
      const s = (await api(app).get(`${C}/settings`).set(as('front')).expect(200)).body.data;
      expect(s.settings).toMatchObject({ handoverCodeUpToClass: 5, maxRideMinutes: 60, goLiveAt: null });
      await api(app).put(`${C}/settings`).set(as('front')).send({ maxRideMinutes: 50 }).expect(403);
      const saved = (await api(app).put(`${C}/settings`).set(as('sunita')).send({ maxRideMinutes: 50 }).expect(200)).body.data;
      expect(saved).toMatchObject({ maxRideMinutes: 50, handoverCodeUpToClass: 5 });
    });

    it('the dashboard lists papers that end soon', async () => {
      const d = (await api(app).get(`${C}/dashboard`).set(as('principal')).expect(200)).body.data;
      expect(d.live).toBe(false);
      expect(d.todo.some((t: { title: string }) => /Bus 3: insurance expired/.test(t.title))).toBe(true);
      expect(d.counts).toMatchObject({ buses: 2, routes: 1, drivers: 1, attendants: 1 });
    });
  });

  describe('institute wall', () => {
    it('another school cannot see or change this school', async () => {
      expect((await api(app).get(`${C}/buses`).set(as('ravi', other)).expect(200)).body.data).toEqual([]);
      expect((await api(app).get(`${C}/students`).set(as('ravi', other)).expect(200)).body.data).toEqual([]);
      await api(app).get(`${C}/routes/${route7}`).set(as('ravi', other)).expect(404);
      await api(app).get(`${C}/students/${aarav}`).set(as('ravi', other)).expect(404);
      await api(app).patch(`${C}/buses/${bus7}`).set(as('ravi', other)).send(goodBus('Mine', 'X 1234')).expect(404);
      await api(app).put(`${C}/routes/${route7}/crew`).set(as('ravi', other)).send({ busId: null, driverId: null, attendantId: null }).expect(404);
      await api(app).delete(`${C}/stops/${stops[0]}`).set(as('ravi', other)).expect(404);
      // Asking with the other school's header does not help either.
      await api(app).get(`${C}/buses`).set(as('ravi', school)).expect(403);
    });

    it("a school cannot put its student on another school's stop or bus", async () => {
      await api(app).post(`${C}/students`).set(as('ravi', other)).send({ admissionNo: 'AP-1', name: 'Ira', className: '5', stopId: stops[0] }).expect(404);
      const r = (await api(app).post(`${C}/routes`).set(as('ravi', other)).send({ name: 'A1' }).expect(201)).body.data.id;
      await api(app).put(`${C}/routes/${r}/crew`).set(as('ravi', other)).send({ busId: bus7, driverId: null, attendantId: null }).expect(404);
      await api(app).put(`${C}/routes/${r}/crew`).set(as('ravi', other)).send({ busId: null, driverId: driver, attendantId: null }).expect(404);
      const ira = (await api(app).post(`${C}/students`).set(as('ravi', other)).send({ admissionNo: 'AP-1', name: 'Ira', className: '5' }).expect(201)).body.data.id;
      await api(app).patch(`${C}/students/${ira}`).set(as('ravi', other)).send({ admissionNo: 'AP-1', name: 'Ira', className: '5', stopId: stops[0] }).expect(404);
    });
  });

  describe('RYDO owner: institutes and the Campus licence', () => {
    const P = '/api/v1/admin/platform/campus';
    it('lists schools and colleges with counts only, never a company', async () => {
      const list = (await api(app).get(`${P}/institutes`).set(root).expect(200)).body.data;
      expect(list.map((o: { slug: string }) => o.slug)).not.toContain('thinkvibes');
      const gf = list.find((o: { slug: string }) => o.slug === 'greenfield');
      expect(gf).toMatchObject({ kind: 'SCHOOL', license: { state: 'ACTIVE', seatLimit: 50, vehicleLimit: 2, addOns: [] }, counts: { buses: 2, routes: 1 } });
      expect(JSON.stringify(gf)).not.toMatch(/Aarav|neha@/);
    });

    it('switches add-ons on and off; only RYDO may', async () => {
      await api(app).put(`${P}/institutes/${school}/add-ons`).set(as('sunita')).send({ addOns: ['FEES'] }).expect(403);
      await api(app).put(`${P}/institutes/${school}/add-ons`).set(root).send({ addOns: ['PAYROLL'] }).expect(400);
      expect((await api(app).put(`${P}/institutes/${school}/add-ons`).set(root).send({ addOns: ['FEES', 'SMS', 'FEES'] }).expect(200)).body.data.addOns).toEqual(['FEES', 'SMS']);
      const one = (await api(app).get(`${P}/institutes/${school}`).set(root).expect(200)).body.data;
      expect(one.license.addOns).toEqual(['FEES', 'SMS']);
      await api(app).get(`${P}/institutes/${company}`).set(root).expect(404);
    });

    it('pausing the Campus licence closes the Campus screens at once', async () => {
      await api(app).post(`/api/v1/admin/platform/organizations/${school}/licenses/CAMPUS/suspend`).set(root).send({ reason: 'Unpaid invoice' }).expect(200);
      expect((await api(app).get(`${C}/routes`).set(as('sunita')).expect(403)).body.error.code).toBe('FEATURE_OFF');
      await api(app).post(`/api/v1/admin/platform/organizations/${school}/licenses/CAMPUS/resume`).set(root).send({ reason: 'Invoice paid' }).expect(200);
      await api(app).get(`${C}/routes`).set(as('sunita')).expect(200);
    });
  });
});
