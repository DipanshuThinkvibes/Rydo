import { DRIVER_CANCEL_REASONS } from '@rydo/shared';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';
import { api, errText } from '@/lib/api';
import { Alert } from '@/lib/dialog';
import { fmtDay, fmtKm, fmtMin, fmtTime, shortName, startWindow, toPath } from '@/lib/format';
import { useData, useNow } from '@/lib/hooks';
import type { ManagedRide } from '@/lib/types';
import { Icon } from '@/components/icons';
import { RouteMap, type MapMarker } from '@/components/route-map';
import { Avatar, BackButton, Badge, Button, Card, Label, Loading, Notice, s } from '@/components/ui';
import { CancelSheet } from '@/components/cancel-sheet';

const STATUS: Record<ManagedRide['status'], { label: string; tone: 'lime' | 'warning' | 'success' | 'neutral' | 'danger' }> = {
  SCHEDULED: { label: 'Upcoming', tone: 'lime' },
  FULL: { label: 'Full', tone: 'warning' },
  IN_PROGRESS: { label: 'On the way', tone: 'warning' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};
const RIDER_STATUS: Record<string, string> = { CONFIRMED: 'booked', BOARDED: 'on board', COMPLETED: 'rode', NO_SHOW: 'no-show' };

/** One of my rides as a driver: route, riders, open requests, and start / cancel. Opened from the Drive tab and Ride history. */
export default function DriverRide() {
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  const now = useNow(15_000);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const { data: ride, reload, error } = useData(() => api<ManagedRide>('GET', `/rides/${rideId}/manage`), [rideId], 15_000);

  if (!ride) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface, padding: 20, gap: 14 }}>
        <BackButton />
        {error ? <Notice tone="error">{errText(error, 'Could not load this ride.')}</Notice> : <Loading />}
      </SafeAreaView>
    );
  }

  const path = toPath(ride.route);
  const markers: MapMarker[] = [];
  if (path.length) {
    markers.push({ id: 's', at: path[0], kind: 'start' });
    markers.push({ id: 'e', at: path[path.length - 1], kind: 'end' });
  }
  ride.riders.forEach((r) => r.pickup && markers.push({ id: r.bookingId, at: r.pickup, kind: 'person', label: r.name }));

  const upcoming = ride.status === 'SCHEDULED' || ride.status === 'FULL';
  const live = ride.status === 'IN_PROGRESS';
  // A started trip can still be cancelled while nobody is on board (the API checks the same).
  const canCancel = upcoming || (live && !ride.riders.some((r) => r.status === 'BOARDED' || r.status === 'COMPLETED'));
  const win = startWindow(ride.departAt, now);
  const canStart = upcoming && win.open;
  const look = STATUS[ride.status];

  const run = async (key: string, fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(key);
    try {
      await fn();
      await reload();
      after?.();
    } catch (e) {
      Alert.alert('That did not work', errText(e));
    } finally {
      setBusy(null);
    }
  };
  const start = () => (live ? router.push({ pathname: '/driving/[rideId]', params: { rideId: ride.id } }) : run('start', () => api('POST', `/rides/${ride.id}/start`), () => router.push({ pathname: '/driving/[rideId]', params: { rideId: ride.id } })));
  const cancel = () => setCancelling(true);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await reload(), setRefreshing(false))} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <BackButton />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={s.h1}>Your ride</Text>
            <Text style={s.small}>{fmtDay(ride.departAt)}</Text>
          </View>
          <Badge tone={look.tone}>{look.label}</Badge>
        </View>

        <View style={{ height: 220, borderRadius: 22, overflow: 'hidden' }}>
          <RouteMap style={{ flex: 1 }} routes={path.length ? [{ id: 'r', path, active: true }] : []} markers={markers} />
        </View>

        <Card style={{ gap: 10 }}>
          <Text style={[s.strong, { fontSize: 18 }]}>{ride.from.split(',')[0]} → {ride.to.split(',')[0]}</Text>
          <Text style={s.small}>
            Leaves {fmtTime(ride.departAt)}
            {ride.distanceMeters ? ` · ${fmtKm(ride.distanceMeters)}` : ''}
            {ride.durationSeconds ? ` · about ${fmtMin(ride.durationSeconds)}` : ''}
          </Text>
          <Text style={s.small}>
            {ride.vehicle.make} {ride.vehicle.model} · {ride.vehicle.plateNumber} · {ride.seatsBooked} of {ride.seatsTotal} seats booked
          </Text>
        </Card>

        {upcoming || live ? (
          <View style={{ gap: 10 }}>
            <Button
              label={live ? 'Continue trip' : win.label}
              variant="lime"
              disabled={!live && !canStart}
              loading={busy === 'start'}
              onPress={start}
            />
            {canCancel ? <Button label="Cancel this ride" variant="ghost" loading={busy === 'cancel'} disabled={!!busy} onPress={cancel} /> : null}
          </View>
        ) : null}

        {ride.requests.length ? (
          <View style={{ gap: 8 }}>
            <Label>New requests</Label>
            {ride.requests.map((r) => (
              <Card key={r.requestId} onPress={() => router.push({ pathname: '/request/[requestId]', params: { requestId: r.requestId } })} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Avatar name={r.name} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.strong}>
                      {shortName(r.name)}
                      {r.rating ? ` · ★ ${r.rating.toFixed(1)}` : ''}
                    </Text>
                    <Text numberOfLines={1} style={s.small}>Pickup: {r.pickupLabel} · {r.seats} {r.seats === 1 ? 'seat' : 'seats'}</Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Button small label="Decline" variant="ghost" style={{ flex: 1 }} disabled={!!busy} loading={busy === `d${r.requestId}`} onPress={() => run(`d${r.requestId}`, () => api('POST', `/requests/${r.requestId}/decline`))} />
                  <Button small label="Accept" style={{ flex: 1 }} disabled={!!busy} loading={busy === `a${r.requestId}`} onPress={() => run(`a${r.requestId}`, () => api('POST', `/requests/${r.requestId}/accept`))} />
                </View>
              </Card>
            ))}
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <Label>Riders</Label>
          {ride.riders.length === 0 ? <Text style={s.small}>{upcoming ? 'Nobody has booked yet. Colleagues on your route can request a seat.' : 'Nobody rode with you.'}</Text> : null}
          {ride.riders.map((r) => (
            <Card key={r.bookingId} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Avatar name={r.name} size={40} tone="pink" />
              <View style={{ flex: 1 }}>
                <Text style={s.strong}>{shortName(r.name)}</Text>
                <Text numberOfLines={1} style={s.small}>{r.pickupLabel} → {r.dropLabel}</Text>
              </View>
              <Badge tone="neutral">{RIDER_STATUS[r.status] ?? r.status.toLowerCase()}</Badge>
              {upcoming || live || (ride.status === 'COMPLETED' && r.status !== 'NO_SHOW') ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Message ${r.name}`} onPress={() => router.push({ pathname: '/chat/[rideId]/[riderId]', params: { rideId: ride.id, riderId: r.membershipId } })} hitSlop={6}>
                  <Icon name="chat" size={20} />
                </Pressable>
              ) : null}
            </Card>
          ))}
        </View>
      </ScrollView>
      <CancelSheet
        visible={cancelling}
        title="Why are you cancelling this ride?"
        reasons={DRIVER_CANCEL_REASONS}
        note={ride.riders.length ? `${ride.riders.length} booked ${ride.riders.length === 1 ? 'rider is' : 'riders are'} told the reason and can find another ride. Cancelling late lowers your reliability score.` : 'Nobody has booked it yet.'}
        confirmLabel="Cancel ride"
        onClose={() => setCancelling(false)}
        onConfirm={async (body) => {
          setCancelling(false);
          await run('cancel', () => api('POST', `/rides/${ride.id}/cancel`, body));
        }}
      />
    </SafeAreaView>
  );
}
