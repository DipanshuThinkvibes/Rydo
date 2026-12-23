import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  applyPolicySchema,
  BILLING_CYCLE_INFO,
  broadcastSchema,
  DEFAULT_ORG_SETTINGS,
  deleteClientSchema,
  invoiceCreateSchema,
  invoiceOverdue,
  invoiceUpdateSchema,
  planSchema,
  POLICY_TEMPLATES,
  reportMonthSchema,
  type Broadcast,
  type InvoiceCreate,
  type OrgSettings,
  type Plan,
  type ReportMonth,
} from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, type AuthContext } from '../common/request-context';
import { PlatformAdmin } from '../tenancy/decorators';
import { MESSAGE_ADAPTER, type MessageAdapter } from '../adapters/message.adapter';
import { ClientCareService } from './client-care.service';

const invoiceQuery = z.object({
  status: z.enum(['SENT', 'PAID', 'CANCELLED', 'OVERDUE']).optional(),
  orgId: z.string().uuid().optional(),
});
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const atDay = (s: string) => new Date(`${s}T00:00:00Z`);

type InvoiceRow = { id: string; organizationId: string; number: string; periodStart: Date; periodEnd: Date; seats: number; seatPrice: number; amount: number; dueAt: Date; status: string; paidAt: Date | null; notes: string | null; createdAt: Date };
const shapeInvoice = (i: InvoiceRow) => ({
  id: i.id,
  number: i.number,
  periodStart: ymd(i.periodStart),
  periodEnd: ymd(i.periodEnd),
  seats: i.seats,
  seatPrice: i.seatPrice,
  amount: i.amount,
  dueOn: ymd(i.dueAt),
  status: i.status,
  overdue: invoiceOverdue(i),
  paidAt: i.paidAt,
  notes: i.notes,
  createdAt: i.createdAt,
});

/** RYDO owner console: plans and bills, ride policy templates, monthly report, messages to org admins, export and delete. */
@Controller('admin/platform')
@PlatformAdmin()
export class PlatformCareController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly care: ClientCareService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
  ) {}

  private async org(id: string) {
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org) throw new AppError('NOT_FOUND', 'Company not found.', 404);
    return org;
  }

  // ── Plan and billing ──

  @Patch('organizations/:id/plan')
  async setPlan(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(planSchema)) b: Plan) {
    const before = await this.org(id);
    const org = await this.prisma.organization.update({ where: { id }, data: b });
    await this.audit.log({
      organizationId: id,
      actorUserId: auth.userId,
      action: 'PLAN_CHANGED',
      entityType: 'organization',
      entityId: id,
      before: { planName: before.planName, seatPrice: before.seatPrice, billingCycle: before.billingCycle },
      after: b,
    });
    return { data: { name: org.planName, seatPrice: org.seatPrice, billingCycle: org.billingCycle } };
  }

  /** Bills across every client, with what is still owed and what is late. */
  @Get('invoices')
  async invoices(@Query(new ZodPipe(invoiceQuery)) q: z.infer<typeof invoiceQuery>) {
    const now = new Date();
    const today = atDay(ymd(now));
    const status: Prisma.InvoiceWhereInput =
      q.status === 'OVERDUE' ? { status: 'SENT', dueAt: { lt: today } } : q.status ? { status: q.status } : {};
    const [rows, owed, late] = await Promise.all([
      this.prisma.invoice.findMany({ where: { ...status, ...(q.orgId ? { organizationId: q.orgId } : {}) }, include: { organization: { select: { id: true, name: true } } }, orderBy: [{ dueAt: 'desc' }, { createdAt: 'desc' }], take: 300 }),
      this.prisma.invoice.aggregate({ where: { status: 'SENT' }, _sum: { amount: true }, _count: true }),
      this.prisma.invoice.aggregate({ where: { status: 'SENT', dueAt: { lt: today } }, _sum: { amount: true }, _count: true }),
    ]);
    return {
      data: rows.map((r) => ({ ...shapeInvoice(r), organization: r.organization })),
      meta: { owed: owed._sum.amount ?? 0, owedCount: owed._count, overdue: late._sum.amount ?? 0, overdueCount: late._count },
    };
  }

  @Get('organizations/:id/invoices')
  async orgInvoices(@Param('id', ParseUUIDPipe) id: string) {
    await this.org(id);
    const [rows, seats] = await Promise.all([this.prisma.invoice.findMany({ where: { organizationId: id }, orderBy: { createdAt: 'desc' }, take: 50 }), this.seats(id)]);
    return { data: rows.map(shapeInvoice), meta: { seatsNow: seats } };
  }

  /** A new bill: seats (default: employees on RYDO today) × seat price × months in the billing cycle. Emailed to the org admins. */
  @Post('organizations/:id/invoices')
  async createInvoice(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(invoiceCreateSchema)) b: InvoiceCreate) {
    const org = await this.org(id);
    if (org.seatPrice === null || !org.planName) throw new AppError('CONFLICT', 'Set a plan and seat price for this client first.', 409);
    const seats = b.seats ?? (await this.seats(id));
    if (seats < 1) throw new AppError('VALIDATION_ERROR', 'This client has no employees on RYDO yet. Enter the seats to bill.', 400, { seats: 'Enter the seats' });
    const months = BILLING_CYCLE_INFO[org.billingCycle].months;
    const year = b.periodStart.slice(0, 4);
    const count = await this.prisma.invoice.count({ where: { number: { startsWith: `RYDO-${year}-` } } });
    const row = await this.prisma.invoice.create({
      data: {
        organizationId: id,
        number: `RYDO-${year}-${String(count + 1).padStart(4, '0')}`,
        periodStart: atDay(b.periodStart),
        periodEnd: atDay(b.periodEnd),
        dueAt: atDay(b.dueOn),
        seats,
        seatPrice: org.seatPrice,
        amount: seats * org.seatPrice * months,
        notes: b.notes || null,
        createdById: auth.userId,
      },
    });
    let sentTo = 0;
    if (b.send) {
      const to = new Map<string, string | null>((await this.care.admins(id)).map((a) => [a.email, a.name]));
      if (org.contactEmail && !to.has(org.contactEmail)) to.set(org.contactEmail, org.contactName);
      for (const [email, name] of to) {
        await this.messages
          .sendEmail({
            to: email,
            subject: `RYDO bill ${row.number} for ${org.name}: ${rupees(row.amount)}`,
            text: [
              `Hi ${name ?? 'there'},`,
              '',
              `Here is the RYDO bill for ${org.name}.`,
              '',
              `Bill number: ${row.number}`,
              `Plan: ${org.planName} (${BILLING_CYCLE_INFO[org.billingCycle].label.toLowerCase()})`,
              `Period: ${b.periodStart} to ${b.periodEnd}`,
              `Seats: ${seats} × ${rupees(org.seatPrice)} a month × ${months} month${months === 1 ? '' : 's'}`,
              `Amount: ${rupees(row.amount)}`,
              `Please pay by: ${b.dueOn}`,
              ...(row.notes ? ['', row.notes] : []),
              '',
              '— Team RYDO',
            ].join('\n'),
          })
          .then(() => sentTo++)
          .catch(() => undefined);
      }
    }
    await this.audit.log({ organizationId: id, actorUserId: auth.userId, action: 'INVOICE_SENT', entityType: 'invoice', entityId: row.id, after: { number: row.number, amount: row.amount, seats, dueOn: b.dueOn, to: sentTo } });
    return { data: { ...shapeInvoice(row), sentTo } };
  }

  /** Mark a bill paid, or cancel it. A paid or cancelled bill stays as it is. */
  @Patch('invoices/:invoiceId')
  async updateInvoice(@Auth() auth: AuthContext, @Param('invoiceId', ParseUUIDPipe) invoiceId: string, @Body(new ZodPipe(invoiceUpdateSchema)) b: z.infer<typeof invoiceUpdateSchema>) {
    const before = await this.prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!before) throw new AppError('NOT_FOUND', 'Bill not found.', 404);
    if (before.status !== 'SENT') throw new AppError('CONFLICT', `This bill is already ${before.status === 'PAID' ? 'paid' : 'cancelled'}.`, 409);
    const row = await this.prisma.invoice.update({ where: { id: invoiceId }, data: { status: b.status, paidAt: b.status === 'PAID' ? new Date() : null } });
    await this.audit.log({
      organizationId: row.organizationId,
      actorUserId: auth.userId,
      action: b.status === 'PAID' ? 'INVOICE_PAID' : 'INVOICE_CANCELLED',
      entityType: 'invoice',
      entityId: row.id,
      before: { status: before.status },
      after: { number: row.number, status: row.status, amount: row.amount },
    });
    return { data: shapeInvoice(row) };
  }

  // ── Ride policy templates ──

  @Post('organizations/:id/policy')
  @HttpCode(200)
  async applyPolicy(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(applyPolicySchema)) b: z.infer<typeof applyPolicySchema>) {
    const org = await this.org(id);
    const current = { ...DEFAULT_ORG_SETTINGS, ...(org.settings as Partial<OrgSettings>) };
    const t = POLICY_TEMPLATES[b.template];
    const settings = { ...current, ...t.settings };
    await this.prisma.organization.update({ where: { id }, data: { settings: settings as Prisma.InputJsonValue } });
    const keys = Object.keys(t.settings) as (keyof OrgSettings)[];
    await this.audit.log({
      organizationId: id,
      actorUserId: auth.userId,
      action: 'POLICY_TEMPLATE_APPLIED',
      entityType: 'organization',
      entityId: id,
      before: Object.fromEntries(keys.map((k) => [k, current[k]])),
      after: { template: t.label, ...t.settings },
    });
    return { data: { template: b.template, settings } };
  }

  // ── Monthly report ──

  /** The month asked for (default: last month). This month is allowed (numbers so far); a future month is not. */
  private monthStart(month?: string) {
    const now = new Date();
    if (!month) return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const start = new Date(`${month}-01T00:00:00Z`);
    if (start > new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))) throw new AppError('VALIDATION_ERROR', 'That month has not started yet.', 400, { month: 'Pick this month or an earlier one' });
    return start;
  }

  /** One month's numbers for one client (default: last month), and when the report was last emailed. */
  @Get('organizations/:id/report')
  async report(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(reportMonthSchema)) q: ReportMonth) {
    await this.org(id);
    const start = this.monthStart(q.month);
    const [r, last] = await Promise.all([
      this.care.report(id, start),
      this.prisma.auditLog.findFirst({ where: { organizationId: id, action: 'MONTHLY_REPORT_SENT' }, orderBy: { id: 'desc' }, select: { createdAt: true } }),
    ]);
    return { data: { ...r, lastSentAt: last?.createdAt ?? null } };
  }

  /** The same month's numbers as a CSV file to download (opens in Excel). */
  @Get('organizations/:id/report.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async reportCsv(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(reportMonthSchema)) q: ReportMonth, @Res({ passthrough: true }) res: Response) {
    const org = await this.org(id);
    const r = await this.care.report(id, this.monthStart(q.month));
    const label = new Date(`${r.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    // A title block, then one section per topic with a blank line between, so it reads well in Excel.
    const rows: (string | number)[][] = [
      ['RYDO monthly report'],
      ['Company', org.name],
      ['Month', label],
      ['Made on', new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: org.timezone })],
      [],
      ['PEOPLE', 'Number'],
      ['Employees on RYDO (today)', r.employees],
      ['Joined this month', r.joined],
      ['Verified drivers (today)', r.drivers],
      [],
      ['RIDES', 'Number'],
      ['Rides offered', r.ridesOffered],
      ['Rides completed', r.ridesCompleted],
      ['Seats booked', r.seatsBooked],
      [],
      ['COMPANY ISSUES', 'Number'],
      ['Raised', r.issuesRaised],
      ['Solved', r.issuesSolved],
    ];
    await this.audit.log({ organizationId: id, actorUserId: auth.userId, action: 'REPORT_EXPORTED', entityType: 'report', entityId: `monthly-${r.month}`, after: { month: r.month } });
    res.setHeader('Content-Disposition', `attachment; filename="${org.slug}-rydo-report-${r.month}.csv"`);
    // BOM so Excel opens Indian names correctly; cells quoted and safe from formula injection.
    const cell = (v: string | number) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    return '﻿' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  /** "Send now": email last month's report to the org admins, even if the automatic one already went. */
  @Post('organizations/:id/report')
  @HttpCode(200)
  async sendReport(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.org(id);
    const sent = await this.care.sendReport(id, { force: true, actorUserId: auth.userId });
    if (!sent) throw new AppError('CONFLICT', 'This company has no org admin to send the report to. Add one first.', 409);
    return { data: sent };
  }

  // ── Messages to org admins ──

  @Get('broadcasts')
  async broadcasts() {
    const rows = await this.prisma.broadcast.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
    const [users, orgs] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.sentById).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
      this.prisma.organization.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => r.orgIds))] } }, select: { id: true, name: true } }),
    ]);
    const who = new Map(users.map((u) => [u.id, u.name]));
    const names = new Map(orgs.map((o) => [o.id, o.name]));
    return {
      data: rows.map((r) => ({
        id: r.id,
        subject: r.subject,
        body: r.body,
        audience: r.audience,
        clients: r.orgIds.map((x) => names.get(x) ?? 'Deleted company'),
        sentTo: r.sentTo,
        sentBy: r.sentById ? who.get(r.sentById) ?? null : null,
        createdAt: r.createdAt,
      })),
    };
  }

  /** Email the org admins of every active client, or of the clients picked. Each person gets it once. */
  @Post('broadcasts')
  async broadcast(@Auth() auth: AuthContext, @Body(new ZodPipe(broadcastSchema)) b: Broadcast) {
    const orgs = await this.prisma.organization.findMany({
      where: b.audience === 'ALL' ? { status: 'ACTIVE' } : { id: { in: b.organizationIds } },
      select: { id: true },
    });
    if (b.audience === 'SELECTED' && orgs.length !== new Set(b.organizationIds).size) throw new AppError('VALIDATION_ERROR', 'One of the clients picked does not exist.', 400, { organizationIds: 'Pick the clients again' });
    const admins = await this.prisma.membership.findMany({
      where: { organizationId: { in: orgs.map((o) => o.id) }, status: 'ACTIVE', roles: { some: { role: 'ORG_ADMIN' } } },
      select: { user: { select: { email: true, name: true } } },
    });
    const to = new Map(admins.map((a) => [a.user.email, a.user.name]));
    if (!to.size) throw new AppError('CONFLICT', 'None of these clients has an org admin yet.', 409);
    let sent = 0;
    for (const [email, name] of to) {
      await this.messages
        .sendEmail({ to: email, subject: b.subject, text: [`Hi ${name ?? 'there'},`, '', b.body, '', '— Team RYDO'].join('\n') })
        .then(() => sent++)
        .catch(() => undefined);
    }
    const row = await this.prisma.broadcast.create({ data: { subject: b.subject, body: b.body, audience: b.audience, orgIds: b.audience === 'ALL' ? [] : orgs.map((o) => o.id), sentTo: sent, sentById: auth.userId } });
    await this.audit.log({ organizationId: null, actorUserId: auth.userId, action: 'BROADCAST_SENT', entityType: 'broadcast', entityId: row.id, after: { subject: b.subject, clients: orgs.length, to: sent } });
    return { data: { id: row.id, clients: orgs.length, sentTo: sent } };
  }

  // ── Export and delete ──

  /** Everything RYDO holds about the company as one JSON document (the web saves it as a file). */
  @Get('organizations/:id/export')
  async export(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    const data = await this.care.exportData(id);
    if (!data) throw new AppError('NOT_FOUND', 'Company not found.', 404);
    await this.audit.log({ organizationId: id, actorUserId: auth.userId, action: 'CLIENT_DATA_EXPORTED', entityType: 'organization', entityId: id, after: { people: data.people.length } });
    return { data };
  }

  /**
   * Erase a company for good. It must be paused first, and the exact company name typed to confirm.
   * Only a line in RYDO's own activity log remains.
   */
  @Delete('organizations/:id')
  async remove(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(deleteClientSchema)) b: z.infer<typeof deleteClientSchema>) {
    const org = await this.org(id);
    if (org.status !== 'SUSPENDED') throw new AppError('CONFLICT', 'Pause the company before deleting it.', 409);
    if (b.confirmName.toLowerCase() !== org.name.trim().toLowerCase()) throw new AppError('VALIDATION_ERROR', 'Type the company name exactly to confirm.', 400, { confirmName: 'Does not match the company name' });
    const { peopleErased } = await this.care.deleteCompany(id);
    await this.audit.log({ organizationId: null, actorUserId: auth.userId, action: 'CLIENT_DELETED', entityType: 'organization', entityId: id, after: { name: org.name, peopleErased } });
    return { data: { deleted: true, peopleErased } };
  }

  /** Employees on RYDO today: active riders and drivers (admins are not billed). */
  private seats(organizationId: string) {
    return this.prisma.membership.count({ where: { organizationId, status: 'ACTIVE', roles: { some: { role: { in: ['RIDER', 'DRIVER'] } } } } });
  }
}
