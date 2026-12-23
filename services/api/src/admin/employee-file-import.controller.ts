import { Body, Controller, HttpCode, Inject, Logger, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  EMPLOYEE_IMPORT_COLUMNS,
  EMPLOYEE_IMPORT_MAX_BYTES,
  employeeImportRowSchema,
  employeeFileImportSchema,
  parseGender,
  type EmployeeFileImport,
  type EmployeeImportKey,
  type EmployeeImportPreview,
  type EmployeeImportPreviewRow,
  type EmployeeImportRow,
} from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped } from '../tenancy/decorators';
import { MESSAGE_ADAPTER, MessageAdapter } from '../adapters/message.adapter';
import { env } from '../config/env';
import { mapColumns, readSheet } from './employee-import';

/**
 * HR adds employees from a CSV or Excel file. Step 1 (preview): the file is read and every row checked; nothing is saved.
 * Step 2 (import): the rows HR confirms are added as active employees ("Added by an admin"), optionally with a welcome email.
 */
@Controller('admin/employee-import')
@OrgScoped('ORG_ADMIN', 'HR_ADMIN')
export class EmployeeFileImportController {
  private readonly log = new Logger('EmployeeFileImport');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
  ) {}

  @Post('preview')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: EMPLOYEE_IMPORT_MAX_BYTES } }))
  async preview(@Org() org: OrgContext, @UploadedFile() file?: Express.Multer.File): Promise<{ data: EmployeeImportPreview }> {
    if (!file) throw new AppError('VALIDATION_ERROR', 'Choose a .csv or .xlsx file.', 400, { file: 'Required' });
    const sheet = await readSheet(file);
    const cols = mapColumns(sheet.header);
    const columns = (Object.keys(cols) as EmployeeImportKey[]).sort();
    const missingColumns = EMPLOYEE_IMPORT_COLUMNS.filter((c) => c.required && cols[c.key] === undefined).map((c) => c.key);
    if (missingColumns.length) {
      return { data: { rows: [], counts: { total: sheet.rows.length, new: 0, member: 0, error: 0 }, columns, missingColumns } };
    }
    const inputs = sheet.rows.map((r) => Object.fromEntries(Object.entries(cols).map(([k, i]) => [k, (r[i!] ?? '').trim()])) as Partial<Record<EmployeeImportKey, string>>);
    const rows = await this.check(org, inputs);
    return { data: { rows, counts: this.count(rows), columns, missingColumns } };
  }

  @Post()
  @HttpCode(200)
  async import(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(employeeFileImportSchema)) body: EmployeeFileImport) {
    if (org.support) throw new AppError('SUPPORT_READ_ONLY', 'Adding employees is not available in support view.', 403);
    // Check again on the server: the file may have changed since the preview, or the request was made by hand.
    const checked = await this.check(org, body.rows.map((r) => ({ ...r, gender: r.gender ?? '' })));
    const company = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId }, select: { name: true } });
    const departments = new Map((await this.prisma.department.findMany({ where: { organizationId: org.organizationId } })).map((d) => [d.name.toLowerCase(), d.id]));

    const added: string[] = [];
    let departmentsCreated = 0;
    for (const c of checked) {
      if (c.status !== 'NEW' || !c.row) continue;
      const r = c.row;
      let departmentId: string | null = null;
      if (r.department) {
        departmentId = departments.get(r.department.toLowerCase()) ?? null;
        if (!departmentId) {
          const d = await this.prisma.department.create({ data: { organizationId: org.organizationId, name: r.department } });
          departments.set(r.department.toLowerCase(), d.id);
          departmentId = d.id;
          departmentsCreated++;
        }
      }
      const membership = await this.prisma.$transaction(async (tx) => {
        const user =
          (await tx.user.findUnique({ where: { email: r.email } })) ??
          (await tx.user.create({ data: { email: r.email, name: r.name, phone: r.phone ?? null, gender: r.gender ?? 'UNDISCLOSED' } }));
        const m = await tx.membership.create({
          data: { organizationId: org.organizationId, userId: user.id, departmentId, employeeCode: r.employeeId ?? null, status: 'ACTIVE', joinedVia: 'ADDED_BY_ADMIN', decidedById: org.membershipId, decidedAt: new Date(), roles: { create: [{ role: 'RIDER' }] } },
        });
        await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'MEMBER_ADDED', entityType: 'membership', entityId: m.id, after: { name: r.name, email: r.email, employeeId: r.employeeId ?? null, department: r.department ?? null, via: 'IMPORT' } }, tx);
        return m;
      });
      added.push(membership.id);
      if (body.sendWelcome) {
        await this.messages
          .sendEmail({
            to: r.email,
            subject: `${company.name} added you to RYDO`,
            text: `Hi ${r.name.split(' ')[0]},\n\n${company.name} has added you to RYDO, the app for sharing rides to work with colleagues.\n\nOpen RYDO (${env().WEB_ORIGIN}) and sign in with your work email ${r.email}. We will email you a sign-in code; you can set a password afterwards.\n\nSee you on the road,\nRYDO`,
          })
          .catch((e) => this.log.warn(`welcome email to ${r.email}: ${(e as Error).message}`));
      }
    }
    const counts = this.count(checked);
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'EMPLOYEES_IMPORTED', entityType: 'organization', entityId: org.organizationId, after: { added: added.length, alreadyEmployees: counts.member, skippedWithErrors: counts.error, departmentsCreated, welcomeEmails: body.sendWelcome } });
    return { data: { added: added.length, alreadyEmployees: counts.member, skipped: counts.error, departmentsCreated } };
  }

  /** Checks every row: valid details, a company email address, not twice in the file, not already an employee here. */
  private async check(org: OrgContext, inputs: Partial<Record<EmployeeImportKey, string>>[]): Promise<EmployeeImportPreviewRow[]> {
    const company = await this.prisma.organization.findUniqueOrThrow({ where: { id: org.organizationId }, select: { emailDomains: true } });
    const domains = company.emailDomains.map((d) => d.toLowerCase());
    const emails = inputs.map((i) => (i.email ?? '').trim().toLowerCase()).filter(Boolean);
    const members = new Set(
      (await this.prisma.membership.findMany({ where: { organizationId: org.organizationId, user: { email: { in: emails, mode: 'insensitive' } } }, select: { user: { select: { email: true } } } })).map((m) => m.user.email.toLowerCase()),
    );
    const seen = new Set<string>();
    return inputs.map((input, i) => {
      const line = i + 2;
      const parsed = employeeImportRowSchema.safeParse({ ...input, gender: parseGender(input.gender) });
      const errors: string[] = parsed.success ? [] : [...new Set(parsed.error.issues.map((x) => x.message))];
      const row: EmployeeImportRow | undefined = parsed.success ? parsed.data : undefined;
      if (row) {
        const domain = row.email.split('@')[1];
        if (domains.length && !domains.includes(domain)) errors.push(`Not a company email (use ${domains.map((d) => `@${d}`).join(' or ')})`);
        if (seen.has(row.email)) errors.push('This email is in the file twice');
        seen.add(row.email);
      }
      if (errors.length) return { line, input, status: 'ERROR' as const, errors };
      if (members.has(row!.email)) return { line, input, status: 'MEMBER' as const, errors: [], row };
      return { line, input, status: 'NEW' as const, errors: [], row };
    });
  }

  private count(rows: EmployeeImportPreviewRow[]) {
    return { total: rows.length, new: rows.filter((r) => r.status === 'NEW').length, member: rows.filter((r) => r.status === 'MEMBER').length, error: rows.filter((r) => r.status === 'ERROR').length };
  }
}
