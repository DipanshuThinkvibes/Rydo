import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, MID, OFFICE, World } from './world';

/**
 * The driver's request screen (GET /requests/:id) and notifications that open the right page:
 * a request notification carries its request id, a cancelled seat carries the ride id, and one notification can be marked read.
 */
describe('Request screen and notification links', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;
  let requestId: string;

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'rqs');
    await prisma.user.update({ where: { id: w.users.kiran }, data: { photoKey: `users/${w.users.kiran}/photo-k.png` } });
    requestId = (await api(app).post(`/api/v1/rides/${w.rideId}/requests`).set(w.as('kiran')).send({ pickup: { label: 'Mid stop', ...MID }, drop: { label: 'Office', ...OFFICE }, seats: 1 }).expect(201)).body.data.id;
  });
  afterAll(() => app.close());

  it('the driver sees who is asking, from where, and for which ride', async () => {
    const r = (await api(app).get(`/api/v1/requests/${requestId}`).set(w.as('driver')).expect(200)).body.data;
    expect(r).toMatchObject({ id: requestId, status: 'PENDING', seats: 1, pickupLabel: 'Mid stop', dropLabel: 'Office' });
    expect(r.pickup.lat).toBeCloseTo(MID.lat, 4);
    expect(r.rider).toMatchObject({ membershipId: w.ms.kiran, name: 'kiran person', ridesTaken: 0, ratingCount: 0 });
    expect(r.rider.photoUrl).toBeTruthy();
    expect(r.ride).toMatchObject({ id: w.rideId, seatsTotal: 3 });
    expect(r.ride.route).toBeTruthy();
    expect(JSON.stringify(r)).not.toContain(w.emails.kiran); // no email or phone on the card
  });

  it('nobody else can open it', async () => {
    await api(app).get(`/api/v1/requests/${requestId}`).set(w.as('kiran')).expect(404);
    await api(app).get(`/api/v1/requests/${requestId}`).set(w.as('priya')).expect(404);
    await api(app).get(`/api/v1/requests/${requestId}`).set(w.as('outsiderRider', w.other)).expect(404);
  });

  it('the request notification carries the request id, and opening it marks only that one read', async () => {
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: w.users.driver, type: 'REQUEST_RECEIVED' } });
    expect(n.data).toMatchObject({ requestId, rideId: w.rideId });
    await api(app).post(`/api/v1/me/notifications/${n.id}/read`).set(w.as('priya')).expect(200).expect((res) => expect(res.body.data.marked).toBe(0));
    await api(app).post(`/api/v1/me/notifications/${n.id}/read`).set(w.as('driver')).expect(200).expect((res) => expect(res.body.data.marked).toBe(1));
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).readAt).not.toBeNull();
  });

  it('a declined request shows as declined; a cancelled seat tells the driver which ride', async () => {
    await api(app).post(`/api/v1/requests/${requestId}/decline`).set(w.as('driver')).expect(200);
    expect((await api(app).get(`/api/v1/requests/${requestId}`).set(w.as('driver')).expect(200)).body.data.status).toBe('DECLINED');
    await api(app).post(`/api/v1/bookings/${w.bookings.priya}/cancel`).set(w.as('priya')).send({}).expect(200);
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: w.users.driver, type: 'BOOKING_CANCELLED' } });
    expect(n.data).toMatchObject({ bookingId: w.bookings.priya, rideId: w.rideId });
  });
});
