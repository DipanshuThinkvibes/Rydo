/**
 * Deletes the demo company Talent Bridge that add-demo-data.js added (ids from demo-data.json): every row of that
 * company, every row tied to its people (seat requests and bookings on other companies' rides, chat, ratings,
 * notifications), and the user accounts the demo created. Other companies' rows are not touched.
 * Rows are deleted table by table, repeating until foreign keys allow everything to go.
 *
 * Run from services/api:   npx dotenv -e .env -- node scripts/demo-talentbridge/remove-demo-data.js
 */
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { S3Client, DeleteObjectCommand } = require('@aws-sdk/client-s3');

const MANIFEST = path.join(__dirname, 'demo-data.json');
// Columns that hold a membership id (not all end in membership_id).
const MEMBERSHIP_COLS = new Set(['assigned_to_id', 'reviewed_by_id', 'acknowledged_by_id', 'resolved_by_id', 'decided_by_id', 'blocker_id', 'blocked_id']);

async function main() {
  if (!fs.existsSync(MANIFEST)) throw new Error('No demo-data.json: there is no Talent Bridge demo to remove.');
  const d = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const p = new PrismaClient();
  const org = d.organizationId;
  const ms = (await p.membership.findMany({ where: { organizationId: org }, select: { id: true } })).map((m) => m.id);
  const users = d.createdUserIds;
  const cols = await p.$queryRaw`SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND data_type = 'uuid'`;
  const targets = [];
  for (const { t, c } of cols) {
    if (t === 'organizations' || t === 'users' || t === 'memberships') continue;
    if (c === 'organization_id') targets.push([t, c, [org]]);
    else if ((c.endsWith('membership_id') || MEMBERSHIP_COLS.has(c)) && ms.length) targets.push([t, c, ms]);
    else if (c === 'user_id' && users.length) targets.push([t, c, users]);
  }
  targets.push(['memberships', 'organization_id', [org]], ['organizations', 'id', [org]]);
  if (users.length) targets.push(['users', 'id', users]);

  let left = targets;
  for (let pass = 0; pass < 8 && left.length; pass++) {
    const failed = [];
    for (const [t, c, ids] of left) {
      try {
        await p.$executeRawUnsafe(`DELETE FROM "${t}" WHERE "${c}" = ANY($1::uuid[])`, ids);
      } catch {
        failed.push([t, c, ids]);
      }
    }
    left = failed;
  }
  if (left.length) throw new Error(`Could not delete from: ${left.map(([t, c]) => `${t}.${c}`).join(', ')}`);
  if (d.photoKeys?.length) {
    const s3 = new S3Client({ endpoint: process.env.S3_ENDPOINT, region: process.env.S3_REGION ?? 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: process.env.S3_ACCESS_KEY, secretAccessKey: process.env.S3_SECRET_KEY } });
    for (const Key of d.photoKeys) await s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key })).catch(() => undefined);
  }
  fs.renameSync(MANIFEST, MANIFEST.replace(/\.json$/, `.removed-${Date.now()}.json`));
  console.log(`Removed ${d.company} with its ${ms.length} people and ${users.length} demo accounts.`);
  await p.$disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
