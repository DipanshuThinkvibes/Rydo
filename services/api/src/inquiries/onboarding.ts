import { Body, Controller, Get, HttpCode, Inject, Logger, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ONBOARDING_LINK_DAYS, inquiryQuerySchema, inquiryUpdateSchema, onboardingFormSchema, type InquiryQuery, type InquiryUpdate, type OnboardingForm } from '@rydo/shared';
import type { OnboardingInquiry, Prisma } from '@prisma/client';
import { ZodPipe } from '../common/zod.pipe';
import { AppError } from '../common/app-error';
import { Auth, type AuthContext } from '../common/request-context';
import { Public } from '../auth/public.decorator';
import { randomToken, sha256 } from '../auth/crypto';
import { PlatformAdmin } from '../tenancy/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MESSAGE_ADAPTER, type MessageAdapter } from '../adapters/message.adapter';
import { env } from '../config/env';

/** What RYDO staff see of an enquiry: never the hash of the form link. */
function view(i: OnboardingInquiry) {
  const { onboardingTokenHash, ...rest } = i;
  return { ...rest, formLinkActive: !!onboardingTokenHash && !!i.onboardingExpiresAt && i.onboardingExpiresAt > new Date() && i.status === 'COMPLETED' };
}

/** The RYDO team's enquiries: status picklist; "Completed" emails the company a link to the onboarding form. */
@Controller('admin/platform/inquiries')
@PlatformAdmin()
export class InquiriesAdminController {
  private readonly log = new Logger('Enquiries');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
  ) {}

  @Get()
  async list(@Query(new ZodPipe(inquiryQuerySchema)) q: InquiryQuery) {
    const where: Prisma.OnboardingInquiryWhereInput = q.status ? { status: q.status } : {};
    if (q.cursor) {
      const [iso, id] = q.cursor.split('|');
      const at = new Date(iso);
      if (!id || Number.isNaN(at.getTime())) throw new AppError('VALIDATION_ERROR', 'Bad cursor.', 400, { cursor: 'Invalid' });
      where.OR = [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: id } }];
    }
    const [rows, counts] = await Promise.all([
      this.prisma.onboardingInquiry.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit + 1 }),
      this.prisma.onboardingInquiry.groupBy({ by: ['status'], _count: true }),
    ]);
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    return {
      data: page.map(view),
      meta: {
        nextCursor: rows.length > q.limit && last ? `${last.createdAt.toISOString()}|${last.id}` : null,
        counts: { NEW: 0, CONTACTED: 0, COMPLETED: 0, FORM_RECEIVED: 0, ONBOARDED: 0, CLOSED: 0, ...Object.fromEntries(counts.map((c) => [c.status, c._count])) },
      },
    };
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const row = await this.prisma.onboardingInquiry.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND', 'Enquiry not found.', 404);
    return { data: view(row) };
  }

  /** Changing the status to Completed emails the contact a fresh link to the onboarding form. */
  @Patch(':id')
  async update(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(inquiryUpdateSchema)) b: InquiryUpdate) {
    const row = await this.prisma.onboardingInquiry.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND', 'Enquiry not found.', 404);
    const sendForm = b.status === 'COMPLETED' && row.status !== 'COMPLETED';
    const token = sendForm ? randomToken(32) : null;
    const updated = await this.prisma.onboardingInquiry.update({
      where: { id },
      data: {
        status: b.status,
        notes: b.notes ?? row.notes,
        handledById: auth.userId,
        ...(token ? { onboardingTokenHash: sha256(token), onboardingExpiresAt: new Date(Date.now() + ONBOARDING_LINK_DAYS * 86_400_000), onboardingSentAt: new Date() } : {}),
      },
    });
    await this.audit.log({ actorUserId: auth.userId, action: 'INQUIRY_UPDATED', entityType: 'onboarding_inquiry', entityId: id, before: { status: row.status }, after: { status: updated.status, formSent: !!token } });
    let emailed = false;
    if (token) {
      const link = `${env().WEB_ORIGIN}/onboarding/${token}`;
      try {
        await this.messages.sendEmail({
          to: row.workEmail,
          subject: `Set up ${row.companyName} on RYDO: your onboarding form`,
          text: `Hi ${row.contactName},\n\nThank you for talking to us. To set up ${row.companyName} on RYDO, please fill in the onboarding form:\n\n${link}\n\nIt asks for your company's registered details (registration ID, year, PAN), the owner, your offices and who will be your first admin. The link works for ${ONBOARDING_LINK_DAYS} days.\n\n- The RYDO team`,
        });
        emailed = true;
      } catch (e) {
        this.log.warn(`Onboarding link for ${id} could not be emailed: ${(e as Error).message}`);
      }
    }
    return { data: { ...view(updated), formEmailed: emailed } };
  }

  /** RYDO staff fill the onboarding form themselves (for example on a call). */
  @Post(':id/onboarding')
  @HttpCode(200)
  async fill(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(onboardingFormSchema)) b: OnboardingForm) {
    const row = await this.prisma.onboardingInquiry.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND', 'Enquiry not found.', 404);
    if (row.status === 'ONBOARDED') throw new AppError('CONFLICT', 'This company is already onboarded.', 409);
    const updated = await this.prisma.onboardingInquiry.update({ where: { id }, data: { onboarding: b as Prisma.InputJsonValue, onboardingAt: new Date(), onboardingTokenHash: null, status: 'FORM_RECEIVED', handledById: auth.userId } });
    await this.audit.log({ actorUserId: auth.userId, action: 'ONBOARDING_FORM_FILLED_BY_RYDO', entityType: 'onboarding_inquiry', entityId: id, after: { company: b.company.name } });
    return { data: view(updated) };
  }
}

/** The public onboarding form behind the emailed link. */
@Controller('public/onboarding')
export class PublicOnboardingController {
  private readonly log = new Logger('Onboarding');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
  ) {}

  private async live(token: string) {
    const row = await this.prisma.onboardingInquiry.findUnique({ where: { onboardingTokenHash: sha256(token) } });
    if (!row || row.status !== 'COMPLETED') throw new AppError('NOT_FOUND', 'This onboarding link is not valid any more. Ask the RYDO team for a new one.', 404);
    if (!row.onboardingExpiresAt || row.onboardingExpiresAt <= new Date()) throw new AppError('INVITE_EXPIRED', `This onboarding link has expired (links work for ${ONBOARDING_LINK_DAYS} days). Ask the RYDO team for a new one.`, 410);
    return row;
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(':token')
  async info(@Param('token') token: string) {
    const r = await this.live(token);
    // Everything the company already told us in the enquiry, so the form opens filled in.
    return { data: { companyName: r.companyName, contactName: r.contactName, contactDesignation: r.contactDesignation, workEmail: r.workEmail, phone: r.phone, companySize: r.companySize, city: r.city, expiresAt: r.onboardingExpiresAt } };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post(':token')
  @HttpCode(200)
  async submit(@Param('token') token: string, @Body(new ZodPipe(onboardingFormSchema)) b: OnboardingForm) {
    const r = await this.live(token);
    // One use: the link stops working once the form is in.
    await this.prisma.onboardingInquiry.update({ where: { id: r.id }, data: { onboarding: b as Prisma.InputJsonValue, onboardingAt: new Date(), onboardingTokenHash: null, status: 'FORM_RECEIVED' } });
    await this.audit.log({ action: 'ONBOARDING_FORM_SUBMITTED', entityType: 'onboarding_inquiry', entityId: r.id, after: { company: b.company.name } });
    try {
      const staff = await this.prisma.platformAdmin.findMany({ where: { role: 'SUPER_ADMIN' }, select: { user: { select: { id: true, email: true } } } });
      if (staff.length) {
        await this.prisma.notification.createMany({ data: staff.map((s) => ({ userId: s.user.id, type: 'ONBOARDING_FORM', title: `Onboarding form received: ${b.company.name}`, body: `${b.contact.name} filled the onboarding form. Open Enquiries to review it and create the client.`, data: { inquiryId: r.id } })) });
        for (const s of staff) await this.messages.sendEmail({ to: s.user.email, subject: `Onboarding form received: ${b.company.name}`, text: `${b.contact.name} <${b.contact.email}> filled the onboarding form for ${b.company.name}.\nOpen RYDO, Enquiries, to review it and create the client.` });
      }
      await this.messages.sendEmail({ to: b.contact.email, subject: 'We received your onboarding form: RYDO', text: `Hi ${b.contact.name},\n\nThanks. We received the onboarding form for ${b.company.name}. The RYDO team will set up your company and email your first admin (${b.admin.email}) when it is ready.\n\n- The RYDO team` });
    } catch (e) {
      this.log.warn(`Onboarding form ${r.id} saved, but a notification failed: ${(e as Error).message}`);
    }
    return { data: { received: true } };
  }
}
