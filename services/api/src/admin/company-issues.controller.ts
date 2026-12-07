import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  COMPANY_ISSUE_LABEL,
  COMPANY_ISSUE_PRIORITIES,
  COMPANY_ISSUE_STATUSES,
  companyIssueReplySchema,
  issueAnswerDue,
  type CompanyIssuePriority,
  COMPANY_ISSUE_TYPES,
  companyIssueRaiseSchema,
  companyIssueUpdateSchema,
  type CompanyIssueRaise,
  type CompanyIssueUpdate,
} from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/app-error';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, Org, type AuthContext, type OrgContext } from '../common/request-context';
import { OrgScoped, PlatformAdmin } from '../tenancy/decorators';
import { MESSAGE_ADAPTER, type MessageAdapter } from '../adapters/message.adapter';

const listQuery = z.object({
  status: z.enum(COMPANY_ISSUE_STATUSES).optional(),
  type: z.enum(COMPANY_ISSUE_TYPES).optional(),
  orgId: z.string().uuid().optional(),
  priority: z.enum(COMPANY_ISSUE_PRIORITIES).optional(),
  /** Waiting for RYDO's first answer past the priority's answer time. */
  late: z.enum(['true']).optional(),
});
type Reply = z.infer<typeof companyIssueReplySchema>;

type Row = { id: string; organizationId: string; raisedById: string; type: string; description: string; status: string; priority: CompanyIssuePriority; firstAnswerAt: Date | null; ownerId: string | null; resolution: string | null; resolvedAt: Date | null; createdAt: Date; updatedAt: Date };

/** Names for the people on a page of issues, in one query. */
async function people(prisma: PrismaService, rows: Row[], extra: string[] = []) {
  const ids = [...new Set([...rows.flatMap((r) => [r.raisedById, r.ownerId]), ...extra].filter((x): x is string => !!x))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  return new Map(users.map((u) => [u.id, { name: u.name, email: u.email }]));
}

/** When RYDO owes a first answer, and whether that time has passed without one. */
const answer = (r: Row, now = new Date()) => {
  const due = issueAnswerDue(r.createdAt, r.priority);
  return { answerDue: due, firstAnswerAt: r.firstAnswerAt, late: r.status !== 'RESOLVED' && !r.firstAnswerAt && due < now };
};

const shape = (r: Row, who: Map<string, { name: string | null; email: string }>) => ({
  id: r.id,
  type: r.type,
  description: r.description,
  status: r.status,
  priority: r.priority,
  ...answer(r),
  resolution: r.resolution,
  resolvedAt: r.resolvedAt,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  raisedBy: who.get(r.raisedById) ?? null,
  owner: r.ownerId ? who.get(r.ownerId) ?? null : null,
});

/** The org admin's side: raise an issue about the company's account with RYDO, and follow it. */
@Controller('admin/company-issues')
@OrgScoped('ORG_ADMIN')
export class OrgCompanyIssuesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Org() org: OrgContext) {
    const rows = await this.prisma.companyIssue.findMany({ where: { organizationId: org.organizationId }, orderBy: { createdAt: 'desc' }, take: 100 });
    const who = await people(this.prisma, rows);
    return { data: rows.map((r) => shape(r, who)) };
  }

  @Post()
  async raise(@Auth() auth: AuthContext, @Org() org: OrgContext, @Body(new ZodPipe(companyIssueRaiseSchema)) b: CompanyIssueRaise) {
    if (org.support) throw new AppError('FORBIDDEN', 'RYDO support can only read this company.', 403);
    const row = await this.prisma.companyIssue.create({ data: { organizationId: org.organizationId, raisedById: auth.userId, type: b.type, description: b.description, priority: b.priority } });
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: 'COMPANY_ISSUE_RAISED', entityType: 'company_issue', entityId: row.id, after: { type: b.type, priority: b.priority } });
    return { data: shape(row, await people(this.prisma, [row])) };
  }

  /** One issue with its conversation. Only the company's own issues (company wall). */
  @Get(':id')
  async one(@Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await thread(this.prisma, await this.mine(org, id)) };
  }

  /** The org admin answers RYDO. Replying to a solved issue opens it again. */
  @Post(':id/replies')
  async reply(@Auth() auth: AuthContext, @Org() org: OrgContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(companyIssueReplySchema)) b: Reply) {
    if (org.support) throw new AppError('FORBIDDEN', 'RYDO support can only read this company.', 403);
    const issue = await this.mine(org, id);
    await this.prisma.companyIssueReply.create({ data: { issueId: id, authorId: auth.userId, fromRydo: false, body: b.body } });
    const reopened = issue.status === 'RESOLVED';
    const row = reopened ? await this.prisma.companyIssue.update({ where: { id }, data: { status: 'OPEN', resolvedAt: null } }) : issue;
    await this.audit.log({ organizationId: org.organizationId, actorUserId: auth.userId, action: reopened ? 'COMPANY_ISSUE_REOPENED' : 'COMPANY_ISSUE_REPLIED', entityType: 'company_issue', entityId: id, after: { type: issue.type } });
    return { data: await thread(this.prisma, row) };
  }

  private async mine(org: OrgContext, id: string) {
    const row = await this.prisma.companyIssue.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!row) throw new AppError('NOT_FOUND', 'Issue not found.', 404);
    return row;
  }
}

/** The issue and its replies, oldest first, with names. */
async function thread(prisma: PrismaService, row: Row) {
  const replies = await prisma.companyIssueReply.findMany({ where: { issueId: row.id }, orderBy: { createdAt: 'asc' } });
  const who = await people(prisma, [row], replies.map((r) => r.authorId));
  return {
    ...shape(row, who),
    replies: replies.map((r) => ({ id: r.id, body: r.body, fromRydo: r.fromRydo, createdAt: r.createdAt, author: who.get(r.authorId) ?? null })),
  };
}

/** RYDO's side: one queue of company issues from every client. */
@Controller('admin/platform/company-issues')
@PlatformAdmin()
export class PlatformCompanyIssuesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
  ) {}

  @Get()
  async list(@Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    const where = { ...(q.status ? { status: q.status } : {}), ...(q.type ? { type: q.type } : {}), ...(q.orgId ? { organizationId: q.orgId } : {}), ...(q.priority ? { priority: q.priority } : {}) };
    const waiting = { status: { not: 'RESOLVED' as const }, firstAnswerAt: null };
    const [rows, open, unanswered] = await Promise.all([
      this.prisma.companyIssue.findMany({ where: q.late ? { ...where, ...waiting } : where, include: { organization: { select: { id: true, name: true } } }, orderBy: [{ status: 'asc' }, { priority: 'asc' }, { createdAt: 'desc' }], take: 200 }),
      this.prisma.companyIssue.count({ where: { status: { not: 'RESOLVED' } } }),
      this.prisma.companyIssue.findMany({ where: waiting, select: { createdAt: true, priority: true } }),
    ]);
    const now = new Date();
    const who = await people(this.prisma, rows);
    const data = rows.map((r) => ({ ...shape(r, who), organization: r.organization }));
    return {
      data: q.late ? data.filter((r) => r.late) : data,
      meta: { open, late: unanswered.filter((r) => issueAnswerDue(r.createdAt, r.priority) < now).length },
    };
  }

  /** One issue with its conversation. */
  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const row = await this.prisma.companyIssue.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND', 'Issue not found.', 404);
    return { data: await thread(this.prisma, row) };
  }

  /** RYDO answers the company. The first answer stops the response clock; the person who raised it gets an email. */
  @Post(':id/replies')
  async reply(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(companyIssueReplySchema)) b: Reply) {
    const issue = await this.prisma.companyIssue.findUnique({ where: { id }, include: { organization: { select: { name: true } } } });
    if (!issue) throw new AppError('NOT_FOUND', 'Issue not found.', 404);
    await this.prisma.companyIssueReply.create({ data: { issueId: id, authorId: auth.userId, fromRydo: true, body: b.body } });
    const row = await this.prisma.companyIssue.update({
      where: { id },
      data: { firstAnswerAt: issue.firstAnswerAt ?? new Date(), ...(issue.status === 'OPEN' ? { status: 'IN_PROGRESS', ownerId: issue.ownerId ?? auth.userId } : {}) },
    });
    await this.audit.log({ organizationId: issue.organizationId, actorUserId: auth.userId, action: 'COMPANY_ISSUE_REPLIED', entityType: 'company_issue', entityId: id, after: { type: issue.type } });
    const to = await this.prisma.user.findUnique({ where: { id: issue.raisedById }, select: { email: true, name: true } });
    if (to)
      await this.messages
        .sendEmail({
          to: to.email,
          subject: `RYDO replied to your ${COMPANY_ISSUE_LABEL[issue.type].toLowerCase()} issue`,
          text: [`Hi ${to.name ?? 'there'},`, '', `RYDO answered the issue ${issue.organization.name} raised:`, '', b.body, '', 'Reply from Company issues in your RYDO admin.', '', '— Team RYDO'].join('\n'),
        })
        .catch(() => undefined);
    return { data: await thread(this.prisma, row) };
  }

  @Patch(':id')
  async update(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(companyIssueUpdateSchema)) b: CompanyIssueUpdate) {
    const before = await this.prisma.companyIssue.findUnique({ where: { id }, include: { organization: { select: { name: true } } } });
    if (!before) throw new AppError('NOT_FOUND', 'Issue not found.', 404);
    const status = b.status ?? (b.takeIt && before.status === 'OPEN' ? 'IN_PROGRESS' : before.status);
    const row = await this.prisma.companyIssue.update({
      where: { id },
      data: {
        status,
        ...(b.priority ? { priority: b.priority } : {}),
        ...(b.takeIt || b.status || b.resolution ? { firstAnswerAt: before.firstAnswerAt ?? new Date() } : {}),
        ...(b.takeIt ? { ownerId: auth.userId } : {}),
        ...(b.resolution !== undefined ? { resolution: b.resolution || null } : {}),
        resolvedAt: status === 'RESOLVED' ? before.resolvedAt ?? new Date() : null,
      },
    });
    await this.audit.log({
      organizationId: before.organizationId,
      actorUserId: auth.userId,
      action: status === 'RESOLVED' && before.status !== 'RESOLVED' ? 'COMPANY_ISSUE_RESOLVED' : 'COMPANY_ISSUE_UPDATED',
      entityType: 'company_issue',
      entityId: id,
      before: { status: before.status, priority: before.priority, ownerId: before.ownerId },
      after: { status, priority: row.priority, ownerId: row.ownerId, resolution: row.resolution },
    });
    // The org admin who raised it hears back when it is solved.
    if (status === 'RESOLVED' && before.status !== 'RESOLVED') {
      const to = await this.prisma.user.findUnique({ where: { id: before.raisedById }, select: { email: true, name: true } });
      if (to)
        await this.messages
          .sendEmail({
            to: to.email,
            subject: `Your ${COMPANY_ISSUE_LABEL[before.type].toLowerCase()} issue is solved`,
            text: [`Hi ${to.name ?? 'there'},`, '', `RYDO has solved the issue ${before.organization.name} raised:`, `"${before.description}"`, '', `What we did: ${row.resolution}`, '', '— Team RYDO'].join('\n'),
          })
          .catch(() => undefined);
    }
    return { data: shape(row, await people(this.prisma, [row])) };
  }
}
