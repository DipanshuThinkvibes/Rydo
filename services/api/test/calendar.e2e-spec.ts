import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeCalendar, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, tomorrow, World } from './world';

/**
 * Google Calendar for riders and drivers: each person's rides in a "RYDO rides" calendar of their own, a reminder before
 * each ride, a per-ride switch, and clashes with their own calendar that they decide on.
 */
describe('Google Calendar', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let google: FakeCalendar;
  let w: World;

  const view = async (key: string) => (await api(app).get('/api/v1/me/calendar').set(w.as(key)).expect(200)).body.data;
  const connect = async (key: string, orgId = w.org) => {
    const { url } = (await api(app).get('/api/v1/me/calendar/connect-url').set(w.as(key, orgId)).expect(200)).body.data;
    const state = new URL(url).searchParams.get('state')!;
    return (await api(app).post('/api/v1/me/calendar/connect').set(w.as(key, orgId)).send({ code: `code-${w.emails[key]}`, state }).expect(200)).body.data;
  };
  const conn = (key: string) => prisma.calendarConnection.findUniqueOrThrow({ where: { membershipId: w.ms[key] } });
  // The ride leaves tomorrow at 08:30 India time (03:00 UTC).
  const clash = { start: `${tomorrow}T02:30:00Z`, end: `${tomorrow}T03:30:00Z` };

  beforeAll(async () => {
    let c: FakeCalendar;
    ({ app, messages, prisma, calendar: c } = await createApp());
    google = c;
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'gcal');
  });
  afterAll(() => app.close());

  it('before connecting, the page says so and the per-ride switch is refused', async () => {
    const v = await view('priya');
    expect(v).toMatchObject({ available: true, connected: false, rides: [] });
    await api(app).put(`/api/v1/me/calendar/rides/${w.rideId}`).set(w.as('priya')).send({ included: false }).expect(409);
  });

  it('admin accounts have no ride calendar', async () => {
    await api(app).get('/api/v1/me/calendar').set(w.as('hr')).expect(403);
  });

  it('the Google link only works for the person who started it', async () => {
    const { url } = (await api(app).get('/api/v1/me/calendar/connect-url').set(w.as('priya')).expect(200)).body.data;
    expect(new URL(url).searchParams.get('redirect_uri')).toBe('http://localhost:3000/calendar/callback');
    const state = new URL(url).searchParams.get('state')!;
    const stolen = await api(app).post('/api/v1/me/calendar/connect').set(w.as('arjun')).send({ code: `code-${w.emails.arjun}`, state });
    expect(stolen.status).toBe(400);
    expect(stolen.body.error.code).toBe('CALENDAR_STATE_INVALID');
    await api(app).post('/api/v1/me/calendar/connect').set(w.as('priya')).send({ code: `code-${w.emails.priya}`, state: `${state.split('.')[0]}.forged` }).expect(400);
  });

  it('a rider connects: her booked ride goes into a new RYDO calendar with a reminder, and never the PIN', async () => {
    const v = await connect('priya');
    expect(v).toMatchObject({ connected: true, googleEmail: w.emails.priya, reminderMinutes: 15, conflictPriority: 'ASK' });
    expect(v.rides).toHaveLength(1);
    expect(v.rides[0]).toMatchObject({ rideId: w.rideId, role: 'RIDER', state: 'IN_CALENDAR', included: true });

    const c = await conn('priya');
    expect(c.refreshTokenEnc).not.toContain('rt|'); // stored encrypted
    const [event] = google.events(c.calendarId);
    expect(event.summary).toContain('driver person');
    expect(event.reminderMinutes).toBe(15);
    expect(event.description).not.toContain('1111'); // her PIN
  });

  it('a driver connects: the ride they drive is added', async () => {
    const v = await connect('driver');
    expect(v.rides).toEqual([expect.objectContaining({ rideId: w.rideId, role: 'DRIVER', state: 'IN_CALENDAR' })]);
    const [event] = google.events((await conn('driver')).calendarId);
    expect(event.summary).toContain('you drive');
    expect(event.description).toContain('2 of 3 seats booked');
  });

  it('reminder and colour are the person’s choice, and every event follows', async () => {
    await api(app).patch('/api/v1/me/calendar').set(w.as('priya')).send({ reminderMinutes: 7 }).expect(400);
    const v = (await api(app).patch('/api/v1/me/calendar').set(w.as('priya')).send({ reminderMinutes: 30, colorId: '11' }).expect(200)).body.data;
    expect(v).toMatchObject({ reminderMinutes: 30, colorId: '11' });
    const [event] = google.events((await conn('priya')).calendarId);
    expect(event).toMatchObject({ reminderMinutes: 30, colorId: '11' });
  });

  it('the per-ride switch takes a ride out of the calendar and puts it back', async () => {
    const cal = (await conn('priya')).calendarId;
    const off = (await api(app).put(`/api/v1/me/calendar/rides/${w.rideId}`).set(w.as('priya')).send({ included: false }).expect(200)).body.data;
    expect(off.rides[0].state).toBe('OFF');
    expect(google.events(cal)).toHaveLength(0);
    const on = (await api(app).put(`/api/v1/me/calendar/rides/${w.rideId}`).set(w.as('priya')).send({ included: true }).expect(200)).body.data;
    expect(on.rides[0].state).toBe('IN_CALENDAR');
    expect(google.events(cal)).toHaveLength(1);
  });

  it('a clash with his own calendar waits for his choice; he decides what comes first', async () => {
    google.busyTimes = [clash];
    const v = await connect('arjun');
    expect(v.rides[0]).toMatchObject({ state: 'CLASH', busy: [clash], decision: null });
    const cal = (await conn('arjun')).calendarId;
    expect(google.events(cal)).toHaveLength(0);

    const ride = (await api(app).post(`/api/v1/me/calendar/rides/${w.rideId}/resolve`).set(w.as('arjun')).send({ priority: 'RIDE' }).expect(200)).body.data;
    expect(ride.rides[0]).toMatchObject({ state: 'IN_CALENDAR', decision: 'RIDE_FIRST' });
    expect(google.events(cal)).toHaveLength(1);

    const event = (await api(app).post(`/api/v1/me/calendar/rides/${w.rideId}/resolve`).set(w.as('arjun')).send({ priority: 'EVENT' }).expect(200)).body.data;
    expect(event.rides[0]).toMatchObject({ state: 'EVENT_FIRST', decision: 'EVENT_FIRST' });
    expect(google.events(cal)).toHaveLength(0);
    google.busyTimes = [];
  });

  it('a default priority settles open clashes at once', async () => {
    google.busyTimes = [clash];
    await api(app).delete('/api/v1/me/calendar').set(w.as('arjun')).expect(200);
    expect((await connect('arjun')).rides[0].state).toBe('CLASH');
    const v = (await api(app).patch('/api/v1/me/calendar').set(w.as('arjun')).send({ conflictPriority: 'RIDE' }).expect(200)).body.data;
    expect(v.rides[0]).toMatchObject({ state: 'IN_CALENDAR', decision: 'RIDE_FIRST' });
    google.busyTimes = [];
  });

  it('a cancelled seat leaves the calendar', async () => {
    const cal = (await conn('priya')).calendarId;
    await api(app).post(`/api/v1/bookings/${w.bookings.priya}/cancel`).set(w.as('priya')).send({}).expect(200);
    const v = (await api(app).post('/api/v1/me/calendar/sync').set(w.as('priya')).expect(200)).body.data;
    expect(v.rides).toHaveLength(0);
    expect(google.events(cal)).toHaveLength(0);
  });

  it('when Google access is taken back, the page asks to connect again', async () => {
    google.revokeEmail(w.emails.driver);
    const v = (await api(app).post('/api/v1/me/calendar/sync').set(w.as('driver')).expect(200)).body.data;
    expect(v).toMatchObject({ connected: false, needsReconnect: true });
  });

  it('nobody can switch a ride that is not theirs, in this company or another', async () => {
    await connect('kiran'); // same company, no seat on this ride
    await api(app).put(`/api/v1/me/calendar/rides/${w.rideId}`).set(w.as('kiran')).send({ included: true }).expect(404);
    await connect('outsiderRider', w.other); // another company
    await api(app).put(`/api/v1/me/calendar/rides/${w.rideId}`).set(w.as('outsiderRider', w.other)).send({ included: true }).expect(404);
    await api(app).post(`/api/v1/me/calendar/rides/${w.rideId}/resolve`).set(w.as('outsiderRider', w.other)).send({ priority: 'RIDE' }).expect(404);
    // and cannot act inside this company at all
    await api(app).get('/api/v1/me/calendar').set(w.as('outsiderRider', w.org)).expect(403);
  });

  it('disconnecting removes the RYDO calendar from Google and takes back access', async () => {
    const c = await conn('priya');
    const v = (await api(app).delete('/api/v1/me/calendar').set(w.as('priya')).expect(200)).body.data;
    expect(v.connected).toBe(false);
    expect(google.calendars.has(c.calendarId)).toBe(false);
    expect(await prisma.calendarEntry.count({ where: { membershipId: w.ms.priya } })).toBe(0);
  });
});
