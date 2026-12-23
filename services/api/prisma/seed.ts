/**
 * Local demo data. Safe to run again (upserts).
 * Super Admin = SEED_SUPER_ADMIN_EMAIL. Demo company "Acme Tech" uses the reserved domain acme.test,
 * so no real person ever gets these emails (Mailpit catches them locally).
 */
import { OrgRole, PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/password';
import { CreateBucketCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** A tiny one-page PDF with a few lines of text, used as a stand-in for scanned documents. */
function samplePdf(lines: string[]) {
  const text = lines.map((l, i) => `BT /F1 ${i === 0 ? 20 : 13} Tf 60 ${740 - i * 30} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

const s3 = new S3Client({
  region: process.env.S3_REGION ?? 'ap-south-1',
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: !!process.env.S3_ENDPOINT,
  credentials: { accessKeyId: process.env.S3_ACCESS_KEY ?? '', secretAccessKey: process.env.S3_SECRET_KEY ?? '' },
});
const bucket = process.env.S3_BUCKET ?? 'rydo-documents';
async function putSample(key: string, lines: string[]) {
  await s3.send(new HeadBucketCommand({ Bucket: bucket })).catch(() => s3.send(new CreateBucketCommand({ Bucket: bucket })));
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: samplePdf(lines), ContentType: 'application/pdf' }));
}

const prisma = new PrismaClient();

async function main() {
  const superEmail = (process.env.SEED_SUPER_ADMIN_EMAIL ?? 'admin@rydo.local').toLowerCase();
  // Local-only password for every demo account below (web sign-in). Never overwrites a password someone set.
  const devPassword = process.env.SEED_DEV_PASSWORD ?? 'Rydo@2026';
  const passwordHash = await hashPassword(devPassword);
  const withPassword = async (email: string) => prisma.user.updateMany({ where: { email, passwordHash: null }, data: { passwordHash } });

  const superAdmin = await prisma.user.upsert({ where: { email: superEmail }, update: {}, create: { email: superEmail, name: 'RYDO Admin' } });
  await withPassword(superEmail);
  await prisma.platformAdmin.upsert({ where: { userId_role: { userId: superAdmin.id, role: 'SUPER_ADMIN' } }, update: {}, create: { userId: superAdmin.id, role: 'SUPER_ADMIN' } });

  const acme = await prisma.organization.upsert({
    where: { slug: 'acme' },
    update: {},
    create: { name: 'Acme Tech', slug: 'acme', emailDomains: ['acme.test'], status: 'ACTIVE', licenses: { create: [{ product: 'SHARE', notes: 'Demo licence' }] } },
  });

  const people: { email: string; name: string; status: 'ACTIVE' | 'PENDING'; roles: ('ORG_ADMIN' | 'HR_ADMIN' | 'OPS_ADMIN' | 'RIDER' | 'DRIVER')[]; gender?: 'FEMALE' | 'MALE' }[] = [
    { email: 'hr@acme.test', name: 'Meera Iyer', status: 'ACTIVE', roles: ['ORG_ADMIN', 'HR_ADMIN'] },
    { email: 'ops@acme.test', name: 'Omkar Ops', status: 'ACTIVE', roles: ['OPS_ADMIN'] },
    { email: 'rahul@acme.test', name: 'Rahul M.', status: 'ACTIVE', roles: ['RIDER'], gender: 'MALE' },
    { email: 'sneha@acme.test', name: 'Sneha R.', status: 'ACTIVE', roles: ['RIDER', 'DRIVER'], gender: 'FEMALE' },
    { email: 'priya@acme.test', name: 'Priya S.', status: 'ACTIVE', roles: ['RIDER'], gender: 'FEMALE' },
    { email: 'arjun@acme.test', name: 'Arjun T.', status: 'ACTIVE', roles: ['RIDER'], gender: 'MALE' },
    { email: 'neha@acme.test', name: 'Neha Joshi', status: 'PENDING', roles: ['RIDER'] },
    { email: 'karthik@acme.test', name: 'Karthik S.', status: 'PENDING', roles: ['RIDER'] },
  ];
  for (const p of people) {
    const user = await prisma.user.upsert({ where: { email: p.email }, update: p.gender ? { gender: p.gender } : {}, create: { email: p.email, name: p.name, gender: p.gender } });
    const m = await prisma.membership.upsert({
      where: { organizationId_userId: { organizationId: acme.id, userId: user.id } },
      update: {},
      create: { organizationId: acme.id, userId: user.id, status: p.status },
    });
    await withPassword(p.email);
    for (const role of p.roles) {
      await prisma.membershipRole.upsert({ where: { membershipId_role: { membershipId: m.id, role } }, update: {}, create: { membershipId: m.id, role } });
    }
  }
  // Demo drivers for the HR review page: Rahul waits for verification, Sneha is verified but her license expires soon.
  const day = 86_400_000;
  const drivers = [
    { email: 'rahul@acme.test', status: 'PENDING' as const, car: { make: 'Honda', model: 'City', color: 'White', plateNumber: 'KA 01 AB 1234', seatCapacity: 3 }, licenseExpiry: new Date(Date.now() + 900 * day), rcExpiry: new Date(Date.now() + 2000 * day) },
    { email: 'sneha@acme.test', status: 'VERIFIED' as const, car: { make: 'Hyundai', model: 'i20', color: 'Grey', plateNumber: 'KA 03 MN 4521', seatCapacity: 3 }, licenseExpiry: new Date(Date.now() + 20 * day), rcExpiry: new Date(Date.now() + 1500 * day) },
  ];
  for (const d of drivers) {
    const m = await prisma.membership.findFirstOrThrow({ where: { organizationId: acme.id, user: { email: d.email } }, include: { user: true } });
    if (await prisma.driverProfile.findUnique({ where: { membershipId: m.id } })) continue;
    const profile = await prisma.driverProfile.create({
      data: { membershipId: m.id, status: d.status, verifiedAt: d.status === 'VERIFIED' ? new Date() : null, applicationStatus: 'WITH_HR', submittedAt: new Date(), dateOfBirth: new Date('1992-04-15'), licenseClass: 'LMV', drivingSince: 2014 },
    });
    const vehicle = await prisma.vehicle.create({ data: { checkStatus: 'VERIFIED', organizationId: acme.id, driverProfileId: profile.id, type: 'CAR', hasAc: true, isDefault: true, ...d.car } });
    const docStatus = d.status === 'VERIFIED' ? 'APPROVED' : 'PENDING';
    const licenseKey = `orgs/${acme.id}/drivers/${profile.id}/driving_license-sample.pdf`;
    const rcKey = `orgs/${acme.id}/drivers/${profile.id}/vehicle_rc-sample.pdf`;
    const insuranceKey = `orgs/${acme.id}/drivers/${profile.id}/insurance-sample.pdf`;
    try {
      await putSample(licenseKey, ['SAMPLE DRIVING LICENSE', `Name: ${m.user.name}`, 'DL No: KA0120190001234', `Valid till: ${d.licenseExpiry.toISOString().slice(0, 10)}`, 'Demo document - not real']);
      await putSample(rcKey, ['SAMPLE REGISTRATION CERTIFICATE', `Owner: ${m.user.name}`, `Reg No: ${d.car.plateNumber}`, `${d.car.make} ${d.car.model}, ${d.car.color}`, 'Demo document - not real']);
      await putSample(insuranceKey, ['SAMPLE MOTOR INSURANCE POLICY', `Insured: ${m.user.name}`, `Vehicle: ${d.car.plateNumber}`, 'Demo document - not real']);
    } catch (e) {
      console.warn(`Could not upload sample documents (is storage running?): ${(e as Error).message}`);
    }
    await prisma.document.createMany({
      data: [
        { organizationId: acme.id, driverProfileId: profile.id, kind: 'DRIVING_LICENSE', storageKey: licenseKey, number: 'KA0120190001234', expiresAt: d.licenseExpiry, status: docStatus },
        { organizationId: acme.id, driverProfileId: profile.id, vehicleId: vehicle.id, kind: 'VEHICLE_RC', storageKey: rcKey, number: `RC-${d.car.plateNumber.replace(/ /g, '')}`, expiresAt: d.rcExpiry, status: docStatus },
        { organizationId: acme.id, driverProfileId: profile.id, vehicleId: vehicle.id, kind: 'INSURANCE', storageKey: insuranceKey, number: `POL-${d.car.plateNumber.replace(/ /g, '')}`, expiresAt: d.rcExpiry, status: docStatus },
      ],
    });
  }

  const campus = await seedCampus(prisma, withPassword);
  const enterprise = await seedEnterprise(prisma, withPassword);
  console.log(`Seeded: super admin ${superEmail}, company "Acme Tech" (acme.test) with ${people.length} people. RYDO Campus: ${campus}. Enterprise: ${enterprise}. Admin web password: ${devPassword}`);
}

// ───────────── RYDO Campus demo school ─────────────
// "Greenfield Public School" (greenfield.test), Jaipur. Runs once: if the school is already there, nothing changes.
// Office logins (password = SEED_DEV_PASSWORD): transport@greenfield.test (transport in-charge, school admin),
// principal@greenfield.test (view only), office@greenfield.test (front office). Parents sign in with an email code.
const DAY = 86_400_000;
const date = (daysFromNow: number) => new Date(new Date(Date.now() + daysFromNow * DAY).toISOString().slice(0, 10) + 'T00:00:00.000Z');

async function seedCampus(prisma: PrismaClient, withPassword: (email: string) => Promise<unknown>) {
  if (await prisma.organization.findUnique({ where: { slug: 'greenfield' } })) return 'Greenfield Public School already there';

  const org = await prisma.organization.create({
    data: {
      name: 'Greenfield Public School',
      slug: 'greenfield',
      kind: 'SCHOOL',
      emailDomains: ['greenfield.test'],
      status: 'ACTIVE',
      timezone: 'Asia/Kolkata',
      features: { share: false, enterprise: false, campus: true },
      contactName: 'Sunita Sharma',
      contactEmail: 'transport@greenfield.test',
      campusSettings: { handoverCodeUpToClass: 5, maxRideMinutes: 60, alertStopsBefore: 1, womanAttendantRequired: true, morningShiftStart: '07:45', afternoonShiftEnd: '14:00' },
      licenses: { create: [{ product: 'CAMPUS', notes: 'Demo licence', seatLimit: 600, vehicleLimit: 20, expiresAt: new Date(Date.now() + 365 * DAY), addOns: ['FEES'] }] },
    },
  });
  const organizationId = org.id;

  // Office people (web): password from SEED_DEV_PASSWORD, or sign in with an email code.
  const office: { email: string; name: string; roles: OrgRole[] }[] = [
    { email: 'transport@greenfield.test', name: 'Sunita Sharma', roles: ['ORG_ADMIN', 'TRANSPORT_INCHARGE'] },
    { email: 'principal@greenfield.test', name: 'Dr. Anil Joshi', roles: ['PRINCIPAL'] },
    { email: 'office@greenfield.test', name: 'Ritu Agarwal', roles: ['FRONT_OFFICE'] },
  ];
  for (const p of office) {
    const user = await prisma.user.upsert({ where: { email: p.email }, update: {}, create: { email: p.email, name: p.name } });
    await prisma.membership.create({ data: { organizationId, userId: user.id, status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', decidedAt: new Date(), roles: { create: p.roles.map((role) => ({ role })) } } });
    await withPassword(p.email);
  }

  const bus = async (number: string, plateNumber: string, seats: number, extra: Partial<{ insuranceUntil: Date; inWorkshop: boolean }> = {}) =>
    prisma.campusBus.create({
      data: { organizationId, number, plateNumber, seats, hasCctv: true, hasGps: true, fitnessUntil: date(240), insuranceUntil: date(300), permitUntil: date(400), pucUntil: date(90), ...extra },
    });
  const bus7 = await bus('Bus 7', 'RJ14 PA 7009', 40);
  const bus12 = await bus('Bus 12', 'RJ14 PB 1212', 32, { insuranceUntil: date(12) });
  await bus('Bus 3', 'RJ14 PA 3003', 40, { inWorkshop: true });

  const staff = async (kind: 'DRIVER' | 'ATTENDANT', name: string, phone: string, policeCheck: 'VERIFIED' | 'PENDING' = 'VERIFIED') =>
    prisma.campusStaff.create({
      data: { organizationId, kind, name, phone, policeCheck, ...(kind === 'DRIVER' ? { licenceNumber: `RJ14 2011 ${phone.slice(-4)}`, licenceUntil: date(700) } : {}) },
    });
  const suresh = await staff('DRIVER', 'Suresh Meena', '98290 11001');
  const ramesh = await staff('DRIVER', 'Ramesh Gurjar', '98290 11002');
  await staff('DRIVER', 'Mahesh Saini', '98290 11003', 'PENDING');
  const sunitaDevi = await staff('ATTENDANT', 'Sunita Devi', '98290 22001');
  const kavita = await staff('ATTENDANT', 'Kavita Sharma', '98290 22002');
  await staff('ATTENDANT', 'Pooja Verma', '98290 22003', 'PENDING');

  const route = async (name: string, crew: { busId: string; driverId: string; attendantId: string }, stops: [string, string, number, number, string, string][]) => {
    const r = await prisma.campusRoute.create({ data: { organizationId, name, ...crew } });
    const ids: string[] = [];
    for (const [i, [stopName, landmark, lat, lng, pickupTime, dropTime]] of stops.entries()) {
      ids.push((await prisma.campusRouteStop.create({ data: { organizationId, routeId: r.id, position: i + 1, name: stopName, landmark, lat, lng, pickupTime, dropTime, monthlyFee: 1800 } })).id);
    }
    return ids;
  };
  const r7 = await route('Route 7 Vaishali Nagar', { busId: bus7.id, driverId: suresh.id, attendantId: sunitaDevi.id }, [
    ['Amrapali Circle', 'Near the fountain', 26.9105, 75.7366, '07:05', '14:34'],
    ['Gandhi Path', 'Opposite the petrol pump', 26.9047, 75.7448, '07:12', '14:26'],
    ['Chitrakoot Stadium', 'Gate 2', 26.8979, 75.7509, '07:20', '14:18'],
    ['Queens Road', 'Bus stand', 26.8921, 75.7626, '07:28', '14:10'],
  ]);
  const r12 = await route('Route 12 Jagatpura', { busId: bus12.id, driverId: ramesh.id, attendantId: kavita.id }, [
    ['Jagatpura Flyover', 'Below the flyover', 26.8279, 75.8441, '07:00', '14:40'],
    ['Akshaya Patra', 'Temple gate', 26.8357, 75.8312, '07:10', '14:30'],
    ['Malviya Nagar Sector 6', 'Park corner', 26.8541, 75.8167, '07:22', '14:16'],
  ]);

  const kids: [string, string, string, string, string, string, string][] = [
    // admission no, name, class, section, stop, parent name, parent email
    ['GF-1001', 'Aarav Mehta', '4', 'B', r7[0], 'Neha Mehta', 'neha.mehta@parents.test'],
    ['GF-1002', 'Siya Mehta', 'UKG', 'A', r7[0], 'Neha Mehta', 'neha.mehta@parents.test'],
    ['GF-1003', 'Kabir Singh', '7', 'A', r7[1], 'Harpreet Singh', 'harpreet@parents.test'],
    ['GF-1004', 'Ananya Gupta', '2', 'C', r7[1], 'Pooja Gupta', 'pooja.gupta@parents.test'],
    ['GF-1005', 'Vihaan Jain', '9', 'B', r7[2], 'Rakesh Jain', 'rakesh.jain@parents.test'],
    ['GF-1006', 'Myra Khandelwal', '1', 'A', r7[3], 'Shalini Khandelwal', 'shalini@parents.test'],
    ['GF-1007', 'Reyansh Sharma', '5', 'A', r12[0], 'Amit Sharma', 'amit.sharma@parents.test'],
    ['GF-1008', 'Ira Choudhary', '3', 'B', r12[1], 'Deepa Choudhary', 'deepa@parents.test'],
    ['GF-1009', 'Dev Malhotra', '11', 'A', r12[2], 'Vikram Malhotra', 'vikram@parents.test'],
    ['GF-1010', 'Tanya Rathore', '6', 'C', r12[2], '', ''],
  ];
  for (const [admissionNo, name, className, section, stopId, parentName, parentEmail] of kids) {
    const s = await prisma.student.create({ data: { organizationId, admissionNo, name, className, section, stopId, staffNote: admissionNo === 'GF-1001' ? 'Inhaler in the school bag' : null } });
    if (!parentEmail) continue;
    const user = await prisma.user.upsert({ where: { email: parentEmail }, update: {}, create: { email: parentEmail, name: parentName } });
    const m = await prisma.membership.upsert({
      where: { organizationId_userId: { organizationId, userId: user.id } },
      update: {},
      create: { organizationId, userId: user.id, status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', decidedAt: new Date(), roles: { create: [{ role: 'PARENT' }] } },
    });
    await prisma.guardianLink.create({
      data: { organizationId, studentId: s.id, name: parentName, relation: 'Parent', email: parentEmail, membershipId: m.id, isPrimary: true, status: admissionNo === 'GF-1009' ? 'PENDING' : 'APPROVED', decidedAt: new Date() },
    });
  }
  await prisma.pickupPerson.create({ data: { organizationId, studentId: (await prisma.student.findFirstOrThrow({ where: { organizationId, admissionNo: 'GF-1001' } })).id, name: 'Ramesh Mehta', relation: 'Grandfather', phone: '98290 33001', approved: true } });

  await prisma.campusHoliday.createMany({
    data: [
      { organizationId, date: date(10), name: 'Winter break' },
      { organizationId, date: date(11), name: 'Winter break' },
      { organizationId, date: date(41), name: 'Republic Day' },
    ],
  });

  return 'Greenfield Public School (greenfield.test): sign in as transport@greenfield.test, principal@ or office@';
}

// RYDO Enterprise demo company: fixed employee shuttles, fleet readiness and seat bookings.
async function seedEnterprise(prisma: PrismaClient, withPassword: (email: string) => Promise<unknown>) {
  const org = await prisma.organization.upsert({
    where: { slug: 'northstar' },
    update: { features: { share: false, enterprise: true, campus: false } },
    create: { name: 'Northstar Services', slug: 'northstar', emailDomains: ['northstar.test'], status: 'ACTIVE', features: { share: false, enterprise: true, campus: false }, contactName: 'Nisha Kapoor', contactEmail: 'enterprise@northstar.test' },
  });
  await prisma.license.upsert({
    where: { organizationId_product: { organizationId: org.id, product: 'ENTERPRISE' } },
    update: { status: 'ACTIVE', expiresAt: new Date(Date.now() + 365 * DAY) },
    create: { organizationId: org.id, product: 'ENTERPRISE', status: 'ACTIVE', notes: 'Demo Enterprise licence', expiresAt: new Date(Date.now() + 365 * DAY) },
  });
  const admin = await prisma.user.upsert({ where: { email: 'enterprise@northstar.test' }, update: { name: 'Nisha Kapoor' }, create: { email: 'enterprise@northstar.test', name: 'Nisha Kapoor' } });
  await withPassword(admin.email);
  const adminMembership = await prisma.membership.upsert({ where: { organizationId_userId: { organizationId: org.id, userId: admin.id } }, update: { status: 'ACTIVE' }, create: { organizationId: org.id, userId: admin.id, status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN' } });
  for (const role of ['ORG_ADMIN', 'OPS_ADMIN'] as const) await prisma.membershipRole.upsert({ where: { membershipId_role: { membershipId: adminMembership.id, role } }, update: {}, create: { membershipId: adminMembership.id, role } });
  if (await prisma.enterpriseRoute.count({ where: { organizationId: org.id } })) return 'Northstar Services already there';

  const employees = [] as { membershipId: string; name: string }[];
  for (const [email, name] of [['aarav@northstar.test', 'Aarav Mehta'], ['sana@northstar.test', 'Sana Khan'], ['vikas@northstar.test', 'Vikas Rao']] as const) {
    const user = await prisma.user.upsert({ where: { email }, update: { name }, create: { email, name } });
    await withPassword(email);
    const membership = await prisma.membership.create({ data: { organizationId: org.id, userId: user.id, status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', roles: { create: [{ role: 'RIDER' }] } } });
    employees.push({ membershipId: membership.id, name });
  }
  const van = await prisma.enterpriseVehicle.create({ data: { organizationId: org.id, name: 'Northstar Shuttle 01', plateNumber: 'DL 01 NS 2401', type: '12-seater shuttle', capacity: 12, vendor: 'Northstar Mobility', driverName: 'Rakesh Yadav', driverPhone: '9876501201', status: 'READY' } });
  await prisma.enterpriseVehicle.create({ data: { organizationId: org.id, name: 'Northstar Shuttle 02', plateNumber: 'DL 01 NS 2402', type: '18-seater shuttle', capacity: 18, vendor: 'Northstar Mobility', driverName: 'Farhan Ali', driverPhone: '9876501202', status: 'MAINTENANCE' } });
  const route = await prisma.enterpriseRoute.create({ data: { organizationId: org.id, vehicleId: van.id, name: 'Noida Sector 62 to HQ', shift: 'MORNING', origin: 'Noida Sector 62', destination: 'Northstar HQ, Gurugram', startTime: '07:30', endTime: '08:35', capacity: 12, stops: { create: [{ name: 'Sector 62 Metro', sequence: 1, pickupTime: '07:30' }, { name: 'Botanical Garden', sequence: 2, pickupTime: '07:48' }, { name: 'IFFCO Chowk', sequence: 3, pickupTime: '08:18' }] } } });
  const travelDate = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  for (const employee of employees.slice(0, 2)) await prisma.enterpriseBooking.create({ data: { organizationId: org.id, membershipId: employee.membershipId, routeId: route.id, travelDate, status: 'CONFIRMED' } });
  return 'Northstar Services seeded';
}

main().finally(() => prisma.$disconnect());
