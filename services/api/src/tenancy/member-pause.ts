import { MEMBER_PAUSE_LABEL, pausedNow, type MemberPauseFeature } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/app-error';

const IST = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** Refuses an action while HR has paused that feature for this person (offering or booking rides). */
export async function assertNotPaused(prisma: PrismaService, membershipId: string, feature: MemberPauseFeature) {
  const m = await prisma.membership.findUnique({ where: { id: membershipId }, select: { offerPausedAt: true, offerPausedUntil: true, bookPausedAt: true, bookPausedUntil: true } });
  if (!m) return;
  const [at, until] = feature === 'OFFER' ? [m.offerPausedAt, m.offerPausedUntil] : [m.bookPausedAt, m.bookPausedUntil];
  if (!pausedNow(at, until)) return;
  const when = until ? `until ${IST.format(until)}` : 'for now';
  throw new AppError('FEATURE_PAUSED', `${MEMBER_PAUSE_LABEL[feature]} is paused for you ${when} by your HR team. Ask HR if you think this is a mistake.`, 403);
}
