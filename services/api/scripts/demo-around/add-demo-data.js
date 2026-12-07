/**
 * Demo data for "rides around your pickup" in Find a ride, in the DEV database.
 * Puts upcoming Thinkvibes cars and bikes on routes that pass Jaipur Junction, for today and the next 6 days:
 * a morning ride to the office (08:00–09:30) and an evening ride home (18:00–19:15) per driver.
 * Some routes pass right by the station, some 1–4 km away, so the 5 km circle shows a spread.
 * The six Reports demo drivers drive the cars; three employees get a bike (driver profile + bike, added here).
 * Every id it adds is written to demo-data.json, so remove-demo-data.js deletes exactly these rows.
 *
 * Run from services/api:   npx dotenv -e .env -- node scripts/demo-around/add-demo-data.js
 * Remove it again:         npx dotenv -e .env -- node scripts/demo-around/remove-demo-data.js
 */
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { PrismaClient } = require('@prisma/client');

const COMPANY = 'Thinkvibes';
const MANIFEST = path.join(__dirname, 'demo-data.json');
const JUNCTION = { lat: 26.9196, lng: 75.7878 }; // Jaipur Junction railway station
const DAYS = 7;

// Who drives, from where, and how far from the station the route passes (north/east offset in metres).
const CARS = [
  { name: 'Rahul Sharma', home: ['Chandpole', 26.9262, 75.8046], via: [80, 120], am: '08:10', pm: '18:05' },
  { name: 'Sneha Kapoor', home: ['Bani Park', 26.9301, 75.7931], via: [-150, 60], am: '08:25', pm: '18:20' },
  { name: 'Tanya Mathur', home: ['Shastri Nagar', 26.9412, 75.7962], via: [300, -250], am: '08:40', pm: '18:35' },
  { name: 'Karan Malhotra', home: ['Vidhyadhar Nagar', 26.9606, 75.7790], via: [1400, 900], am: '08:50', pm: '18:45' },
  { name: 'Manish Yadav', home: ['Johari Bazaar', 26.9221, 75.8267], via: [-2600, 1800], am: '09:05', pm: '19:00' },
  { name: 'Rohan Gupta', home: ['Raja Park', 26.9017, 75.8290], via: [-3500, 2400], am: '09:20', pm: '19:15' },
];
const BIKES = [
  { name: 'Vikram Singh', bike: ['Hero', 'Splendor Plus', 'Black', 'RJ 14 BK 2201'], home: ['Sindhi Camp', 26.9231, 75.7999], via: [40, -60], am: '08:15', pm: '18:10' },
  { name: 'Arjun Nair', bike: ['Honda', 'Activa 6G', 'Grey', 'RJ 14 BK 3310'], home: ['Civil Lines', 26.9065, 75.7800], via: [450, 300], am: '08:35', pm: '18:30' },
  { name: 'Yash Agrawal', bike: ['Bajaj', 'Pulsar 150', 'Blue', 'RJ 14 BK 4475'], home: ['Gopalbari', 26.9135, 75.8010], via: [-900, -1200], am: '08:55', pm: '18:50' },
];

const offset = (p, [north, east]) => ({ lat: p.lat + north / 111_320, lng: p.lng + east / (111_320 * Math.cos((p.lat * Math.PI) / 180)) });
const metres = (a, b) => {
  const R = 6_371_000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
// A route home → (near the station) → office, as a WKT line with a few points per leg.
const line = (pts) => {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 6; k++) out.push({ lat: pts[i].lat + ((pts[i + 1].lat - pts[i].lat) * k) / 6, lng: pts[i].lng + ((pts[i + 1].lng - pts[i].lng) * k) / 6 });
  out.push(pts[pts.length - 1]);
  let m = 0;
  for (let i = 1; i < out.length; i++) m += metres(out[i - 1], out[i]);
  return { wkt: `LINESTRING(${out.map((p) => `${p.lng} ${p.lat}`).join(', ')})`, meters: Math.round(m * 1.2) };
};
// India date (YYYY-MM-DD) i days from today, and an India clock time on it as a Date.
const indiaDay = (i) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + i * 86_400_000));
const at = (day, hhmm) => new Date(`${day}T${hhmm}:00+05:30`);

async function main() {
  if (fs.existsSync(MANIFEST)) throw new Error('Demo data is already there (demo-data.json exists). Remove it first.');
  const p = new PrismaClient();
  const org = await p.organization.findFirstOrThrow({ where: { name: COMPANY } });
  const [office] = await p.$queryRaw`SELECT name, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng FROM offices WHERE organization_id = ${org.id}::uuid ORDER BY is_default DESC LIMIT 1`;
  const people = await p.membership.findMany({ where: { organizationId: org.id, status: 'ACTIVE' }, select: { id: true, user: { select: { name: true } } } });
  const ms = (name) => {
    const m = people.find((x) => x.user.name === name);
    if (!m) throw new Error(`No active ${COMPANY} employee called ${name}`);
    return m.id;
  };
  const out = { company: COMPANY, organizationId: org.id, addedAt: new Date().toISOString(), driverRoles: [], driverProfiles: [], vehicles: [], rides: [] };

  await p.$transaction(async (tx) => {
    const drivers = [];
    for (const c of CARS) {
      const membershipId = ms(c.name);
      const car = await tx.vehicle.findFirst({ where: { organizationId: org.id, type: 'CAR', active: true, driver: { membershipId, status: 'VERIFIED' } }, orderBy: { isDefault: 'desc' } });
      if (!car) throw new Error(`${c.name} has no verified car. Run scripts/demo-reports/add-demo-data.js first.`);
      drivers.push({ ...c, membershipId, vehicle: car });
    }
    for (const b of BIKES) {
      const membershipId = ms(b.name);
      if (await tx.driverProfile.findUnique({ where: { membershipId } })) throw new Error(`${b.name} is already a driver; not touching them.`);
      if (!(await tx.membershipRole.findUnique({ where: { membershipId_role: { membershipId, role: 'DRIVER' } } }))) {
        await tx.membershipRole.create({ data: { membershipId, role: 'DRIVER' } });
        out.driverRoles.push(membershipId);
      }
      const now = new Date();
      const profile = await tx.driverProfile.create({ data: { membershipId, status: 'VERIFIED', verifiedAt: now, applicationStatus: 'WITH_HR', submittedAt: now, licenseClass: 'MCWG', drivingSince: 2018 } });
      out.driverProfiles.push(profile.id);
      const [make, model, color, plate] = b.bike;
      const bike = await tx.vehicle.create({ data: { organizationId: org.id, driverProfileId: profile.id, type: 'BIKE', make, model, color, plateNumber: plate, seatCapacity: 1, hasAc: false, isDefault: true, manufactureYear: 2022, fuelType: 'Petrol', checkStatus: 'VERIFIED', checkedAt: now } });
      out.vehicles.push(bike.id);
      drivers.push({ ...b, membershipId, vehicle: bike });
    }

    for (let i = 0; i < DAYS; i++) {
      const day = indiaDay(i);
      for (const d of drivers) {
        const [homeName, hlat, hlng] = d.home;
        const home = { lat: hlat, lng: hlng };
        const near = offset(JUNCTION, d.via);
        const legs = [
          { direction: 'TO_OFFICE', from: [homeName, home], to: [office.name, office], pts: [home, near, office], departAt: at(day, d.am) },
          { direction: 'TO_HOME', from: [office.name, office], to: [homeName, home], pts: [office, near, home], departAt: at(day, d.pm) },
        ];
        for (const leg of legs) {
          if (leg.departAt.getTime() < Date.now() + 10 * 60_000) continue; // nothing in the past
          const r = line(leg.pts);
          const id = randomUUID();
          await tx.$executeRaw`
            INSERT INTO rides (id, organization_id, driver_membership_id, vehicle_id, direction, origin_label, origin, destination_label, destination,
              route_line, distance_meters, duration_seconds, depart_at, seats_total, seats_booked, women_only, status, updated_at)
            VALUES (${id}::uuid, ${org.id}::uuid, ${d.membershipId}::uuid, ${d.vehicle.id}::uuid, ${leg.direction}::"RideDirection",
              ${leg.from[0]}, ST_SetSRID(ST_MakePoint(${leg.from[1].lng}, ${leg.from[1].lat}), 4326)::geography,
              ${leg.to[0]}, ST_SetSRID(ST_MakePoint(${leg.to[1].lng}, ${leg.to[1].lat}), 4326)::geography,
              ST_GeogFromText(${'SRID=4326;' + r.wkt}), ${r.meters}, ${Math.round(r.meters / (22_000 / 3600))}, ${leg.departAt},
              ${d.vehicle.seatCapacity}, 0, false, 'SCHEDULED', now())`;
          out.rides.push(id);
        }
      }
    }
  }, { timeout: 60_000 });

  fs.writeFileSync(MANIFEST, JSON.stringify(out, null, 2));
  console.log(`Added for ${COMPANY}: ${out.rides.length} upcoming rides near Jaipur Junction (${CARS.length} cars, ${BIKES.length} bikes; ${out.vehicles.length} new bikes).`);
  console.log(`Ids saved in ${MANIFEST}`);
  await p.$disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
