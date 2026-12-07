import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { api, createApp, FakeMessages, resetDb } from './helpers';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './world';

/** HR adds employees from a CSV or Excel file: preview (checks every row, saves nothing), then import. */
describe('Employee import (CSV / Excel)', () => {
  let app: INestApplication;
  let messages: FakeMessages;
  let prisma: PrismaService;
  let w: World;
  let d: string; // the company's email domain

  const preview = (file: Buffer, name: string, key = 'hr', as?: string) => api(app).post('/api/v1/admin/employee-import/preview').set(w.as(key, as)).attach('file', file, name);

  beforeAll(async () => {
    ({ app, messages, prisma } = await createApp());
    await resetDb(prisma);
    w = await buildWorld(app, messages, prisma, 'imp');
    d = w.domain;
  });
  afterAll(() => app.close());

  it('reads a CSV with its own header spellings and checks every row', async () => {
    const csv = [
      'Full Name;Email ID;Mobile;Emp ID;Dept;Gender',
      `Asha Rao;asha@${d};98450 12345;E-101;Finance;F`,
      `"Rao, Vikram";VIKRAM@${d};;E-102;finance;Male`,
      `Priya Again;priya@${d};;;;`, // already an employee
      `Outsider;someone@gmail.com;;;;`, // not a company email
      `Asha Copy;asha@${d};;;;`, // twice in the file
      `;nobody@${d};;;;`, // no name
    ].join('\r\n');
    const p = (await preview(Buffer.from(csv), 'staff.csv').expect(200)).body.data;
    expect(p.missingColumns).toEqual([]);
    expect(p.counts).toEqual({ total: 6, new: 2, member: 1, error: 3 });
    expect(p.rows[0]).toMatchObject({ line: 2, status: 'NEW', row: { name: 'Asha Rao', email: `asha@${d}`, phone: '9845012345', employeeId: 'E-101', department: 'Finance', gender: 'FEMALE' } });
    expect(p.rows[1].row).toMatchObject({ name: 'Rao, Vikram', email: `vikram@${d}` });
    expect(p.rows[3].errors.join(' ')).toMatch(/Not a company email/);
    expect(p.rows[4].errors.join(' ')).toMatch(/twice/);
    expect(await prisma.user.count({ where: { email: `asha@${d}` } })).toBe(0); // preview saves nothing
  });

  it('reads an Excel file too, and says which required column is missing', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Staff');
    ws.addRow(['Name', 'Email', 'Department']);
    ws.addRow(['Meera Iyer', { text: `meera@${d}`, hyperlink: `mailto:meera@${d}` }, 'Sales']);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
    const p = (await preview(xlsx, 'staff.xlsx').expect(200)).body.data;
    expect(p.rows[0]).toMatchObject({ status: 'NEW', row: { name: 'Meera Iyer', email: `meera@${d}`, department: 'Sales' } });

    const noEmail = (await preview(Buffer.from('Name,Phone\nRavi,9845000000'), 'x.csv').expect(200)).body.data;
    expect(noEmail.missingColumns).toEqual(['email']);
    await preview(Buffer.from('x'), 'old.xls').expect(400);
  });

  it('imports the good rows: active employees, departments made, welcome emails, logged', async () => {
    const rows = [
      { name: 'Asha Rao', email: `asha@${d}`, phone: '9845012345', employeeId: 'E-101', department: 'Finance', gender: 'FEMALE' },
      { name: 'Vikram Rao', email: `vikram@${d}`, department: 'finance' },
      { name: 'Priya Again', email: `priya@${d}` }, // already an employee: skipped
      { name: 'Outsider', email: 'someone@gmail.com' }, // not a company email: skipped
    ];
    const r = (await api(app).post('/api/v1/admin/employee-import').set(w.as('hr')).send({ rows, sendWelcome: true }).expect(200)).body.data;
    expect(r).toMatchObject({ added: 2, alreadyEmployees: 1, skipped: 1, departmentsCreated: 1 });
    const asha = await prisma.membership.findFirstOrThrow({ where: { organizationId: w.org, user: { email: `asha@${d}` } }, include: { user: true, department: true, roles: true } });
    expect(asha).toMatchObject({ status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', employeeCode: 'E-101', department: { name: 'Finance' }, user: { gender: 'FEMALE', phone: '9845012345' } });
    expect(asha.roles.map((x) => x.role)).toEqual(['RIDER']);
    expect((await prisma.membership.findFirstOrThrow({ where: { organizationId: w.org, user: { email: `vikram@${d}` } } })).departmentId).toBe(asha.departmentId); // same department, any case
    expect(messages.sent.some((m) => m.to === `asha@${d}` && /added you to RYDO/.test(m.subject))).toBe(true);
    expect(await prisma.auditLog.count({ where: { organizationId: w.org, action: 'MEMBER_ADDED' } })).toBe(2);
    // Imported people can sign in with an emailed code straight away.
    await api(app).post('/api/v1/auth/otp/request').send({ email: `asha@${d}` }).expect(200);
    expect(messages.lastCode(`asha@${d}`)).toBeTruthy();
  });

  it('only HR and company admins, only into their own company', async () => {
    await preview(Buffer.from(`Name,Email\nX Y,x@${d}`), 'a.csv', 'kiran').expect(403);
    await preview(Buffer.from(`Name,Email\nX Y,x@${d}`), 'a.csv', 'ops').expect(403);
    const r = (await api(app).post('/api/v1/admin/employee-import').set(w.as('outsider', w.other)).send({ rows: [{ name: 'Sneaky One', email: `sneaky@${d}` }] }).expect(200)).body.data;
    expect(r.added).toBe(0); // not the other company's email domain
    expect(await prisma.user.count({ where: { email: `sneaky@${d}` } })).toBe(0);
  });
});
