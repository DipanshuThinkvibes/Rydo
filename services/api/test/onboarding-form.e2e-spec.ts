import { INestApplication } from '@nestjs/common';
import { api, createApp, FakeMessages, resetDb, signIn } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

const contact = { companyName: 'Initech', contactName: 'Peter G', contactDesignation: 'Admin Head', workEmail: 'peter@initech.com', phone: '+91 98765 43210', companySize: '51-200', city: 'Pune', consent: true };
const form = (over: Record<string, unknown> = {}) => ({
  company: { name: 'Initech', emailDomains: ['initech.com'], employeeCount: 120 },
  details: { legalName: 'Initech Software Pvt Ltd', registrationId: 'U72200MH2015PTC123456', registrationYear: 2015, pan: 'ABCDE1234F', ownerName: 'Bill L', ownerPhone: '+91 99887 76655', registeredAddress: '12 FC Road, Pune' },
  contact: { name: 'Peter G', email: 'peter@initech.com', phone: '+91 98765 43210' },
  admin: { name: 'Milton W', email: 'milton@initech.com' },
  offices: [{ name: 'Pune HQ', address: '12 FC Road, Pune' }],
  ...over,
});

/** Enquiry → "Completed" emails a link to the onboarding form → the company (or RYDO) fills it → RYDO creates the client from it. */
describe('Enquiries and the onboarding form', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;
  let root: { Authorization: string };
  let id: string;
  let token: string;

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'onb');
    const staff = await prisma.user.create({ data: { email: 'owner@rydo.test', name: 'Owner' } });
    await prisma.platformAdmin.create({ data: { userId: staff.id, role: 'SUPER_ADMIN' } });
    root = { Authorization: `Bearer ${(await signIn(app, messages, 'owner@rydo.test')).accessToken}` };
    await api(app).post('/api/v1/public/contact').send(contact).expect(200);
    id = (await prisma.onboardingInquiry.findFirstOrThrow()).id;
  });
  afterAll(() => app.close());

  it('setting the status to Completed emails the contact a link to the onboarding form', async () => {
    const before = messages.sent.length;
    const res = await api(app).patch(`/api/v1/admin/platform/inquiries/${id}`).set(root).send({ status: 'COMPLETED' }).expect(200);
    expect(res.body.data).toMatchObject({ status: 'COMPLETED', formEmailed: true, formLinkActive: true });
    expect(res.body.data.onboardingTokenHash).toBeUndefined();
    const mail = messages.sent.slice(before).find((m) => m.to === 'peter@initech.com');
    expect(mail?.subject).toContain('onboarding form');
    token = mail!.text.match(/\/onboarding\/([A-Za-z0-9_-]+)/)![1];
    expect(token.length).toBeGreaterThan(20);
  });

  it('only RYDO staff can change enquiries', async () => {
    await api(app).patch(`/api/v1/admin/platform/inquiries/${id}`).set(w.as('hr')).send({ status: 'CLOSED' }).expect(403);
  });

  it('the link opens the form; a bad link does not', async () => {
    const info = await api(app).get(`/api/v1/public/onboarding/${token}`).expect(200);
    expect(info.body.data).toMatchObject({ companyName: 'Initech', workEmail: 'peter@initech.com', contactName: 'Peter G', contactDesignation: 'Admin Head', companySize: '51-200', city: 'Pune' });
    await api(app).get('/api/v1/public/onboarding/not-a-real-link').expect(404);
  });

  it('the form checks PAN, registration ID and year, owner and offices', async () => {
    const bad = await api(app).post(`/api/v1/public/onboarding/${token}`).send(form({ details: { ...form().details, pan: '1234', registrationYear: 3000 }, offices: [] }));
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(['details.pan', 'details.registrationYear', 'offices']));
  });

  it('submitting saves the form, tells RYDO, and the link stops working', async () => {
    await api(app).post(`/api/v1/public/onboarding/${token}`).send(form()).expect(200);
    const row = await prisma.onboardingInquiry.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('FORM_RECEIVED');
    expect((row.onboarding as { details: { pan: string } }).details.pan).toBe('ABCDE1234F');
    expect(await prisma.notification.count({ where: { type: 'ONBOARDING_FORM' } })).toBe(1);
    await api(app).get(`/api/v1/public/onboarding/${token}`).expect(404);
  });

  it('a link stops working after its days run out', async () => {
    await api(app).patch(`/api/v1/admin/platform/inquiries/${id}`).set(root).send({ status: 'CONTACTED' }).expect(200);
    const before = messages.sent.length;
    await api(app).patch(`/api/v1/admin/platform/inquiries/${id}`).set(root).send({ status: 'COMPLETED' }).expect(200);
    const t2 = messages.sent.slice(before).find((m) => m.to === 'peter@initech.com')!.text.match(/\/onboarding\/([A-Za-z0-9_-]+)/)![1];
    await prisma.onboardingInquiry.update({ where: { id }, data: { onboardingExpiresAt: new Date(Date.now() - 1000) } });
    expect((await api(app).get(`/api/v1/public/onboarding/${t2}`)).status).toBe(410);
  });

  it('RYDO staff can fill the form themselves', async () => {
    const res = await api(app).post(`/api/v1/admin/platform/inquiries/${id}/onboarding`).set(root).send(form()).expect(200);
    expect(res.body.data.status).toBe('FORM_RECEIVED');
    await api(app).post(`/api/v1/admin/platform/inquiries/${id}/onboarding`).set(w.as('hr')).send(form()).expect(403);
  });

  it('creating the client from it saves the legal details and marks the enquiry onboarded', async () => {
    const setup = {
      company: { name: 'Initech', slug: 'initech', emailDomains: ['initech.com'] },
      contact: { name: 'Peter G', email: 'peter@initech.com' },
      admin: { name: 'Milton W', email: 'milton@initech.com' },
      details: form().details,
      departments: ['Engineering', 'Sales', 'Engineering'],
      inquiryId: id,
      sendWelcome: false,
    };
    const res = await api(app).post('/api/v1/admin/platform/clients').set(root).send(setup).expect(201);
    const detail = await api(app).get(`/api/v1/admin/platform/organizations/${res.body.data.id}`).set(root).expect(200);
    expect(detail.body.data.details).toMatchObject({ pan: 'ABCDE1234F', registrationId: 'U72200MH2015PTC123456', registrationYear: 2015, ownerName: 'Bill L' });
    expect((await prisma.department.findMany({ where: { organizationId: res.body.data.id }, orderBy: { name: 'asc' } })).map((d) => d.name)).toEqual(['Engineering', 'Sales']);
    const row = await prisma.onboardingInquiry.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'ONBOARDED', organizationId: res.body.data.id });
  });
});
