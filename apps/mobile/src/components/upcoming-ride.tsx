import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '@/lib/theme';
import { dayOf, fmtTime, shortName } from '@/lib/format';
import type { Booking, RideReq } from '@/lib/types';
import { Icon } from './icons';
import { Avatar, Badge, Card, s } from './ui';

/** A booked ride or a seat request still waiting for the driver, both "upcoming". */
export type Upcoming = { kind: 'booking'; at: string; b: Booking } | { kind: 'request'; at: string; r: RideReq };

/** Booked rides that are still to happen, and requests waiting for a driver, soonest first. */
export function upcomingRides(bookings: Booking[] = [], requests: RideReq[] = []): Upcoming[] {
  const booked: Upcoming[] = bookings
    .filter((b) => ['CONFIRMED', 'BOARDED'].includes(b.status) && !['COMPLETED', 'CANCELLED'].includes(b.ride.status))
    .map((b) => ({ kind: 'booking', at: b.ride.departAt, b }));
  const asked: Upcoming[] = requests.filter((r) => r.status === 'PENDING').map((r) => ({ kind: 'request', at: r.ride.departAt, r }));
  return [...booked, ...asked].sort((x, y) => x.at.localeCompare(y.at));
}

/** One upcoming ride: tap to open the trip (booked) or the request (waiting for the driver). */
export function UpcomingRideCard({ item, unread = 0 }: { item: Upcoming; unread?: number }) {
  if (item.kind === 'booking') {
    const b = item.b;
    const state = b.status === 'BOARDED' ? 'ON BOARD' : b.ride.status === 'IN_PROGRESS' ? 'DRIVER ON THE WAY' : 'CONFIRMED';
    return (
      <Card onPress={() => router.push({ pathname: '/trip/[bookingId]', params: { bookingId: b.id } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar name={b.ride.driverName} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 12, fontWeight: '800', color: colors.successText, letterSpacing: 0.6 }}>{state} · {dayOf(b.ride.departAt).toUpperCase()}</Text>
          <Text style={s.strong}>{fmtTime(b.ride.departAt)} with {shortName(b.ride.driverName)}</Text>
          <Text numberOfLines={1} style={s.small}>{b.ride.vehicle.color} {b.ride.vehicle.make} {b.ride.vehicle.model} · pickup {b.pickupLabel}</Text>
        </View>
        {unread > 0 ? <Badge tone="lime">{`${unread} new`}</Badge> : null}
        <Icon name="next" size={22} color={colors.muted} />
      </Card>
    );
  }
  const r = item.r;
  return (
    <Card onPress={() => router.push({ pathname: '/requested', params: { requestId: r.id, rideId: r.ride.id } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <Avatar name={r.ride.driverName} tone="pink" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 12, fontWeight: '800', color: colors.warningText, letterSpacing: 0.6 }}>WAITING FOR DRIVER · {dayOf(r.ride.departAt).toUpperCase()}</Text>
        <Text style={s.strong}>{fmtTime(r.ride.departAt)} with {shortName(r.ride.driverName)}</Text>
        <Text numberOfLines={1} style={s.small}>Pickup {r.pickupLabel}</Text>
      </View>
      <Icon name="next" size={22} color={colors.muted} />
    </Card>
  );
}
