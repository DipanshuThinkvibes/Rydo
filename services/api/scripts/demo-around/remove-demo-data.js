/**
 * Deletes exactly the demo rows that add-demo-data.js added (ids from demo-data.json), in one transaction,
 * plus anything people attached to those demo rides while trying them (seat requests, bookings, chat, ratings).
 * Employees themselves are never deleted: the bike riders only lose the Driver role, profile and bike the demo gave them.
 *
 * Run from services/api:   npx dotenv -e .env -- node scripts/demo-around/remove-demo-data.js
 */
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

const MANIFEST = path.join(__dirname, 'demo-data.json');

async function main() {
  if (!fs.existsSync(MANIFEST)) throw new Error('No demo-data.json: there is no demo data to remove.');
  const d = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const p = new PrismaClient();
  const where = { rideId: { in: d.rides } };
  const n = await p.$transaction(async (tx) => {
    for (const m of ['message', 'rideEvent', 'rideStop', 'rating', 'tripShare', 'sosEvent', 'issueReport', 'calendarEntry', 'vehicleLocation']) await tx[m].deleteMany({ where });
    const bookings = await tx.booking.deleteMany({ where });
    const requests = await tx.rideRequest.deleteMany({ where });
    const rides = await tx.ride.deleteMany({ where: { id: { in: d.rides } } });
    const vehicles = await tx.vehicle.deleteMany({ where: { id: { in: d.vehicles } } });
    const profiles = await tx.driverProfile.deleteMany({ where: { id: { in: d.driverProfiles } } });
    const roles = await tx.membershipRole.deleteMany({ where: { membershipId: { in: d.driverRoles }, role: 'DRIVER' } });
    return { bookings: bookings.count, requests: requests.count, rides: rides.count, vehicles: vehicles.count, profiles: profiles.count, roles: roles.count };
  }, { timeout: 60_000 });
  fs.renameSync(MANIFEST, MANIFEST.replace(/\.json$/, `.removed-${Date.now()}.json`));
  console.log(`Removed from ${d.company}: ${n.rides} demo rides, ${n.bookings} bookings, ${n.requests} seat requests, ${n.vehicles} bikes, ${n.profiles} driver profiles, ${n.roles} Driver roles.`);
  await p.$disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
