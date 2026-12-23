import type { Href } from 'expo-router';
import { api } from './api';

export interface NoticeItem {
  id: string;
  type: string;
  data: Record<string, unknown> | null;
}

const str = (v: unknown) => (typeof v === 'string' ? v : null);

/** A rider's booking on a ride (rider pages are per booking); null when I have none. */
async function myBooking(rideId: string) {
  const list = await api<{ id: string; ride: { id: string } }[]>('GET', '/me/bookings').catch(() => []);
  return list.find((b) => b.ride.id === rideId)?.id ?? null;
}

/**
 * Where a notification leads when tapped: the request, the ride, the trip, the chat, the survey…
 * null = it has no page of its own (an announcement), so the inbox stays open.
 */
export async function noticeTarget(n: NoticeItem, me: { membershipId: string | null; isAdmin: boolean }): Promise<Href | null> {
  const d = n.data ?? {};
  const rideId = str(d.rideId);
  const trip = async () => {
    const booking = rideId ? await myBooking(rideId) : null;
    return booking ? ({ pathname: '/trip/[bookingId]', params: { bookingId: booking } } as Href) : ('/trips' as Href);
  };
  switch (n.type) {
    case 'REQUEST_RECEIVED':
      return str(d.requestId) ? { pathname: '/request/[requestId]', params: { requestId: str(d.requestId)! } } : rideId ? { pathname: '/ride/[rideId]', params: { rideId } } : '/drive';
    case 'START_RIDE_REMINDER': // "Time to start your drive": the ride page with the Start trip button
      return rideId ? { pathname: '/ride/[rideId]', params: { rideId } } : '/drive';
    case 'BOOKING_CANCELLED':
      return rideId ? { pathname: '/ride/[rideId]', params: { rideId } } : '/drive';
    case 'REQUEST_ACCEPTED':
      return str(d.bookingId) ? { pathname: '/trip/[bookingId]', params: { bookingId: str(d.bookingId)! } } : '/trips';
    case 'RIDE_CHANGED':
    case 'RIDE_STARTED':
    case 'RIDE_COMPLETED':
    case 'DRIVER_ARRIVED':
    case 'NO_SHOW':
    case 'WAITLIST_SEAT':
    case 'WAITLIST_MATCHED':
    case 'SOS_ACK':
      return trip();
    case 'RIDE_CANCELLED':
    case 'REQUEST_DECLINED':
    case 'REQUEST_REMATCHED':
      return '/trips';
    case 'CHAT_MESSAGE': {
      const rider = str(d.riderMembershipId);
      if (!rideId) return '/messages';
      return { pathname: '/chat/[rideId]/[riderId]', params: { rideId, riderId: rider && rider !== me.membershipId ? rider : 'me' } };
    }
    case 'SURVEY':
      return str(d.surveyId) ? { pathname: '/survey/[id]', params: { id: str(d.surveyId)! } } : '/surveys';
    case 'ISSUE_UPDATE':
      return '/issues';
    case 'ISSUE_REPORTED':
      return me.isAdmin ? '/manage/issues' : '/issues';
    case 'REGISTRATION_REQUEST':
    case 'EMPLOYEE_JOINED':
      return '/manage/employees';
    case 'DRIVER_APPLICATION':
      return '/manage/drivers';
    case 'DRIVER_APPLICATION_SENT':
      return '/driver-setup';
    case 'SOS':
    case 'LONG_STOP':
    case 'SAFETY_REPORT':
    case 'SAFETY_ESCALATION':
      return me.isAdmin ? '/admin' : rideId ? trip() : '/safety';
    case 'SAFETY_WARNING':
      return '/safety';
    case 'ACCOUNT_BLOCKED':
    case 'ACCOUNT_UNBLOCKED':
      return '/account';
    default:
      return null;
  }
}
