/**
 * Local demo data for the Thinkvibes company (domain thinkvibes.com), so every persona has something to look at:
 *  - RYDO super admin: bills, company issues with replies, enquiries, client announcements.
 *  - Thinkvibes org admin / HR / ops: an ops admin, people waiting for approval, employee issues, feedback, a survey,
 *    announcements, a resolved SOS and history entries.
 *  - Employee harsh.vardhan@thinkvibes.com: an upcoming booked ride with chat, a seat request waiting, ratings,
 *    notifications, a planned week, feedback and an issue.
 *
 * Needs the Thinkvibes company to exist already. Safe to run again: it stops if the demo data is there
 * (bill TV-DEMO-001). New accounts get the local dev password (SEED_DEV_PASSWORD); existing passwords are never changed.
 *
 * Run: npm run seed:demo -w @rydo/api
 */
import { PrismaClient } from '@prisma/client';
import { randomInt, randomUUID } from 'crypto';
import { hashPassword } from '../src/auth/password';

const prisma = new PrismaClient();
const DAY = 86_400_000;
const ago = (days: number, hours = 0) => new Date(Date.now() - days * DAY - hours * 3_600_000);
const ahead = (days: number, hours = 0) => new Date(Date.now() + days * DAY + hours * 3_600_000);
/** A date-only value for the company's day (India), as Prisma @db.Date wants it. */
const istDay = (offset: number) => new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * DAY))}T00:00:00Z`);
const timeOfDay = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

async function main() {
  const org = await prisma.organization.findFirst({ where: { emailDomains: { has: 'thinkvibes.com' } } });
  if (!org) throw new Error('No company with the thinkvibes.com domain. Create Thinkvibes first, then run this again.');
  if (await prisma.invoice.findUnique({ where: { number: 'TV-DEMO-001' } })) {
    console.log('Thinkvibes demo data is already there. Nothing changed.');
    return;
  }

  const passwordHash = await hashPassword(process.env.SEED_DEV_PASSWORD ?? 'Rydo@2026');
  const withPassword = (email: string) => prisma.user.updateMany({ where: { email, passwordHash: null }, data: { passwordHash } });

  // ---------- Who is who ----------
  let superAdmin = await prisma.platformAdmin.findFirst({ where: { role: 'SUPER_ADMIN', user: { passwordHash: { not: null } } }, include: { user: true } });
  if (!superAdmin) {
    const email = (process.env.SEED_SUPER_ADMIN_EMAIL ?? 'admin@rydo.local').toLowerCase();
    const u = await prisma.user.upsert({ where: { email }, update: {}, create: { email, name: 'RYDO Admin' } });
    await withPassword(email);
    superAdmin = await prisma.platformAdmin.upsert({ where: { userId_role: { userId: u.id, role: 'SUPER_ADMIN' } }, update: {}, create: { userId: u.id, role: 'SUPER_ADMIN' }, include: { user: true } });
  }
  const rydo = superAdmin.user;

  const member = (email: string) =>
    prisma.membership.findFirstOrThrow({ where: { organizationId: org.id, user: { email } }, include: { user: true, department: true, driver: true } });
  const admin = await member('ritika@thinkvibes.com');
  const harsh = await member('harsh.vardhan@thinkvibes.com');
  const drivers = await prisma.membership.findMany({ where: { organizationId: org.id, status: 'ACTIVE', driver: { status: 'VERIFIED' } }, include: { user: true, driver: true } });
  const riders = await prisma.membership.findMany({ where: { organizationId: org.id, status: 'ACTIVE', roles: { some: { role: 'RIDER' } }, NOT: { id: harsh.id } }, include: { user: true }, take: 12 });
  const active = await prisma.membership.findMany({ where: { organizationId: org.id, status: 'ACTIVE' }, select: { id: true, userId: true } });
  const pick = <T>(list: T[], i: number) => list[i % list.length];

  // ---------- Thinkvibes: people ----------
  const addPerson = async (email: string, name: string, status: 'ACTIVE' | 'PENDING', roles: ('OPS_ADMIN' | 'RIDER')[], departmentName: string) => {
    const dept = await prisma.department.findFirst({ where: { organizationId: org.id, name: departmentName } });
    const u = await prisma.user.upsert({ where: { email }, update: {}, create: { email, name } });
    const m = await prisma.membership.upsert({
      where: { organizationId_userId: { organizationId: org.id, userId: u.id } },
      update: {},
      create: { organizationId: org.id, userId: u.id, status, departmentId: dept?.id },
    });
    for (const role of roles) await prisma.membershipRole.upsert({ where: { membershipId_role: { membershipId: m.id, role } }, update: {}, create: { membershipId: m.id, role } });
    await withPassword(email);
    return m;
  };
  const ops = await addPerson('omkar.bhatt@thinkvibes.com', 'Omkar Bhatt', 'ACTIVE', ['OPS_ADMIN'], 'Operations');
  // Feedback is reviewed by a membership, like issues.
  const reviewer = admin.id;
  await addPerson('lakshay.verma@thinkvibes.com', 'Lakshay Verma', 'PENDING', ['RIDER'], 'Engineering');
  await addPerson('nandini.rao@thinkvibes.com', 'Nandini Rao', 'PENDING', ['RIDER'], 'Sales');

  // ---------- Thinkvibes: history (Activity, and each employee's History) ----------
  const log = (action: string, entityType: string, entityId: string, at: Date, before?: object, after?: object, actor = admin.userId) =>
    prisma.auditLog.create({ data: { organizationId: org.id, actorUserId: actor, action, entityType, entityId, before, after, createdAt: at } });
  await log('MEMBER_APPROVED', 'membership', harsh.id, ago(40), { status: 'PENDING' }, { status: 'ACTIVE' });
  await log('MEMBER_DEPARTMENT_CHANGED', 'membership', harsh.id, ago(21), { team: 'Engineering' }, { team: harsh.department?.name ?? 'Design' });
  await log('MEMBER_DETAILS_CHANGED', 'membership', harsh.id, ago(6), { designation: 'Designer', office: null }, { designation: 'Senior Product Designer', office: 'Thinkvibes Software Private Limited - HQ' });
  for (const [i, d] of drivers.slice(0, 3).entries()) {
    if (d.driver) await log('DRIVER_VERIFIED', 'driver_profile', d.driver.id, ago(30 - i * 4), { status: 'PENDING' }, { status: 'VERIFIED' });
  }
  await log('ROLES_CHANGED', 'membership', ops.id, ago(2), { roles: [] }, { roles: ['OPS_ADMIN'] });

  // Announcements live in the activity log and reach people as notifications.
  const announcements = [
    { at: ago(9), title: 'Carpool week starts Monday', body: 'Share a ride to the office every day next week. Drivers with 20+ shared rides get a free lunch on Friday.' },
    { at: ago(1, 3), title: 'New parking spots for carpool cars', body: 'Basement B2, rows A and B, are now reserved for cars with 2 or more colleagues on board.' },
  ];
  for (const a of announcements) {
    await log('ANNOUNCEMENT_SENT', 'announcement', randomUUID(), a.at, undefined, { title: a.title, body: a.body, audience: {}, email: false, recipients: active.length });
    await prisma.notification.createMany({ data: active.map((m) => ({ userId: m.userId, organizationId: org.id, type: 'ANNOUNCEMENT', title: a.title, body: a.body, createdAt: a.at, readAt: a === announcements[0] ? a.at : null })) });
  }

  // ---------- Thinkvibes: employee issues and feedback ----------
  const issues: { by: string; against?: string; category: 'LATE_OR_NO_SHOW' | 'ROUTE' | 'APP_BUG' | 'COST' | 'UNSAFE_DRIVING'; text: string; status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'; at: Date; resolution?: string }[] = [
    { by: harsh.id, against: pick(drivers, 0).id, category: 'LATE_OR_NO_SHOW', text: 'The driver arrived 20 minutes late on Tuesday morning and did not message in the chat. I missed the 9:30 stand-up.', status: 'OPEN', at: ago(1, 5) },
    { by: pick(riders, 1).id, against: pick(drivers, 1).id, category: 'ROUTE', text: 'The driver took a long detour through MI Road both ways. The trip took 25 minutes more than usual.', status: 'IN_PROGRESS', at: ago(3) },
    { by: pick(riders, 2).id, category: 'APP_BUG', text: 'The boarding PIN did not show on my phone until I restarted the app.', status: 'RESOLVED', at: ago(8), resolution: 'Fixed in the latest app update. Please update the app from the store.' },
    { by: pick(riders, 3).id, category: 'COST', text: 'The cost share shown before the ride was different from what the driver asked for.', status: 'OPEN', at: ago(0, 6) },
    { by: pick(riders, 4).id, against: pick(drivers, 2).id, category: 'UNSAFE_DRIVING', text: 'The driver was using the phone while driving on the highway stretch.', status: 'IN_PROGRESS', at: ago(5) },
  ];
  for (const i of issues) {
    await prisma.issueReport.create({
      data: { organizationId: org.id, reporterMembershipId: i.by, againstMembershipId: i.against, category: i.category, description: i.text, status: i.status, assignedToId: i.status === 'OPEN' ? null : admin.id, resolution: i.resolution, resolvedAt: i.status === 'RESOLVED' ? ago(6) : null, createdAt: i.at },
    });
  }
  const feedback: { by: string; category: 'USABILITY' | 'MATCHING' | 'COMMUNICATION' | 'COST_SHARING' | 'GENERAL'; rating: number; text: string; status: 'NEW' | 'REVIEWED' }[] = [
    { by: harsh.id, category: 'USABILITY', rating: 5, text: 'Booking a seat takes less than a minute now. The Now / Later choice is great.', status: 'NEW' },
    { by: pick(riders, 5).id, category: 'MATCHING', rating: 3, text: 'Evening matches are good, but in the morning I often get drivers who leave 30 minutes early.', status: 'NEW' },
    { by: pick(riders, 6).id, category: 'COST_SHARING', rating: 4, text: 'Please show the cost share in the ride card before I request a seat.', status: 'REVIEWED' },
    { by: pick(riders, 7).id, category: 'COMMUNICATION', rating: 4, text: 'Chat with the driver works well. A "running late" quick reply would help.', status: 'NEW' },
    { by: pick(drivers, 3).id, category: 'GENERAL', rating: 5, text: 'Sharing my car saves me around 2,000 rupees a month on fuel. Love it.', status: 'REVIEWED' },
  ];
  for (const [n, f] of feedback.entries()) {
    await prisma.feedback.create({
      data: { organizationId: org.id, membershipId: f.by, category: f.category, rating: f.rating, comment: f.text, status: f.status, reviewedById: f.status === 'REVIEWED' ? reviewer : null, reviewedAt: f.status === 'REVIEWED' ? ago(1) : null, createdAt: ago(n + 1, 2) },
    });
  }

  // ---------- Thinkvibes: a survey and a resolved SOS ----------
  const survey = await prisma.survey.create({
    data: {
      organizationId: org.id,
      createdByMembershipId: admin.id,
      title: 'December commute survey',
      description: 'Two minutes to help us plan better carpools in the new year.',
      questions: [
        { id: 'overall', type: 'RATING', text: 'How happy are you with carpooling at Thinkvibes?' },
        { id: 'days', type: 'CHOICE', text: 'How many days a week do you come to the office?', options: ['1-2 days', '3 days', '4 days', '5 days'] },
        { id: 'better', type: 'TEXT', text: 'What one thing would make your commute better?' },
      ],
      status: 'PUBLISHED',
      publishedAt: ago(2),
      closesAt: ahead(12),
      audienceSize: active.length,
    },
  });
  await prisma.notification.createMany({ data: active.map((m) => ({ userId: m.userId, organizationId: org.id, type: 'SURVEY', title: 'New survey: December commute survey', body: 'Two minutes to help us plan better carpools in the new year.', data: { surveyId: survey.id }, createdAt: ago(2) })) });

  const pastRide = await prisma.ride.findFirst({ where: { organizationId: org.id, status: 'COMPLETED' }, orderBy: { departAt: 'desc' } });
  if (pastRide) {
    await prisma.sosEvent.create({
      data: { organizationId: org.id, rideId: pastRide.id, raisedByMembershipId: pick(riders, 8).id, status: 'RESOLVED', acknowledgedById: ops.id, acknowledgedAt: new Date(pastRide.departAt.getTime() + 6 * 60_000), resolvedById: ops.id, resolvedAt: new Date(pastRide.departAt.getTime() + 20 * 60_000), notes: 'Flat tyre on Tonk Road. Rider took an auto; driver is safe. Closed after a call with both.', createdAt: new Date(pastRide.departAt.getTime() + 5 * 60_000) },
    });
  }

  // ---------- Super admin: plan, bills, company issues, enquiries, announcements ----------
  await prisma.organization.update({ where: { id: org.id }, data: { planName: org.planName ?? 'Growth', seatPrice: org.seatPrice ?? 199, contactName: org.contactName ?? admin.user.name, contactEmail: org.contactEmail ?? admin.user.email } });
  const seats = active.length;
  const price = org.seatPrice ?? 199;
  await prisma.invoice.create({ data: { organizationId: org.id, number: 'TV-DEMO-001', periodStart: new Date('2026-11-01'), periodEnd: new Date('2026-11-30'), seats, seatPrice: price, amount: seats * price, dueAt: new Date('2026-12-05'), status: 'PAID', paidAt: ago(3), createdById: rydo.id, createdAt: ago(7) } });
  await prisma.invoice.create({ data: { organizationId: org.id, number: 'TV-DEMO-002', periodStart: new Date('2026-12-01'), periodEnd: new Date('2026-12-31'), seats, seatPrice: price, amount: seats * price, dueAt: new Date('2027-01-05'), status: 'SENT', notes: 'December seats. Thank you for carpooling with RYDO!', createdById: rydo.id, createdAt: ago(1) } });

  const ci1 = await prisma.companyIssue.create({ data: { organizationId: org.id, raisedById: admin.userId, type: 'EMPLOYEE_LIMIT', description: 'We are hiring 25 people in January. Can you raise our employee limit before 2 January so new joiners can sign up on day one?', priority: 'HIGH', createdAt: ago(0, 9) } });
  const ci2 = await prisma.companyIssue.create({ data: { organizationId: org.id, raisedById: admin.userId, type: 'SIGN_IN', description: 'Two employees say the email code arrives after 5 minutes. Is something wrong on your side?', status: 'RESOLVED', priority: 'NORMAL', ownerId: rydo.id, firstAnswerAt: ago(4, 20), resolution: 'Our email provider had a delay that morning. Codes now arrive in under 10 seconds.', resolvedAt: ago(4), createdAt: ago(5) } });
  await prisma.companyIssueReply.createMany({
    data: [
      { issueId: ci2.id, authorId: rydo.id, fromRydo: true, body: 'Thanks for telling us. We see a delay at our email provider this morning and are on it.', createdAt: ago(4, 20) },
      { issueId: ci2.id, authorId: admin.userId, fromRydo: false, body: 'Thanks, it works fine for both of them now.', createdAt: ago(4, 2) },
      { issueId: ci1.id, authorId: admin.userId, fromRydo: false, body: 'Adding: most of them will join the Engineering and Sales teams.', createdAt: ago(0, 8) },
    ],
  });

  const inquiries = [
    { companyName: 'Nimbus Cloud Labs', contactName: 'Aditi Kulkarni', contactDesignation: 'HR Manager', workEmail: 'aditi@nimbuscloud.test', companySize: '201-500', city: 'Pune', status: 'NEW' as const, message: 'We have 300 people in one office and parking is a problem. Can we try RYDO for a month?', at: ago(0, 4) },
    { companyName: 'Greenleaf Foods', contactName: 'Sameer Khan', contactDesignation: 'Admin Head', workEmail: 'sameer@greenleaf.test', companySize: '51-200', city: 'Jaipur', status: 'CONTACTED' as const, message: 'Looking for a carpool app for our factory and office staff.', at: ago(3) },
    { companyName: 'Orbit Fintech', contactName: 'Neha Batra', contactDesignation: 'People Ops', workEmail: 'neha@orbitfintech.test', companySize: '501-1000', city: 'Gurugram', status: 'COMPLETED' as const, message: 'Please send the onboarding form.', at: ago(6) },
  ];
  for (const q of inquiries) {
    await prisma.onboardingInquiry.create({ data: { companyName: q.companyName, contactName: q.contactName, contactDesignation: q.contactDesignation, workEmail: q.workEmail, companySize: q.companySize, city: q.city, message: q.message, status: q.status, handledById: q.status === 'NEW' ? null : rydo.id, createdAt: q.at } });
  }

  const clients = await prisma.organization.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
  const orgAdmins = await prisma.membership.count({ where: { organizationId: { in: clients.map((c) => c.id) }, status: 'ACTIVE', roles: { some: { role: 'ORG_ADMIN' } } } });
  await prisma.broadcast.createMany({
    data: [
      { subject: 'New: Now or Later when finding a ride', body: 'Employees can now ask for a ride leaving right now, or plan one for later, from the Find a ride screen.', audience: 'ALL', orgIds: [], sentTo: orgAdmins, sentById: rydo.id, createdAt: ago(4) },
      { subject: 'Planned maintenance on Sunday 14 December, 2-3 AM', body: 'RYDO will be unavailable for up to one hour. Rides already booked are not affected.', audience: 'ALL', orgIds: [], sentTo: orgAdmins, sentById: rydo.id, createdAt: ago(1) },
    ],
  });

  // ---------- Employee: Harsh Vardhan ----------
  // Ratings on Harsh's completed trips, both ways.
  const done = await prisma.booking.findMany({ where: { riderMembershipId: harsh.id, status: 'COMPLETED' }, include: { ride: true } });
  const comments = ['On time and friendly. Great co-passenger!', 'Always ready at the pickup point.', 'Pleasant ride, thanks Harsh.'];
  for (const [i, b] of done.entries()) {
    await prisma.rating.createMany({
      data: [
        { organizationId: org.id, rideId: b.rideId, raterMembershipId: b.ride.driverMembershipId, rateeMembershipId: harsh.id, stars: i === 1 ? 4 : 5, comment: comments[i % comments.length], createdAt: b.ride.departAt },
        { organizationId: org.id, rideId: b.rideId, raterMembershipId: harsh.id, rateeMembershipId: b.ride.driverMembershipId, stars: 5, comment: 'Smooth drive and good music.', createdAt: b.ride.departAt },
      ],
      skipDuplicates: true,
    });
  }

  // A booked ride tomorrow morning (or the next one to the office), and a seat request still waiting.
  const open = await prisma.$queryRaw<{ id: string; depart_at: Date; driver: string; seats_total: number; seats_booked: number }[]>`
    SELECT r.id, r.depart_at, r.driver_membership_id AS driver, r.seats_total, r.seats_booked
    FROM rides r
    WHERE r.organization_id = ${org.id}::uuid AND r.status = 'SCHEDULED' AND r.depart_at > now() + interval '6 hours'
      AND r.seats_booked < r.seats_total AND NOT r.women_only AND r.driver_membership_id <> ${harsh.id}::uuid
      AND NOT EXISTS (SELECT 1 FROM ride_requests q WHERE q.ride_id = r.id AND q.rider_membership_id = ${harsh.id}::uuid)
    ORDER BY (r.direction = 'TO_OFFICE') DESC, r.depart_at
    LIMIT 2`;
  const [booked, waiting] = open;
  if (booked) {
    const requestId = randomUUID();
    const bookingId = randomUUID();
    await prisma.$executeRaw`
      INSERT INTO ride_requests (id, organization_id, ride_id, rider_membership_id, seats, pickup_label, pickup, drop_label, "drop", match_score, status, expires_at, decided_at, created_at)
      SELECT ${requestId}::uuid, r.organization_id, r.id, ${harsh.id}::uuid, 1, r.origin_label, r.origin, r.destination_label, r.destination, 92, 'ACCEPTED', r.depart_at, now() - interval '2 hours', now() - interval '3 hours'
      FROM rides r WHERE r.id = ${booked.id}::uuid`;
    await prisma.$executeRaw`
      INSERT INTO bookings (id, organization_id, ride_id, request_id, rider_membership_id, seats, pickup_label, pickup, drop_label, "drop", pin, status, cost_share_est, created_at, updated_at)
      SELECT ${bookingId}::uuid, r.organization_id, r.id, ${requestId}::uuid, ${harsh.id}::uuid, 1, r.origin_label, r.origin, r.destination_label, r.destination, ${String(randomInt(1000, 10000))}, 'CONFIRMED', 60, now() - interval '2 hours', now()
      FROM rides r WHERE r.id = ${booked.id}::uuid`;
    await prisma.$executeRaw`UPDATE rides SET seats_booked = seats_booked + 1, status = CASE WHEN seats_booked + 1 >= seats_total THEN 'FULL'::"RideStatus" ELSE status END WHERE id = ${booked.id}::uuid`;

    const driver = await prisma.membership.findUniqueOrThrow({ where: { id: booked.driver }, include: { user: true } });
    const driverName = driver.user.name ?? 'Your driver';
    await prisma.message.createMany({
      data: [
        { organizationId: org.id, rideId: booked.id, senderMembershipId: harsh.id, riderMembershipId: harsh.id, body: 'Hi! Thanks for accepting. I will be at the pickup point on time.', readAt: ago(0, 1), createdAt: ago(0, 2) },
        { organizationId: org.id, rideId: booked.id, senderMembershipId: driver.id, riderMembershipId: harsh.id, body: 'Great, see you there. I drive a white car, I will wait near the main gate.', createdAt: ago(0, 1) },
      ],
    });
    await prisma.notification.createMany({
      data: [
        { userId: harsh.userId, organizationId: org.id, type: 'REQUEST_ACCEPTED', title: `${driverName} accepted your seat request`, body: 'Your seat is booked. Show your boarding PIN when you get in.', data: { rideId: booked.id }, createdAt: ago(0, 2) },
        { userId: harsh.userId, organizationId: org.id, type: 'CHAT_MESSAGE', title: `New message from ${driverName}`, body: 'Great, see you there. I drive a white car, I will wait near the main gate.', data: { rideId: booked.id, riderMembershipId: harsh.id }, createdAt: ago(0, 1) },
      ],
    });
    // His planned week: office days, with tomorrow's ride linked.
    const bookedDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(booked.depart_at);
    for (let d = 0; d < 7; d++) {
      const date = istDay(d);
      const dow = date.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      await prisma.commuteDay.upsert({
        where: { membershipId_date: { membershipId: harsh.id, date } },
        update: {},
        create: { organizationId: org.id, membershipId: harsh.id, date, status: dow === 5 ? 'WFH' : 'OFFICE', toOfficeTime: dow === 5 ? null : timeOfDay('09:00'), toHomeTime: dow === 5 ? null : timeOfDay('18:30'), autoBook: true, toOfficeBookingId: date.toISOString().slice(0, 10) === bookedDay ? bookingId : null },
      });
    }
  }
  if (waiting) {
    await prisma.$executeRaw`
      INSERT INTO ride_requests (id, organization_id, ride_id, rider_membership_id, seats, pickup_label, pickup, drop_label, "drop", match_score, status, expires_at, created_at)
      SELECT ${randomUUID()}::uuid, r.organization_id, r.id, ${harsh.id}::uuid, 1, r.origin_label, r.origin, r.destination_label, r.destination, 84, 'PENDING', LEAST(r.depart_at, now() + interval '1 day'), now() - interval '30 minutes'
      FROM rides r WHERE r.id = ${waiting.id}::uuid`;
  }
  await prisma.notification.create({ data: { userId: harsh.userId, organizationId: org.id, type: 'ISSUE_UPDATE', title: 'Your report is being looked at', body: 'HR is looking into your report about a late driver. We will tell you when it is resolved.', createdAt: ago(0, 3) } });

  console.log(
    [
      `Thinkvibes demo data added (company ${org.name}).`,
      `Super admin: ${rydo.email}. Org admin: ${admin.user.email}. Ops admin: omkar.bhatt@thinkvibes.com. Employee: ${harsh.user.email}.`,
      `Harsh: ${done.length} completed trips rated, ${booked ? '1 upcoming booking' : 'no free upcoming ride found'}, ${waiting ? '1 seat request waiting' : 'no request'}.`,
    ].join('\n'),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
