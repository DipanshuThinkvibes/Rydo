/**
 * Demo client "Talent Bridge" in the DEV database, so a second company can book the Thinkvibes rides.
 * Every company that is active and has a valid RYDO Share licence shares rides with the others, so Talent Bridge
 * employees (for example Vivek) find Thinkvibes rides in Find a ride, e.g. Malviya Nagar → New Aatish Market.
 * Adds: the company (rules and features copied from Thinkvibes, licences for the same products), an office in
 * Mansarovar, teams, an org admin and employees. New accounts get the local dev password (SEED_DEV_PASSWORD).
 * Every id it adds is written to demo-data.json, so remove-demo-data.js deletes exactly this company again.
 *
 * Run from services/api:   npx dotenv -e .env -- node -r ts-node/register/transpile-only scripts/demo-talentbridge/add-demo-data.js
 * Remove it again:         npx dotenv -e .env -- node scripts/demo-talentbridge/remove-demo-data.js
 */
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

const COLORS = ['#2563eb', '#7c3aed', '#059669', '#ea580c', '#db2777'];
/** A square avatar with the person's initials. */
const avatar = (name, i) => {
  const initials = name.split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><rect width="400" height="400" fill="${COLORS[i % COLORS.length]}"/><text x="200" y="200" dy=".35em" text-anchor="middle" font-family="Arial, sans-serif" font-size="150" font-weight="700" fill="#fff">${initials}</text></svg>`;
};

const MANIFEST = path.join(__dirname, 'demo-data.json');
const DOMAIN = 'talentbridge.test';
const TEAMS = ['Engineering', 'Recruitment', 'Sales', 'HR'];
// [name, email, team, roles, gender]
const PEOPLE = [
  ['Neha Arora', `neha.arora@${DOMAIN}`, 'HR', ['ORG_ADMIN', 'HR_ADMIN'], 'FEMALE'],
  ['Vivek Mehta', `vivek.mehta@${DOMAIN}`, 'Engineering', ['RIDER'], 'MALE'],
  ['Pooja Saini', `pooja.saini@${DOMAIN}`, 'Recruitment', ['RIDER'], 'FEMALE'],
  ['Aman Khandelwal', `aman.khandelwal@${DOMAIN}`, 'Sales', ['RIDER'], 'MALE'],
  ['Ritu Sharma', `ritu.sharma@${DOMAIN}`, 'Engineering', ['RIDER'], 'FEMALE'],
];
const OFFICE = { name: 'Talent Bridge - Mansarovar', address: 'New Aatish Market, Mansarovar, Jaipur, Rajasthan 302020', lat: 26.882, lng: 75.764 };

async function main() {
  if (fs.existsSync(MANIFEST)) throw new Error('Talent Bridge is already there (demo-data.json exists). Remove it first.');
  const p = new PrismaClient();
  if (await p.organization.findFirst({ where: { OR: [{ slug: 'talent-bridge' }, { emailDomains: { has: DOMAIN } }] } })) throw new Error('A company with slug talent-bridge or domain talentbridge.test already exists.');
  const tv = await p.organization.findFirstOrThrow({ where: { emailDomains: { has: 'thinkvibes.com' } }, include: { licenses: true } });
  const superAdmin = await p.platformAdmin.findFirst({ where: { role: 'SUPER_ADMIN' } });
  // The app's own password hashing (a .ts file, hence ts-node in the run command).
  const { hashPassword } = require('../../src/auth/password');
  const passwordHash = await hashPassword(process.env.SEED_DEV_PASSWORD ?? 'Rydo@2026');
  const out = { company: 'Talent Bridge', organizationId: null, createdUserIds: [], addedAt: new Date().toISOString() };

  await p.$transaction(async (tx) => {
    const org = await tx.organization.create({
      data: {
        name: 'Talent Bridge',
        slug: 'talent-bridge',
        emailDomains: [DOMAIN],
        timezone: 'Asia/Kolkata',
        status: 'ACTIVE',
        settings: tv.settings ?? {},
        features: tv.features ?? {},
        maxEmployees: 100,
        contactName: 'Neha Arora',
        contactEmail: `neha.arora@${DOMAIN}`,
        details: { industry: 'Staffing and recruitment', city: 'Jaipur', size: '51-200' },
        licenses: { create: tv.licenses.filter((l) => l.status === 'ACTIVE').map((l) => ({ product: l.product, issuedById: superAdmin?.userId ?? null, notes: 'Demo licence' })) },
      },
    });
    out.organizationId = org.id;
    await tx.$executeRaw`
      INSERT INTO offices (id, organization_id, name, address, location, is_default)
      VALUES (gen_random_uuid(), ${org.id}::uuid, ${OFFICE.name}, ${OFFICE.address}, ST_SetSRID(ST_MakePoint(${OFFICE.lng}, ${OFFICE.lat}), 4326)::geography, true)`;
    await tx.department.createMany({ data: TEAMS.map((name) => ({ organizationId: org.id, name })) });
    const teams = await tx.department.findMany({ where: { organizationId: org.id } });

    let adminMs = null;
    for (const [name, email, team, roles, gender] of PEOPLE) {
      let user = await tx.user.findUnique({ where: { email } });
      if (!user) {
        user = await tx.user.create({ data: { email, name, gender, passwordHash, emailVerifiedAt: new Date() } });
        out.createdUserIds.push(user.id);
      }
      const m = await tx.membership.create({
        data: { organizationId: org.id, userId: user.id, departmentId: teams.find((t) => t.name === team)?.id ?? null, status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', decidedAt: new Date(), decidedById: adminMs },
      });
      if (!adminMs) adminMs = m.id;
      await tx.membershipRole.createMany({ data: roles.map((role) => ({ membershipId: m.id, role })) });
    }
    await tx.auditLog.create({
      data: { organizationId: org.id, actorUserId: superAdmin?.userId ?? null, action: 'CLIENT_ONBOARDED', entityType: 'organization', entityId: org.id, after: { company: { name: 'Talent Bridge', emailDomains: [DOMAIN] }, admin: PEOPLE[0][1], offices: 1 } },
    });
  });

  // RYDO asks everyone for a profile photo before anything else, so each new demo account gets an initials avatar.
  out.photoKeys = [];
  const s3 = new S3Client({ endpoint: process.env.S3_ENDPOINT, region: process.env.S3_REGION ?? 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: process.env.S3_ACCESS_KEY, secretAccessKey: process.env.S3_SECRET_KEY } });
  for (const [i, id] of out.createdUserIds.entries()) {
    const user = await p.user.findUniqueOrThrow({ where: { id } });
    const key = `users/${id}/photo-demo.svg`;
    await s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: avatar(user.name, i), ContentType: 'image/svg+xml' }));
    await p.user.update({ where: { id }, data: { photoKey: key } });
    out.photoKeys.push(key);
  }

  fs.writeFileSync(MANIFEST, JSON.stringify(out, null, 2));
  console.log(`Added Talent Bridge (${DOMAIN}): 1 office, ${TEAMS.length} teams, ${PEOPLE.length} people (org admin ${PEOPLE[0][1]}).`);
  console.log(`Ids saved in ${MANIFEST}`);
  await p.$disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
