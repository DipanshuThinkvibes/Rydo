import { Inject, Injectable, Logger } from '@nestjs/common';
import { ADMIN_ROLES, isCriticalNotice, notificationPrefs, type OrgRoleName } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { MESSAGE_ADAPTER, MessageAdapter } from '../adapters/message.adapter';
import { PUSH_ADAPTER, type PushAdapter } from '../adapters/push.adapter';
import { JOB_QUEUE, type JobQueue } from '../adapters/job-queue';

export interface Notice {
  type: string;
  title: string;
  body: string;
  data?: object;
  /** Also send an email (for the moments people must not miss). */
  email?: boolean;
  /** Also send a phone push to the person's registered devices. Default true. */
  push?: boolean;
  /** Keep a row in the in-app inbox. Default true. */
  inbox?: boolean;
}

/** In-app inbox, phone push (when Firebase is set up) and email for the moments people must not miss. */
@Injectable()
export class NotificationsService {
  private readonly log = new Logger('Notifications');

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MESSAGE_ADAPTER) private readonly messages: MessageAdapter,
    @Inject(PUSH_ADAPTER) private readonly pushAdapter: PushAdapter,
    @Inject(JOB_QUEUE) private readonly jobs: JobQueue,
  ) {}

  async notifyMembership(membershipId: string, n: Notice) {
    const m = await this.prisma.membership.findUniqueOrThrow({ where: { id: membershipId }, include: { user: { select: { id: true, email: true, notificationPrefs: true } } } });
    const prefs = notificationPrefs(m.user.notificationPrefs);
    const must = isCriticalNotice(n.type);
    if (n.inbox !== false) {
      await this.prisma.notification.create({
        data: { userId: m.user.id, organizationId: m.organizationId, type: n.type, title: n.title, body: n.body, data: (n.data ?? {}) as object },
      });
    }
    if (n.push !== false && (must || prefs.pushUpdates)) await this.pushTo([m.user.id], n);
    if (n.email && (must || prefs.emailUpdates)) await this.messages.sendEmail({ to: m.user.email, subject: n.title, text: n.body });
    // Every ride change tells the people it touches, so this is where their Google Calendar learns about it too.
    // A few seconds later (the change is saved by then), once per person even if several notices arrive together.
    const d = (n.data ?? {}) as Record<string, unknown>;
    if (d.rideId || d.bookingId || d.requestId) {
      await this.jobs.send('calendar.sync', { membershipId }, { startAfterSeconds: 5, singletonKey: `calendar:${membershipId}` }).catch(() => undefined);
    }
  }

  /** Tell specific people by user id (RYDO's own team has no company membership). Same rules as the others. */
  async notifyUsers(userIds: string[], n: Notice) {
    if (!userIds.length) return 0;
    const us = await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true, notificationPrefs: true } });
    const must = isCriticalNotice(n.type);
    if (n.inbox !== false) {
      await this.prisma.notification.createMany({ data: us.map((u) => ({ userId: u.id, type: n.type, title: n.title, body: n.body, data: (n.data ?? {}) as object })) });
    }
    if (n.push !== false) await this.pushTo(us.filter((u) => must || notificationPrefs(u.notificationPrefs).pushUpdates).map((u) => u.id), n);
    if (n.email) {
      for (const u of us.filter((x) => must || notificationPrefs(x.notificationPrefs).emailUpdates)) {
        await this.messages.sendEmail({ to: u.email, subject: n.title, text: n.body }).catch((e) => this.log.warn(`Email to one person failed: ${(e as Error).message}`));
      }
    }
    return us.length;
  }

  /**
   * Who handles a company's support (issues, safety reports, feedback): its Support team if HR gave anyone that role,
   * otherwise HR, otherwise the Org admin.
   */
  async supportHandlers(organizationId: string): Promise<{ ids: string[]; by: 'SUPPORT_AGENT' | 'HR_ADMIN' | 'ORG_ADMIN' | null }> {
    for (const role of ['SUPPORT_AGENT', 'HR_ADMIN', 'ORG_ADMIN'] as const) {
      const ms = await this.prisma.membership.findMany({ where: { organizationId, status: 'ACTIVE', roles: { some: { role } } }, select: { id: true } });
      if (ms.length) return { ids: ms.map((m) => m.id), by: role };
    }
    return { ids: [], by: null };
  }

  /** Tells whoever handles the company's support (see supportHandlers). */
  async notifySupport(organizationId: string, n: Notice) {
    const { ids } = await this.supportHandlers(organizationId);
    await this.notifyMany(ids, n);
    return ids.length;
  }

  /** Every active admin of a company (Org, HR and Ops admins unless roles are given; the Support team is told through notifySupport). */
  async notifyAdmins(organizationId: string, n: Notice, roles: OrgRoleName[] = ADMIN_ROLES.filter((r) => r !== 'SUPPORT_AGENT')) {
    const admins = await this.prisma.membership.findMany({ where: { organizationId, status: 'ACTIVE', roles: { some: { role: { in: roles } } } }, select: { id: true } });
    await this.notifyMany(admins.map((a) => a.id), n);
    return admins.length;
  }

  /** Same message to many people with a few queries (announcements, surveys). */
  async notifyMany(membershipIds: string[], n: Notice) {
    if (!membershipIds.length) return 0;
    const ms = await this.prisma.membership.findMany({ where: { id: { in: membershipIds } }, select: { organizationId: true, user: { select: { id: true, email: true, notificationPrefs: true } } } });
    const must = isCriticalNotice(n.type);
    const wants = (m: (typeof ms)[number], k: 'pushUpdates' | 'emailUpdates') => must || notificationPrefs(m.user.notificationPrefs)[k];
    if (n.inbox !== false) {
      await this.prisma.notification.createMany({
        data: ms.map((m) => ({ userId: m.user.id, organizationId: m.organizationId, type: n.type, title: n.title, body: n.body, data: (n.data ?? {}) as object })),
      });
    }
    if (n.push !== false) await this.pushTo(ms.filter((m) => wants(m, 'pushUpdates')).map((m) => m.user.id), n);
    if (n.email) {
      const emailTo = ms.filter((m) => wants(m, 'emailUpdates'));
      for (let i = 0; i < emailTo.length; i += 5) {
        await Promise.all(
          emailTo.slice(i, i + 5).map((m) =>
            this.messages.sendEmail({ to: m.user.email, subject: n.title, text: n.body }).catch((e) => this.log.warn(`Email to one person failed: ${(e as Error).message}`)),
          ),
        );
      }
    }
    return ms.length;
  }

  /** Push never breaks the action that caused it: failures are logged and dead tokens are removed. */
  private async pushTo(userIds: string[], n: Notice) {
    try {
      const tokens = await this.prisma.deviceToken.findMany({ where: { userId: { in: userIds } }, select: { token: true } });
      if (!tokens.length) return;
      const data = Object.fromEntries(Object.entries((n.data ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v)]));
      const { invalidTokens } = await this.pushAdapter.send(tokens.map((t) => t.token), { title: n.title, body: n.body, data: { type: n.type, ...data } });
      if (invalidTokens.length) await this.prisma.deviceToken.deleteMany({ where: { token: { in: invalidTokens } } });
    } catch (e) {
      this.log.warn(`Push failed: ${(e as Error).message}`);
    }
  }
}
