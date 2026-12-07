import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  organizationId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

/** Every admin action is written here. Rows are never updated or deleted by the app. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * A change people make to their own account (profile, photo, password, settings). It is written once for every company
   * they are an active member of, so each company's Activity log and the employee's history show it.
   */
  async logForUser(userId: string, e: Omit<AuditEntry, 'organizationId' | 'actorUserId' | 'entityType' | 'entityId'>) {
    const orgs = await this.prisma.membership.findMany({ where: { userId, status: 'ACTIVE' }, select: { organizationId: true } });
    const targets = orgs.length ? orgs.map((o) => o.organizationId) : [null];
    for (const organizationId of targets) await this.log({ ...e, organizationId, actorUserId: userId, entityType: 'user', entityId: userId });
  }

  async log(e: AuditEntry, tx: Prisma.TransactionClient = this.prisma) {
    await tx.auditLog.create({
      data: {
        organizationId: e.organizationId ?? null,
        actorUserId: e.actorUserId ?? null,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        before: (e.before ?? undefined) as Prisma.InputJsonValue | undefined,
        after: (e.after ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}