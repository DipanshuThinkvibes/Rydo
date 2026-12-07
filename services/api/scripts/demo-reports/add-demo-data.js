/**
 * Demo data for the Org admin Reports page (Top drivers, Teams by ride rating) in the DEV database.
 * Turns six Thinkvibes employees into verified drivers with a car, and adds completed rides from the
 * last 25 days with riders and the riders' ratings of the driver. Every id it adds is written to
 * demo-data.json, so remove-demo-data.js can delete exactly these rows and nothing else.
 *
 * Run from services/api:   node scripts/demo-reports/add-demo-data.js
 * Remove it again:         node scripts/demo-reports/remove-demo-data.js
 */
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { PrismaClient } = require('@prisma/client');

const COMPANY = 'Thinkvibes';
const MANIFEST = path.join(__dirname, 'demo-data.json');

// Driver, car, and the stars their riders give, in order. Rohan stays under 5 ratings on purpose.
const DRIVERS = [
  { name: 'Rahul Sharma', car: ['SEDAN', 'Honda', 'City', 'White', 'RJ 14 CD 4521'], rides: 7, stars: [5, 5, 4, 5, 5, 5, 4, 5, 5, 5, 4, 5, 5, 5] },
  { name: 'Sneha Kapoor', car: ['HATCHBACK', 'Maruti', 'Swift', 'Red', 'RJ 14 UA 7788'], rides: 6, stars: [5, 4, 5, 4, 5, 5, 4, 5, 4, 5, 5, 4] },
  { name: 'Tanya Mathur', car: ['HATCHBACK', 'Hyundai', 'i20', 'Blue', 'RJ 45 CB 1290'], rides: 5, stars: [5, 5, 5, 5, 4, 5, 5, 5, 5, 5] },
  { name: 'Karan Malhotra', car: ['SUV', 'Mahindra', 'XUV700', 'Black', 'RJ 14 GH 3344'], rides: 6, stars: [4, 5, 4, 4, 5, 4, 3, 5, 4, 5, 4, 4] },
  { name: 'Manish Yadav', car: ['SEDAN', 'Maruti', 'Dzire', 'Silver', 'RJ 20 TA 6612'], rides: 5, stars: [4, 3, 4, 5, 4, 3, 4, 4, 5, 3] },
  { name: 'Rohan Gupta', car: ['HATCHBACK', 'Tata', 'Tiago', 'Grey', 'RJ 14 KM 9087'], rides: 2, stars: [5, 4, 5] },
];
// Riders who ride with each driver, two per ride, taking turns.
const RIDERS = {
  'Rahul Sharma': ['Aarav Mehta', 'Anita Rao', 'Arjun Nair', 'Kunal Bhatia', 'Riya Sethi'],
  'Sneha Kapoor': ['Simran Kaur', 'Vikram Singh', 'Yash Agrawal', 'Ishita Bansal'],
  'Tanya Mathur': ['Aditya Kulkarni', 'Harsh Vardhan', 'Neha Choudhary', 'Varun Chauhan'],
  'Karan Malhotra': ['Ankita Rathi', 'Gaurav Soni', 'Meera Iyer', 'Pooja Agarwal', 'Shruti Goyal'],
  'Manish Yadav': ['Deepak Meena', 'Divya Saxena', 'Nikhil Rathore', 'Pallavi Jain'],
  'Rohan Gupta': ['Kavya Joshi', 'Nidhi Sharma'],
};
const HOMES = [
  ['Malviya Nagar', 26.8549, 75.8243], ['Vaishali Nagar', 26.9115, 75.7426], ['Mansarovar', 26.8505, 75.7628],
  ['Jagatpura', 26.8237, 75.8526], ['C-Scheme', 26.9056, 75.8016], ['Tonk Road', 26.8415, 75.7988],
];
const COMMENTS = ['On time and a smooth drive', 'Friendly and safe', 'Clean car, good music', 'Waited for me at the pickup', null, null];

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
  const out = { company: COMPANY, organizationId: org.id, addedAt: new Date().toISOString(), drivers: [], driverRoles: [], driverProfiles: [], vehicles: [], rides: [], rideRequests: [], bookings: [], ratings: [] };

  // Weekdays in the last 25 days (not today), oldest first.
  const days = [];
  for (let i = 25; i >= 1; i--) {
    const d = new Date(Date.now() - i * 86_400_000);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) days.push(d.toISOString().slice(0, 10));
  }

  await p.$transaction(async (tx) => {
    for (const [di, dr] of DRIVERS.entries()) {
      const driverMs = ms(dr.name);
      if (await tx.driverProfile.findUnique({ where: { membershipId: driverMs } })) throw new Error(`${dr.name} is already a driver; not touching them.`);
      const role = await tx.membershipRole.findUnique({ where: { membershipId_role: { membershipId: driverMs, role: 'DRIVER' } } });
      if (!role) {
        await tx.membershipRole.create({ data: { membershipId: driverMs, role: 'DRIVER' } });
        out.driverRoles.push(driverMs);
      }
      const verifiedAt = new Date(`${days[0]}T05:00:00Z`);
      const profile = await tx.driverProfile.create({ data: { membershipId: driverMs, status: 'VERIFIED', verifiedAt, applicationStatus: 'WITH_HR', submittedAt: verifiedAt, licenseClass: 'LMV', drivingSince: 2016 } });
      out.driverProfiles.push(profile.id);
      const [carType, make, model, color, plate] = dr.car;
      const car = await tx.vehicle.create({ data: { organizationId: org.id, driverProfileId: profile.id, type: 'CAR', carType, make, model, color, plateNumber: plate, seatCapacity: carType === 'SUV' ? 4 : 3, hasAc: true, isDefault: true, manufactureYear: 2021, fuelType: 'Petrol', checkStatus: 'VERIFIED', checkedAt: verifiedAt } });
      out.vehicles.push(car.id);
      out.drivers.push({ name: dr.name, membershipId: driverMs, car: `${make} ${model} (${carType}), ${plate}` });

      const riders = RIDERS[dr.name].map(ms);
      let star = 0;
      for (let r = 0; r < dr.rides; r++) {
        const day = days[(r * 3 + di) % days.length];
        const departAt = new Date(`${day}T03:30:00Z`); // 9:00 India time
        const [homeName, hlat, hlng] = HOMES[(di + r) % HOMES.length];
        const km = 8 + ((di * 7 + r * 3) % 7);
        const onboard = [riders[(2 * r) % riders.length], riders[(2 * r + 1) % riders.length]];
        const rideId = randomUUID();
        await tx.$executeRaw`
          INSERT INTO rides (id, organization_id, driver_membership_id, vehicle_id, direction, origin_label, origin, destination_label, destination,
            distance_meters, duration_seconds, depart_at, seats_total, seats_booked, status, started_at, completed_at, updated_at)
          VALUES (${rideId}::uuid, ${org.id}::uuid, ${driverMs}::uuid, ${car.id}::uuid, 'TO_OFFICE', ${homeName},
            ST_SetSRID(ST_MakePoint(${hlng}, ${hlat}), 4326)::geography, ${office.name}, ST_SetSRID(ST_MakePoint(${office.lng}, ${office.lat}), 4326)::geography,
            ${km * 1000}, ${km * 180}, ${departAt}, ${car.seatCapacity}, ${onboard.length}, 'COMPLETED', ${departAt}, ${new Date(departAt.getTime() + km * 180_000)}, now())`;
        out.rides.push(rideId);
        for (const rider of onboard) {
          const reqId = randomUUID();
          const bookingId = randomUUID();
          await tx.$executeRaw`
            INSERT INTO ride_requests (id, organization_id, ride_id, rider_membership_id, pickup_label, pickup, drop_label, "drop", status, expires_at, decided_at)
            VALUES (${reqId}::uuid, ${org.id}::uuid, ${rideId}::uuid, ${rider}::uuid, ${homeName}, ST_SetSRID(ST_MakePoint(${hlng}, ${hlat}), 4326)::geography,
              ${office.name}, ST_SetSRID(ST_MakePoint(${office.lng}, ${office.lat}), 4326)::geography, 'ACCEPTED', ${departAt}, ${new Date(departAt.getTime() - 3_600_000)})`;
          await tx.$executeRaw`
            INSERT INTO bookings (id, organization_id, ride_id, request_id, rider_membership_id, pickup_label, pickup, drop_label, "drop", pin, status, boarded_at, updated_at)
            VALUES (${bookingId}::uuid, ${org.id}::uuid, ${rideId}::uuid, ${reqId}::uuid, ${rider}::uuid, ${homeName}, ST_SetSRID(ST_MakePoint(${hlng}, ${hlat}), 4326)::geography,
              ${office.name}, ST_SetSRID(ST_MakePoint(${office.lng}, ${office.lat}), 4326)::geography, ${String(1000 + ((r * 37 + di * 11) % 9000))}, 'COMPLETED', ${departAt}, now())`;
          out.rideRequests.push(reqId);
          out.bookings.push(bookingId);
          if (star < dr.stars.length) {
            const rating = await tx.rating.create({ data: { organizationId: org.id, rideId, raterMembershipId: rider, rateeMembershipId: driverMs, stars: dr.stars[star], tags: [], comment: COMMENTS[star % COMMENTS.length], createdAt: new Date(departAt.getTime() + 3_600_000) } });
            out.ratings.push(rating.id);
            star++;
          }
        }
      }
    }
  }, { timeout: 60_000 });

  fs.writeFileSync(MANIFEST, JSON.stringify(out, null, 2));
  console.log(`Added for ${COMPANY}: ${out.drivers.length} drivers, ${out.vehicles.length} cars, ${out.rides.length} rides, ${out.bookings.length} bookings, ${out.ratings.length} ratings.`);
  console.log(`Ids saved in ${MANIFEST}`);
  await p.$disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
