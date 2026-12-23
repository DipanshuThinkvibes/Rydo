const fs = require('fs');
const path = require('path');

const outDir = path.resolve(__dirname, '..', 'output', 'pdf');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'rydo-enterprise-feature-use-cases.pdf');

const pages = [
  {
    title: 'RYDO Enterprise',
    subtitle: 'Feature use cases and demo guide',
    lines: [
      'A focused transport-control workspace for companies running employee shuttles.',
      '',
      'This guide explains what each Enterprise feature is for, who uses it, and the',
      'smallest practical workflow to get value from it.',
      '',
      'Included in this release:',
      '- Fleet readiness and vehicle accountability',
      '- Fixed routes, shifts, and pickup stops',
      '- Employee seat bookings with capacity visibility',
      '- Operations overview with Enterprise licence gating',
      '',
      'Demo company: Northstar Services',
      'Demo admin: enterprise@northstar.test',
      'Password: Rydo@2026',
    ],
  },
  {
    title: 'How Enterprise is organised',
    lines: [
      'Role model',
      'ORG_ADMIN: owns the company transport setup and access.',
      'OPS_ADMIN: manages daily routes, vehicles, and seat allocations.',
      'HR_ADMIN: can support employee access and operational coordination.',
      'Employee: is represented in the booking workflow as a traveller.',
      '',
      'Operating principle',
      'Enterprise keeps the daily workflow narrow: know which vehicles are ready,',
      'know where each shuttle stops, and know who has a seat today.',
      '',
      'Licence behaviour',
      'The Enterprise screen appears only for a company with an active Enterprise',
      'licence and an allowed admin role. The API enforces the same rule, so a user',
      'cannot bypass the UI by calling the endpoints directly.',
    ],
  },
  {
    title: 'Feature 1 - Fleet readiness',
    lines: [
      'Purpose',
      'Give an operations lead one reliable list of vehicles that can run today.',
      '',
      'Actors',
      'Operations admin, organisation admin, fleet vendor or driver coordinator.',
      '',
      'Use case',
      '1. Open Enterprise transport control and choose Fleet.',
      '2. Review each vehicle name, plate, type, seat capacity, vendor, and driver.',
      '3. Mark a vehicle READY, MAINTENANCE, or INACTIVE through the API workflow.',
      '4. Assign a ready vehicle to a route when the service is planned.',
      '',
      'Success criteria',
      'The dashboard shows the ready count, highlights maintenance vehicles, and',
      'prevents an operations lead from treating an unavailable vehicle as active.',
    ],
  },
  {
    title: 'Feature 2 - Routes and stops',
    lines: [
      'Purpose',
      'Turn a commuting plan into a route employees and operators can recognise.',
      '',
      'Use case',
      '1. Create a named route such as Noida Sector 62 to HQ.',
      '2. Choose the shift: morning, evening, or flexible.',
      '3. Set origin, destination, operating times, and seat capacity.',
      '4. Assign a ready vehicle when one is available.',
      '5. Add stops in sequence with pickup times.',
      '',
      'Why it is useful',
      'The sequence gives the driver and employees a shared source of truth. The',
      'capacity on the route also becomes the limit used by the booking workflow.',
      '',
      'Success criteria',
      'An operator can answer: which shuttle, which stops, what time, and how many',
      'seats remain, without maintaining a separate spreadsheet.',
    ],
  },
  {
    title: 'Feature 3 - Employee seat bookings',
    lines: [
      'Purpose',
      'Reserve and confirm employee seats while keeping route capacity visible.',
      '',
      'Use case',
      '1. Open Bookings and choose the travel date.',
      '2. Select the employee membership and route.',
      '3. Confirm the seat allocation.',
      '4. Review the booking status and route capacity from the same screen.',
      '5. Cancel a booking when the employee no longer needs the seat.',
      '',
      'Useful boundary',
      'This is for managed employee transport allocations. It avoids adding unrelated',
      'features such as payroll, expense claims, or a general CRM to the transport',
      'control surface.',
      '',
      'Success criteria',
      'The operations team knows who is travelling, on which route, and whether the',
      'shuttle is approaching capacity for the service date.',
    ],
  },
  {
    title: 'Feature 4 - Operations overview',
    lines: [
      'Purpose',
      'Show the few numbers that matter before the day starts.',
      '',
      'The overview includes',
      '- Active routes',
      '- Seats booked today',
      '- Daily seat capacity',
      '- Active employees',
      '- Vehicles ready versus total',
      '- Maintenance items needing attention',
      '',
      'Daily use case',
      'An operations lead signs in, checks the ready ratio, reviews maintenance',
      'warnings, then scans route utilisation. If capacity is tight, they can move',
      'the decision to Routes or Bookings without leaving the workspace.',
      '',
      'Success criteria',
      'The first screen supports a decision in under a minute and does not bury it',
      'under charts or low-value configuration options.',
    ],
  },
  {
    title: 'Demo access and first walkthrough',
    lines: [
      '1. Start the RYDO web app and open the sign-in page.',
      '2. Use email: enterprise@northstar.test',
      '3. Use password: Rydo@2026',
      '4. Choose Northstar Services if the company selector appears.',
      '5. Open Transport control from the Enterprise navigation group.',
      '6. Review Overview, then open Routes & stops, Fleet, and Bookings.',
      '',
      'Seeded demo data',
      'Northstar Services has two vehicles, one ready route with three stops, and',
      'two confirmed bookings for the current service date.',
      '',
      'Important',
      'Change the demo password before using this account outside a local demo or',
      'test environment.',
    ],
  },
  {
    title: 'API quick reference',
    lines: [
      'All endpoints require an authenticated session, an X-Org-Id company header,',
      'an allowed admin role, and an active Enterprise licence.',
      '',
      'GET  /api/v1/admin/enterprise/overview',
      'GET  /api/v1/admin/enterprise/routes',
      'POST /api/v1/admin/enterprise/routes',
      'POST /api/v1/admin/enterprise/routes/:id/stops',
      'GET  /api/v1/admin/enterprise/fleet',
      'POST /api/v1/admin/enterprise/fleet',
      'PATCH /api/v1/admin/enterprise/fleet/:id',
      'GET  /api/v1/admin/enterprise/bookings',
      'POST /api/v1/admin/enterprise/bookings',
      'PATCH /api/v1/admin/enterprise/bookings/:id/cancel',
      '',
      'Data is scoped to the selected company. The backend filters every query by',
      'organisation, role, and licence before returning or changing data.',
    ],
  },
];

function esc(value) {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function content(page) {
  const rows = [];
  rows.push('BT');
  rows.push('/F1 25 Tf');
  rows.push('50 730 Td');
  rows.push(`(${esc(page.title)}) Tj`);
  rows.push('/F1 11 Tf');
  rows.push('0 -25 Td');
  if (page.subtitle) { rows.push(`(${esc(page.subtitle)}) Tj`); rows.push('0 -30 Td'); }
  else rows.push('0 -10 Td');
  for (const line of page.lines) {
    rows.push(`(${esc(line)}) Tj`);
    rows.push('0 -19 Td');
  }
  rows.push('ET');
  return rows.join('\n');
}

const objects = [];
const add = (value) => { objects.push(value); return objects.length; };
const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
const pageIds = [];
const contentIds = [];
for (const page of pages) {
  contentIds.push(add(null));
  pageIds.push(add(null));
}
const pagesId = add(null);
const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
for (let i = 0; i < pages.length; i++) {
  const stream = content(pages[i]);
  objects[contentIds[i] - 1] = `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`;
  objects[pageIds[i] - 1] = `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${contentIds[i]} 0 R >>`;
}
objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

let pdf = '%PDF-1.4\n%RYDO Enterprise\n';
const offsets = [0];
for (let i = 0; i < objects.length; i++) {
  offsets.push(Buffer.byteLength(pdf, 'ascii'));
  pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
}
const xref = Buffer.byteLength(pdf, 'ascii');
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (let i = 1; i < offsets.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
fs.writeFileSync(out, pdf, 'ascii');
console.log(out);
