/**
 * Deletes exactly the demo rows that add-demo-data.js added (ids from demo-data.json), in one transaction.
 * Employees themselves are never deleted: they only lose the Driver role, profile and car the demo gave them.
 *
 * Run from services/api:   node scripts/demo-reports/remove-demo-data.js
 */
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

const MANIFEST = path.join(__dirname, 'demo-data.json');

async function main() {
  if (!fs.existsSync(MANIFEST)) throw new Error('No demo-data.json: there is no demo data to remove.');
  const d = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const p = new PrismaClient();
  const n = await p.$transaction(async (tx) => {
    // Anything else that may have been attached to the demo rides since (chat, events, stops).
    await tx.message.deleteMany({ where: { rideId: { in: d.rides } } });
    await tx.rideEvent.deleteMany({ where: { rideId: { in: d.rides } } });
    await tx.rideStop.deleteMany({ where: { rideId: { in: d.rides } } });
    const ratings = await tx.rating.deleteMany({ where: { id: { in: d.ratings } } });
    const bookings = await tx.booking.deleteMany({ where: { id: { in: d.bookings } } });
    const requests = await tx.rideRequest.deleteMany({ where: { id: { in: d.rideRequests } } });
    const rides = await tx.ride.deleteMany({ where: { id: { in: d.rides } } });
    const vehicles = await tx.vehicle.deleteMany({ where: { id: { in: d.vehicles } } });
    const profiles = await tx.driverProfile.deleteMany({ where: { id: { in: d.driverProfiles } } });
    const roles = await tx.membershipRole.deleteMany({ where: { membershipId: { in: d.driverRoles }, role: 'DRIVER' } });
    return { ratings: ratings.count, bookings: bookings.count, requests: requests.count, rides: rides.count, vehicles: vehicles.count, profiles: profiles.count, roles: roles.count };
  });
  fs.renameSync(MANIFEST, MANIFEST.replace(/\.json$/, `.removed-${Date.now()}.json`));
  console.log(`Removed from ${d.company}: ${n.rides} rides, ${n.bookings} bookings, ${n.requests} ride requests, ${n.ratings} ratings, ${n.vehicles} cars, ${n.profiles} driver profiles, ${n.roles} Driver roles.`);
  await p.$disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
