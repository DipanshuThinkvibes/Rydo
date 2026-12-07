import { Injectable } from '@nestjs/common';
import { CHAT_RETENTION_DAYS, type OrgRoleName } from '@rydo/shared';
import { PrismaService } from '../prisma/prisma.service';

const ADMIN: OrgRoleName[] = ['ORG_ADMIN', 'OPS_ADMIN', 'HR_ADMIN'];
const RIDER_STATUSES = ['CONFIRMED', 'BOARDED', 'COMPLETED', 'NO_SHOW'] as const;

/**
 * Can the driver and this rider still write to each other? Yes before and during the ride, and after it is completed
 * (for as long as chat is kept, CHAT_RETENTION_DAYS). No once the seat or the ride is cancelled, or the rider was a no-show.
 */
export function chatOpen(bookingStatus: string, ride: { status: string; departAt: Date }, now = Date.now()) {
  if (!['CONFIRMED', 'BOARDED', 'COMPLETED'].includes(bookingStatus)) return false;
  if (['SCHEDULED', 'FULL', 'IN_PROGRESS'].includes(ride.status)) return true;
  return ride.status === 'COMPLETED' && ride.departAt.getTime() > now - CHAT_RETENTION_DAYS * 86_400_000;
}

export interface Viewer {
  role: 'DRIVER' | 'RIDER' | 'ADMIN';
  membershipId: string;
  bookingId: string | null;
  ride: { id: string; organizationId: string; driverMembershipId: string; status: string };
}

export interface ChatThread {
  rideId: string;
  organizationId: string;
  driverMembershipId: string;
  riderMembershipId: string;
  as: 'DRIVER' | 'RIDER';
  canSend: boolean;
  /** Chat closed: history stays readable, nothing new can be written (see closedReason). */
  archived: boolean;
  blocked: boolean;
  /** Why nothing can be written: the ride was cancelled, the rider was a no-show, or the ride ended over 3 months ago. */
  closedReason: 'RIDE_CANCELLED' | 'NO_SHOW' | 'EXPIRED' | null;
}

/** The reason a chat is closed, for a thread whose booking still exists (a cancelled seat has no thread at all). */
export function chatClosedReason(bookingStatus: string, ride: { status: string; departAt: Date }): ChatThread['closedReason'] {
  if (chatOpen(bookingStatus, ride)) return null;
  if (ride.status === 'CANCELLED') return 'RIDE_CANCELLED';
  if (bookingStatus === 'NO_SHOW') return 'NO_SHOW';
  return 'EXPIRED';
}

/** Who may see a ride live: its driver, its booked riders, and the company's admins. Nobody else. */
@Injectable()
export class TripAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** For HTTP routes, where OrgGuard already resolved the membership. */
  async forMembership(org: { organizationId: string; membershipId: string; roles: OrgRoleName[] }, rideId: string): Promise<Viewer | null> {
    const ride = await this.prisma.ride.findFirst({
      where: { id: rideId },
      select: { id: true, organizationId: true, driverMembershipId: true, status: true },
    });
    if (!ride) return null;
    const sameCompany = ride.organizationId === org.organizationId;
    if (ride.driverMembershipId === org.membershipId) return { role: 'DRIVER', membershipId: org.membershipId, bookingId: null, ride };
    const booking = await this.prisma.booking.findFirst({ where: { rideId, riderMembershipId: org.membershipId, status: { in: [...RIDER_STATUSES] } }, select: { id: true } });
    if (booking) return { role: 'RIDER', membershipId: org.membershipId, bookingId: booking.id, ride };
    // Admins only watch their own company's rides (a rider from another company is seen by their own admins through the booking).
    if (!sameCompany) return null;
    if (org.roles.some((r) => ADMIN.includes(r))) return { role: 'ADMIN', membershipId: org.membershipId, bookingId: null, ride };
    return null;
  }

  /** A rider from another company in the network: their own membership, found through their booking on this ride. */
  private async riderMembership(userId: string, rideId: string, _withRoles: boolean) {
    const mine = await this.prisma.membership.findMany({ where: { userId }, select: { id: true } });
    const b = await this.prisma.booking.findFirst({ where: { rideId, riderMembershipId: { in: mine.map((x) => x.id) } }, select: { riderMembershipId: true } });
    if (!b) return null;
    return this.prisma.membership.findUnique({ where: { id: b.riderMembershipId }, include: { roles: true, organization: { select: { status: true } } } });
  }

  /** For the realtime socket, where we only know the user. */
  async forUser(userId: string, rideId: string): Promise<Viewer | null> {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId }, select: { organizationId: true } });
    if (!ride) return null;
    // Usually the person is in the ride's company; a rider from another company in the network is found through their booking.
    const m =
      (await this.prisma.membership.findUnique({ where: { organizationId_userId: { organizationId: ride.organizationId, userId } }, include: { roles: true, organization: { select: { status: true } } } })) ??
      (await this.riderMembership(userId, rideId, true));
    if (!m || m.status !== 'ACTIVE' || m.organization.status !== 'ACTIVE') return null;
    return this.forMembership({ organizationId: m.organizationId, membershipId: m.id, roles: m.roles.map((r) => r.role as OrgRoleName) }, rideId);
  }

  /**
   * One-to-one chat between a ride's driver and one rider who has a booking. Only those two people may read it:
   * other riders and admins never can. Writing is allowed only while the booking is live and the ride is not over
   * ("archived" afterwards), and never between people who blocked each other.
   */
  async chatThread(org: { organizationId: string; membershipId: string }, rideId: string, riderMembershipId: string): Promise<ChatThread | null> {
    // Only the driver and a booked rider get a thread (checked below), so the ride may belong to another company in the network.
    const ride = await this.prisma.ride.findFirst({ where: { id: rideId }, select: { driverMembershipId: true, status: true, departAt: true } });
    if (!ride || riderMembershipId === ride.driverMembershipId) return null;
    const isDriver = ride.driverMembershipId === org.membershipId;
    const isRider = riderMembershipId === org.membershipId;
    if (!isDriver && !isRider) return null;
    const booking = await this.prisma.booking.findFirst({ where: { rideId, riderMembershipId, status: { in: ['CONFIRMED', 'BOARDED', 'NO_SHOW', 'COMPLETED'] } }, select: { status: true } });
    if (!booking) return null;
    const blocked = await this.prisma.userBlock.findFirst({
      where: { OR: [{ blockerId: ride.driverMembershipId, blockedId: riderMembershipId }, { blockerId: riderMembershipId, blockedId: ride.driverMembershipId }] },
      select: { blockerId: true },
    });
    const live = chatOpen(booking.status, ride);
    return {
      rideId,
      organizationId: org.organizationId,
      driverMembershipId: ride.driverMembershipId,
      riderMembershipId,
      as: isDriver ? 'DRIVER' : 'RIDER',
      canSend: live && !blocked,
      archived: !live,
      blocked: !!blocked,
      closedReason: chatClosedReason(booking.status, ride),
    };
  }

  /** Same check for the realtime socket, where we only know the user. */
  async chatThreadForUser(userId: string, rideId: string, riderMembershipId: string): Promise<ChatThread | null> {
    const ride = await this.prisma.ride.findUnique({ where: { id: rideId }, select: { organizationId: true } });
    if (!ride) return null;
    const m =
      (await this.prisma.membership.findUnique({ where: { organizationId_userId: { organizationId: ride.organizationId, userId } }, include: { organization: { select: { status: true } } } })) ??
      (await this.riderMembership(userId, rideId, true));
    if (!m || m.status !== 'ACTIVE' || m.organization.status !== 'ACTIVE') return null;
    return this.chatThread({ organizationId: m.organizationId, membershipId: m.id }, rideId, riderMembershipId);
  }

  async isOrgAdmin(userId: string, organizationId: string) {
    const m = await this.prisma.membership.findUnique({ where: { organizationId_userId: { organizationId, userId } }, include: { roles: true } });
    return !!m && m.status === 'ACTIVE' && m.roles.some((r) => ADMIN.includes(r.role as OrgRoleName));
  }
}
