import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { RideAlertsService } from '../src/commute/ride-alerts.service';
import { RegularRidesService } from '../src/rides/regular-rides.service';
import { buildWorld, HOME, OFFICE, tomorrow, World } from './world';

/**
 * RYDO Share extras for employees: rides around a pickup (map icons), ride alerts, regular riders, and comfort preferences
 * (ride wishes). The world's ride goes HOME → OFFICE via a midpoint tomorrow at 08:30 with one seat left.
 */
describe('Share extras', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  const home = { label: 'Home', ...HOME };
  const office = { label: 'Office', ...OFFICE };
  const around = (who: string, p: { lat: number; lng: number }, orgId?: string) =>
    api(app).get(`/api/v1/rides/around?lat=${p.lat}&lng=${p.lng}&date=${tomorrow}&fromTime=08:00&toTime=09:00`).set(w.as(who, orgId));

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'shx');
  });
  afterAll(() => app.close());

  describe('Rides around a pickup', () => {
    it('shows the ride passing the pickup as a car, with only the spot and the time', async () => {
      const list = (await around('kiran', HOME).expect(200)).body.data;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ rideId: w.rideId, type: 'CAR', distanceMeters: 0, seatsLeft: 1, otherCompany: false });
      expect(Object.keys(list[0]).sort()).toEqual(['at', 'departAt', 'distanceMeters', 'otherCompany', 'passesAt', 'rideId', 'seatsLeft', 'type', 'womenOnly']);
    });

    it('nothing beyond the radius, nothing outside the time, and never your own ride', async () => {
      // The default circle is 5 km: 2 km away is still in it, a 500 m circle is not.
      expect((await around('kiran', { lat: HOME.lat + 0.02, lng: HOME.lng }).expect(200)).body.data).toHaveLength(1);
      expect((await api(app).get(`/api/v1/rides/around?lat=${HOME.lat + 0.02}&lng=${HOME.lng}&date=${tomorrow}&fromTime=08:00&toTime=09:00&radius=500`).set(w.as('kiran')).expect(200)).body.data).toHaveLength(0);
      await api(app).get(`/api/v1/rides/around?lat=${HOME.lat}&lng=${HOME.lng}&date=${tomorrow}&fromTime=08:00&toTime=09:00&radius=6000`).set(w.as('kiran')).expect(400);
      const late = (await api(app).get(`/api/v1/rides/around?lat=${HOME.lat}&lng=${HOME.lng}&date=${tomorrow}&fromTime=18:00&toTime=19:00`).set(w.as('kiran')).expect(200)).body.data;
      expect(late).toHaveLength(0);
      expect((await around('driver', HOME).expect(200)).body.data).toHaveLength(0);
      await api(app).get(`/api/v1/rides/around?lat=200&lng=0&date=${tomorrow}&fromTime=08:00&toTime=09:00`).set(w.as('kiran')).expect(400);
    });

    it('another company sees it as a shared-network ride, with no driver details', async () => {
      const list = (await around('outsiderRider', HOME, w.other).expect(200)).body.data;
      expect(list[0]).toMatchObject({ rideId: w.rideId, otherCompany: true });
      expect(JSON.stringify(list)).not.toMatch(/driver|person|KA 01/);
    });
  });

  describe('Ride alerts', () => {
    const alert = { pickup: home, drop: office, daysOfWeek: [1, 2, 3, 4, 5, 6, 7], fromTime: '08:00', toTime: '09:00' };
    const alerts = () => prisma.notification.count({ where: { userId: w.users.kiran, type: 'RIDE_ALERT' } });

    it('rides that match now count as known; a newly published ride is announced once', async () => {
      const a = (await api(app).post('/api/v1/me/ride-alerts').set(w.as('kiran')).send(alert).expect(201)).body.data;
      expect(a.matchingNow).toBe(1);
      await app.get(RideAlertsService).check();
      expect(await alerts()).toBe(0);
      // The driver posts a new ride on the same route and time.
      await api(app).post('/api/v1/ride-plans').set(w.as('driver')).send({ vehicleId: w.vehicleId, origin: home, destination: office, departTime: '08:40', daysOfWeek: [], oneOffDate: tomorrow, seats: 2 }).expect(201);
      await app.get(RideAlertsService).check();
      expect(await alerts()).toBe(1);
      const n = await prisma.notification.findFirstOrThrow({ where: { userId: w.users.kiran, type: 'RIDE_ALERT' } });
      expect(n.title).toMatch(/^New ride on your route: Home → Office$/);
      expect((n.data as { link: string }).link).toMatch(/^\/ride\?pLat=/);
      await app.get(RideAlertsService).check();
      expect(await alerts()).toBe(1);
      expect((await api(app).get('/api/v1/me/ride-alerts').set(w.as('kiran')).expect(200)).body.data).toHaveLength(1);
    });

    it('checks the input, keeps at most 5, and only the owner removes one', async () => {
      await api(app).post('/api/v1/me/ride-alerts').set(w.as('kiran')).send({ ...alert, daysOfWeek: [] }).expect(400);
      await api(app).post('/api/v1/me/ride-alerts').set(w.as('kiran')).send({ ...alert, fromTime: '09:00', toTime: '08:00' }).expect(400);
      for (let i = 0; i < 4; i++) await api(app).post('/api/v1/me/ride-alerts').set(w.as('kiran')).send(alert).expect(201);
      await api(app).post('/api/v1/me/ride-alerts').set(w.as('kiran')).send(alert).expect(409);
      const [first] = (await api(app).get('/api/v1/me/ride-alerts').set(w.as('kiran')).expect(200)).body.data;
      await api(app).delete(`/api/v1/me/ride-alerts/${first.id}`).set(w.as('priya')).expect(404);
      await api(app).delete(`/api/v1/me/ride-alerts/${first.id}`).set(w.as('outsiderRider', w.other)).expect(404);
      await api(app).delete(`/api/v1/me/ride-alerts/${first.id}`).set(w.as('kiran')).expect(200);
      expect((await api(app).get('/api/v1/me/ride-alerts').set(w.as('kiran')).expect(200)).body.data).toHaveLength(4);
    });
  });

  describe('Regular riders', () => {
    let planId: string;
    let firstRide: string;
    let regularId: string;
    const leaveDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 3 * 86_400_000));

    beforeAll(async () => {
      planId = (await api(app).post('/api/v1/ride-plans').set(w.as('driver')).send({ vehicleId: w.vehicleId, origin: home, destination: office, departTime: '07:15', returnTime: '19:15', daysOfWeek: [1, 2, 3, 4, 5, 6, 7], seats: 3 }).expect(201)).body.data.id;
      // The first outbound (07:15, home → office) ride still ahead.
      firstRide = (await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM rides WHERE ride_plan_id = '${planId}' AND depart_at > now() + interval '1 hour' AND to_char(depart_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') = '07:15' ORDER BY depart_at LIMIT 1`))[0].id;
      // Stranger is on leave one day: that day is skipped.
      await prisma.commuteDay.create({ data: { organizationId: w.org, membershipId: w.ms.stranger, date: new Date(`${leaveDay}T00:00:00Z`), status: 'LEAVE' } });
    });

    it('a rider asks once; the driver is told; a ride that does not repeat cannot be regular', async () => {
      const raw = await api(app).post(`/api/v1/rides/${firstRide}/regular`).set(w.as("stranger")).send({ pickup: home, drop: office });
      const res = raw.body.data;
      expect(raw.status).toBe(201);
      expect(res.status).toBe('PENDING');
      regularId = res.id;
      expect(await prisma.notification.count({ where: { userId: w.users.driver, type: 'REGULAR_REQUEST' } })).toBe(1);
      await api(app).post(`/api/v1/rides/${firstRide}/regular`).set(w.as('stranger')).send({ pickup: home, drop: office }).expect(409);
      await api(app).post(`/api/v1/rides/${w.rideId}/regular`).set(w.as('kiran')).send({ pickup: home, drop: office }).expect(409);
      await api(app).post(`/api/v1/rides/${firstRide}/regular`).set(w.as('driver')).send({ pickup: home, drop: office }).expect(409);
    });

    it('only the driver answers; saying yes books every upcoming outbound ride except leave days', async () => {
      await api(app).post(`/api/v1/regular-rides/${regularId}/accept`).set(w.as('priya')).expect(404);
      await api(app).post(`/api/v1/regular-rides/${regularId}/accept`).set(w.as('outsiderRider', w.other)).expect(404);
      const res = (await api(app).post(`/api/v1/regular-rides/${regularId}/accept`).set(w.as('driver')).expect(200)).body.data;
      const outRides = await prisma.$queryRawUnsafe<{ n: number }[]>(`
        SELECT count(*)::int AS n FROM rides WHERE ride_plan_id = '${planId}' AND status IN ('SCHEDULED', 'FULL') AND depart_at > now() + interval '30 minutes'
          AND to_char(depart_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') = '07:15' AND to_char(depart_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') <> '${leaveDay}'`);
      expect(res).toMatchObject({ status: 'ACTIVE', booked: outRides[0].n });
      expect(res.booked).toBeGreaterThan(3);
      const onLeave = await prisma.$queryRawUnsafe<{ n: number }[]>(`
        SELECT count(*)::int AS n FROM bookings b JOIN rides r ON r.id = b.ride_id
        WHERE b.rider_membership_id = '${w.ms.stranger}' AND to_char(r.depart_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') = '${leaveDay}'`);
      expect(onLeave[0].n).toBe(0);
      // One summary for the rider, not one per ride; the driver gets no seat requests.
      expect(await prisma.notification.count({ where: { userId: w.users.stranger, type: 'REGULAR_ACCEPTED' } })).toBe(1);
      expect(await prisma.notification.count({ where: { userId: w.users.stranger, type: 'REQUEST_ACCEPTED' } })).toBe(0);
      expect(await prisma.notification.count({ where: { userId: w.users.driver, type: 'REQUEST_RECEIVED' } })).toBe(0);
      // Filling again books nothing twice.
      expect(await app.get(RegularRidesService).fillAll()).toBe(0);
    });

    it('both sides see it; either can stop it; nobody else can', async () => {
      const mine = (await api(app).get('/api/v1/me/regular-rides').set(w.as('stranger')).expect(200)).body.data;
      expect(mine.asRider[0]).toMatchObject({ id: regularId, status: 'ACTIVE', leg: 'OUT', plan: { time: '07:15' }, with: { name: 'driver person' } });
      expect(mine.asRider[0].upcomingBookings).toBeGreaterThan(3);
      const drv = (await api(app).get('/api/v1/me/regular-rides').set(w.as('driver')).expect(200)).body.data;
      expect(drv.asDriver[0]).toMatchObject({ id: regularId, with: { name: 'stranger person' } });
      await api(app).post(`/api/v1/regular-rides/${regularId}/stop`).set(w.as('kiran')).expect(404);
      await api(app).post(`/api/v1/regular-rides/${regularId}/stop`).set(w.as('outsiderRider', w.other)).expect(404);
      await api(app).post(`/api/v1/regular-rides/${regularId}/stop`).set(w.as('stranger')).expect(200);
      expect((await prisma.regularRide.findUniqueOrThrow({ where: { id: regularId } })).status).toBe('STOPPED');
      expect(await prisma.notification.count({ where: { userId: w.users.driver, type: 'REGULAR_STOPPED' } })).toBe(1);
    });
  });

  describe('Comfort preferences', () => {
    it('the rider saves wishes; rides whose driver meets them say so', async () => {
      await api(app).patch('/api/v1/me/ride-preferences').set(w.as('kiran')).send({}).expect(400);
      expect((await api(app).patch('/api/v1/me/ride-preferences').set(w.as('kiran')).send({ quiet: true, ac: true }).expect(200)).body.data).toEqual({ quiet: true, ac: true });
      expect((await api(app).get('/api/v1/me/ride-preferences').set(w.as('kiran')).expect(200)).body.data).toEqual({ quiet: true, ac: true });
      await prisma.driverProfile.update({ where: { membershipId: w.ms.driver }, data: { preferences: { quiet: true, noSmoking: true } } });
      const [m] = (await api(app).post('/api/v1/rides/search').set(w.as('kiran')).send({ pickup: home, drop: office, date: tomorrow, fromTime: '08:00', toTime: '09:00', seats: 1 }).expect(200)).body.data.filter((x: { rideId: string }) => x.rideId === w.rideId);
      expect(m.driver.rules.sort()).toEqual(['ac', 'noSmoking', 'quiet']);
      expect(m.reasons).toContain('Matches your wishes: quiet ride, AC');
    });
  });
});
