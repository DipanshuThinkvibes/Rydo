/**
 * Demo data for Find a ride in the DEV database: Thinkvibes rides between real Jaipur places, not to or from the office.
 * Each driver drives one route in the morning and the same route back in the evening, today and the next 6 days.
 * Routes pass metro stations, markets and circles, so a search like "Malviya Nagar → New Atish Market Metro Station"
 * finds a ride. A ride matches when its route passes within 5 km of the pickup and it ends within 1 km of the drop.
 * Uses the drivers and vehicles that are already there (run scripts/demo-around first, it adds the bikes).
 * Every ride id it adds is written to demo-data.json, so remove-demo-data.js deletes exactly these rows.
 *
 * Run from services/api:   npx dotenv -e .env -- node scripts/demo-routes/add-demo-data.js
 * Remove it again:         npx dotenv -e .env -- node scripts/demo-routes/remove-demo-data.js
 */
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { PrismaClient } = require('@prisma/client');

const COMPANY = 'Thinkvibes';
const MANIFEST = path.join(__dirname, 'demo-data.json');
const DAYS = 7;

// Places in Jaipur (approximate).
const P = {
  wtp: ['Malviya Nagar (World Trade Park)', 26.8535, 75.805],
  gaurav: ['Gaurav Tower, Malviya Nagar', 26.8556, 75.8094],
  jlnMarg: ['JLN Marg', 26.8665, 75.8075],
  tonkPhatak: ['Tonk Phatak', 26.8835, 75.802],
  gopalpura: ['Gopalpura Bypass', 26.8652, 75.778],
  durgapura: ['Durgapura', 26.8505, 75.79],
  jawahar: ['Jawahar Circle', 26.8414, 75.8008],
  airport: ['Jaipur Airport', 26.8242, 75.8122],
  pratap: ['Pratap Nagar', 26.8, 75.82],
  sitapura: ['Sitapura Industrial Area', 26.784, 75.844],
  jagatpura: ['Jagatpura (Akshaya Patra)', 26.825, 75.859],
  atish: ['New Atish Market Metro Station', 26.8834, 75.7607],
  mansarovar: ['Mansarovar Metro Station', 26.88, 75.7497],
  vivekVihar: ['Vivek Vihar Metro Station', 26.8885, 75.7728],
  shyamNagar: ['Shyam Nagar Metro Station', 26.8952, 75.78],
  civilLines: ['Civil Lines Metro Station', 26.906, 75.787],
  sindhiCamp: ['Sindhi Camp Bus Stand', 26.9235, 75.8],
  junction: ['Jaipur Junction', 26.9196, 75.7878],
  ajmeriGate: ['Ajmeri Gate', 26.916, 75.816],
  sms: ['SMS Hospital', 26.9045, 75.815],
  rajaPark: ['Raja Park', 26.9017, 75.829],
  amrapali: ['Vaishali Nagar (Amrapali Circle)', 26.9115, 75.743],
  chitrakoot: ['Chitrakoot', 26.899, 75.742],
};

// Who drives which route (start, places on the way, end) and when. Times avoid the drivers' other demo rides.
const ROUTES = [
  { name: 'Rahul Sharma', stops: ['wtp', 'jlnMarg', 'gopalpura', 'atish'], am: '07:30', pm: '19:40' },
  { name: 'Sneha Kapoor', stops: ['jagatpura', 'wtp', 'tonkPhatak', 'civilLines'], am: '07:20', pm: '19:45' },
  { name: 'Tanya Mathur', stops: ['amrapali', 'chitrakoot', 'mansarovar', 'durgapura', 'jawahar'], am: '07:35', pm: '19:50' },
  { name: 'Karan Malhotra', stops: ['pratap', 'airport', 'durgapura', 'gopalpura', 'atish'], am: '07:15', pm: '19:55' },
  { name: 'Manish Yadav', stops: ['rajaPark', 'ajmeriGate', 'sindhiCamp', 'junction'], am: '07:45', pm: '20:00' },
  { name: 'Rohan Gupta', stops: ['sitapura', 'pratap', 'tonkPhatak', 'sms'], am: '07:25', pm: '20:05' },
  { name: 'Vikram Singh', stops: ['sindhiCamp', 'civilLines', 'shyamNagar', 'vivekVihar', 'atish', 'mansarovar'], am: '07:40', pm: '19:35' },
  { name: 'Arjun Nair', stops: ['wtp', 'gaurav', 'jawahar', 'airport'], am: '07:50', pm: '20:10' },
  { name: 'Yash Agrawal', stops: ['mansarovar', 'gopalpura', 'tonkPhatak', 'rajaPark'], am: '07:55', pm: '20:15' },
];

const pt = (k) => ({ label: P[k][0], lat: P[k][1], lng: P[k][2] });
const metres = (a, b) => {
  const R = 6_371_000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
// The route through the places as a WKT line, a few points per leg; road distance is about 1.25 × straight distance.
const line = (pts) => {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 6; k++) out.push({ lat: pts[i].lat + ((pts[i + 1].lat - pts[i].lat) * k) / 6, lng: pts[i].lng + ((pts[i + 1].lng - pts[i].lng) * k) / 6 });
  out.push(pts[pts.length - 1]);
  let m = 0;
  for (let i = 1; i < out.length; i++) m += metres(out[i - 1], out[i]);
  return { wkt: `LINESTRING(${out.map((p) => `${p.lng} ${p.lat}`).join(', ')})`, meters: Math.round(m * 1.25) };
};
const indiaDay = (i) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + i * 86_400_000));
const at = (day, hhmm) => new Date(`${day}T${hhmm}:00+05:30`);

async function main() {
  if (fs.existsSync(MANIFEST)) throw new Error('Demo routes are already there (demo-data.json exists). Remove them first.');
  const p = new PrismaClient();
  const org = await p.organization.findFirstOrThrow({ where: { name: COMPANY } });
  const people = await p.membership.findMany({ where: { organizationId: org.id, status: 'ACTIVE' }, select: { id: true, user: { select: { name: true } } } });
  const out = { company: COMPANY, organizationId: org.id, addedAt: new Date().toISOString(), rides: [] };

  await p.$transaction(async (tx) => {
    for (const r of ROUTES) {
      const m = people.find((x) => x.user.name === r.name);
      if (!m) throw new Error(`No active ${COMPANY} employee called ${r.name}`);
      const vehicle = await tx.vehicle.findFirst({ where: { organizationId: org.id, active: true, checkStatus: 'VERIFIED', driver: { membershipId: m.id, status: 'VERIFIED' } }, orderBy: { isDefault: 'desc' } });
      if (!vehicle) throw new Error(`${r.name} has no verified vehicle. Run scripts/demo-around/add-demo-data.js first.`);
      const there = r.stops.map(pt);
      const back = [...there].reverse();
      for (let i = 0; i < DAYS; i++) {
        const day = indiaDay(i);
        for (const [pts, hhmm] of [[there, r.am], [back, r.pm]]) {
          const departAt = at(day, hhmm);
          if (departAt.getTime() < Date.now() + 10 * 60_000) continue; // nothing in the past
          const from = pts[0], to = pts[pts.length - 1];
          const route = line(pts);
          const id = randomUUID();
          await tx.$executeRaw`
            INSERT INTO rides (id, organization_id, driver_membership_id, vehicle_id, direction, origin_label, origin, destination_label, destination,
              route_line, distance_meters, duration_seconds, depart_at, seats_total, seats_booked, women_only, status, updated_at)
            VALUES (${id}::uuid, ${org.id}::uuid, ${m.id}::uuid, ${vehicle.id}::uuid, 'OTHER'::"RideDirection",
              ${from.label}, ST_SetSRID(ST_MakePoint(${from.lng}, ${from.lat}), 4326)::geography,
              ${to.label}, ST_SetSRID(ST_MakePoint(${to.lng}, ${to.lat}), 4326)::geography,
              ST_GeogFromText(${'SRID=4326;' + route.wkt}), ${route.meters}, ${Math.round(route.meters / (22_000 / 3600))}, ${departAt},
              ${vehicle.seatCapacity}, 0, false, 'SCHEDULED', now())`;
          out.rides.push(id);
        }
      }
    }
  }, { timeout: 60_000 });

  fs.writeFileSync(MANIFEST, JSON.stringify(out, null, 2));
  console.log(`Added for ${COMPANY}: ${out.rides.length} upcoming rides on ${ROUTES.length} routes between Jaipur places.`);
  console.log(`Ids saved in ${MANIFEST}`);
  await p.$disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
