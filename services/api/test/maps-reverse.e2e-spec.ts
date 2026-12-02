import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/** A person pins a spot on the map; the server answers with its address. */
describe('Map pin: address of a pinned spot', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'rev');
  });
  afterAll(() => app.close());

  it('gives a label and an address for a point', async () => {
    const res = await api(app).get('/api/v1/maps/reverse?lat=12.9352&lng=77.6245').set(w.as('priya')).expect(200);
    expect(res.body.data.label).toBeTruthy();
    expect(res.body.data.address).toContain('Bengaluru');
  });

  it('refuses points that are not on Earth and people who are not signed in', async () => {
    await api(app).get('/api/v1/maps/reverse?lat=200&lng=77').set(w.as('priya')).expect(400);
    await api(app).get('/api/v1/maps/reverse?lat=12.9&lng=abc').set(w.as('priya')).expect(400);
    await api(app).get('/api/v1/maps/reverse?lat=12.9&lng=77.6').expect(401);
  });
});
