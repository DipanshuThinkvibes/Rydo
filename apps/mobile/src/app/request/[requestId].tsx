import { useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';
import { api, errText } from '@/lib/api';
import { Alert } from '@/lib/dialog';
import { fmtDay, shortName, toPath } from '@/lib/format';
import { useData, useNow } from '@/lib/hooks';
import { RouteMap, type MapMarker } from '@/components/route-map';
import { Avatar, BackButton, Badge, Button, Card, Label, Loading, Notice, s } from '@/components/ui';

interface SeatRequest {
  id: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';
  seats: number;
  createdAt: string;
  expiresAt: string;
  matchScore: number | null;
  reasons: string[] | null;
  pickupLabel: string;
  dropLabel: string;
  pickup: { lat: number; lng: number } | null;
  drop: { lat: number; lng: number } | null;
  rider: { membershipId: string; name: string; photoUrl: string | null; department: string | null; rating: number | null; ratingCount: number; reliability: number; ridesTaken: number; memberSince: string };
  ride: { id: string; departAt: string; status: string; from: string; to: string; seatsTotal: number; seatsBooked: number; route: string | null };
}

const STATUS: Record<SeatRequest['status'], { label: string; tone: 'lime' | 'success' | 'danger' | 'neutral' }> = {
  PENDING: { label: 'Waiting for you', tone: 'lime' },
  ACCEPTED: { label: 'Accepted', tone: 'success' },
  DECLINED: { label: 'Declined', tone: 'danger' },
  CANCELLED: { label: 'Withdrawn', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
};

/** A seat request on my ride: who is asking (photo, name, team, rating), where from and to, and Accept / Decline. */
export default function RequestScreen() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  const now = useNow(1000);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const { data: r, reload, error } = useData(() => api<SeatRequest>('GET', `/requests/${requestId}`), [requestId], 15_000);

  if (!r) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface, padding: 20, gap: 14 }}>
        <BackButton />
        {error ? <Notice tone="error">{errText(error, 'Could not load this request.')}</Notice> : <Loading />}
      </SafeAreaView>
    );
  }

  const left = Math.max(0, Math.ceil((new Date(r.expiresAt).getTime() - now) / 1000));
  const status = r.status === 'PENDING' && left === 0 ? 'EXPIRED' : r.status;
  const look = STATUS[status];
  const seatsLeft = r.ride.seatsTotal - r.ride.seatsBooked;

  const path = toPath(r.ride.route);
  const markers: MapMarker[] = [];
  if (path.length) {
    markers.push({ id: 's', at: path[0], kind: 'start' });
    markers.push({ id: 'e', at: path[path.length - 1], kind: 'end' });
  }
  if (r.pickup) markers.push({ id: 'p', at: r.pickup, kind: 'person', label: `${shortName(r.rider.name)} · pickup` });
  if (r.drop) markers.push({ id: 'd', at: r.drop, kind: 'place', icon: 'pin', label: 'Drop' });

  const answer = async (action: 'accept' | 'decline') => {
    setBusy(action);
    try {
      await api('POST', `/requests/${r.id}/${action}`);
      await reload();
      Alert.alert(action === 'accept' ? 'Seat confirmed' : 'Request declined', action === 'accept' ? `${shortName(r.rider.name)} is booked on your ride and gets their ride PIN.` : `${shortName(r.rider.name)} is told and can find another ride.`);
    } catch (e) {
      Alert.alert('That did not work', errText(e));
      await reload();
    } finally {
      setBusy(null);
    }
  };
  const decline = () =>
    Alert.alert(`Decline ${shortName(r.rider.name)}?`, 'They are told and can find another ride.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => answer('decline') },
    ]);

  const memberSince = new Date(r.rider.memberSince).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: status === 'PENDING' ? 120 : 40 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await reload(), setRefreshing(false))} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <BackButton />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={s.h1}>Seat request</Text>
            <Text style={s.small}>For your ride {fmtDay(r.ride.departAt)}</Text>
          </View>
          <Badge tone={look.tone}>{status === 'PENDING' ? `${left >= 120 ? `${Math.round(left / 60)} min` : `${left}s`} left` : look.label}</Badge>
        </View>

        <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 20 }}>
          {r.rider.photoUrl ? (
            <Image source={{ uri: r.rider.photoUrl }} style={{ width: 96, height: 96, borderRadius: 48 }} accessibilityLabel={`Photo of ${r.rider.name}`} />
          ) : (
            <Avatar name={r.rider.name} size={96} tone="pink" />
          )}
          <Text style={[s.h2, { textAlign: 'center' }]}>{r.rider.name}</Text>
          {r.rider.department ? <Text style={s.small}>{r.rider.department}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
            <Stat value={r.rider.rating ? `★ ${r.rider.rating.toFixed(1)}` : 'New'} label={r.rider.ratingCount ? `${r.rider.ratingCount} ratings` : 'no ratings yet'} />
            <Stat value={`${Math.round(r.rider.reliability)}%`} label="reliable" />
            <Stat value={String(r.rider.ridesTaken)} label="rides taken" />
          </View>
          <Text style={[s.small, { marginTop: 4 }]}>On RYDO since {memberSince} · verified by your company</Text>
        </Card>

        <View style={{ height: 220, borderRadius: 22, overflow: 'hidden' }}>
          <RouteMap style={{ flex: 1 }} routes={path.length ? [{ id: 'r', path, active: true }] : []} markers={markers} />
        </View>

        <Card style={{ gap: 10 }}>
          <View style={{ gap: 2 }}>
            <Label>Pickup</Label>
            <Text style={s.strong}>{r.pickupLabel}</Text>
          </View>
          <View style={{ gap: 2 }}>
            <Label>Drop</Label>
            <Text style={s.strong}>{r.dropLabel}</Text>
          </View>
          <Text style={s.small}>
            {r.seats} {r.seats === 1 ? 'seat' : 'seats'} asked · {seatsLeft} of {r.ride.seatsTotal} still free on your ride
          </Text>
        </Card>

        {r.reasons?.length ? (
          <Card style={{ gap: 6 }}>
            <Label>{r.matchScore ? `${r.matchScore}% match with your route` : 'How it fits your route'}</Label>
            {r.reasons.map((x) => (
              <Text key={x} style={s.small}>• {x}</Text>
            ))}
          </Card>
        ) : null}

        <Button label="Open this ride" variant="ghost" onPress={() => router.push({ pathname: '/ride/[rideId]', params: { rideId: r.ride.id } })} />
      </ScrollView>

      {status === 'PENDING' ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, padding: 16, paddingBottom: 28, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line }}>
          <Button label="Decline" variant="ghost" style={{ flex: 1 }} disabled={!!busy} loading={busy === 'decline'} onPress={decline} />
          <Button label="Accept" style={{ flex: 1 }} disabled={!!busy || seatsLeft < r.seats} loading={busy === 'accept'} onPress={() => answer('accept')} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const Stat = ({ value, label }: { value: string; label: string }) => (
  <View style={{ alignItems: 'center', minWidth: 86, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 14, backgroundColor: colors.surface2 }}>
    <Text style={{ fontSize: 18, fontWeight: '800', color: colors.ink }}>{value}</Text>
    <Text style={s.small}>{label}</Text>
  </View>
);
