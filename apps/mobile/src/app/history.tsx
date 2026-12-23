import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';
import { api, apiWithMeta, errText } from '@/lib/api';
import { Alert } from '@/lib/dialog';
import { fmtClock, fmtDay, fmtKm } from '@/lib/format';
import type { DrivenRide, DriverProfile, RiddenBooking, RidePlan } from '@/lib/types';
import { Icon } from '@/components/icons';
import { BackButton, Badge, Button, Card, Empty, Label, Notice, s } from '@/components/ui';

type Tab = 'rider' | 'driver';
type Meta = { nextBefore: string | null };
const DAY = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const daysText = (d: number[]) => (d.join() === '1,2,3,4,5' ? 'Mon–Fri' : d.map((x) => DAY[x - 1]).join(' '));

const BOOKING: Record<RiddenBooking['status'], { label: string; tone: 'success' | 'danger' | 'neutral' | 'warning' }> = {
  COMPLETED: { label: 'Completed', tone: 'success' },
  CANCELLED_BY_RIDER: { label: 'You cancelled', tone: 'neutral' },
  CANCELLED_BY_DRIVER: { label: 'Driver cancelled', tone: 'danger' },
  NO_SHOW: { label: 'No-show', tone: 'warning' },
  CONFIRMED: { label: 'Not completed', tone: 'neutral' },
  BOARDED: { label: 'Not completed', tone: 'neutral' },
};
const RIDE: Record<DrivenRide['status'], { label: string; tone: 'success' | 'danger' | 'neutral' }> = {
  COMPLETED: { label: 'Completed', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
  SCHEDULED: { label: 'Not started', tone: 'neutral' },
  FULL: { label: 'Not started', tone: 'neutral' },
  IN_PROGRESS: { label: 'Not finished', tone: 'neutral' },
};

/**
 * Past rides as a rider, and as a driver: past rides plus the ride plans posted. Newest first, 30 at a time.
 * Its own page (Menu → Ride history), and the History section of My rides (`embedded`: no page title, `top` shown first).
 */
export default function History({ embedded, top }: { embedded?: boolean; top?: ReactNode } = {}) {
  const params = useLocalSearchParams<{ tab?: Tab }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'driver' ? 'driver' : 'rider');
  const [isDriver, setIsDriver] = useState(false);
  const [rides, setRides] = useState<RiddenBooking[] | null>(null);
  const [driven, setDriven] = useState<DrivenRide[] | null>(null);
  const [plans, setPlans] = useState<RidePlan[]>([]);
  const [next, setNext] = useState<{ rider: string | null; driver: string | null }>({ rider: null, driver: null });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const profile = await api<DriverProfile | null>('GET', '/driver/profile').catch(() => null);
      const driver = !!profile;
      setIsDriver(driver);
      const [r, d, p] = await Promise.all([
        apiWithMeta<RiddenBooking[], Meta>('GET', '/me/bookings/history'),
        driver ? apiWithMeta<DrivenRide[], Meta>('GET', '/rides/driving/history') : null,
        driver ? api<RidePlan[]>('GET', '/ride-plans/mine') : [],
      ]);
      setRides(r.data);
      setDriven(d?.data ?? []);
      setPlans(p ?? []);
      setNext({ rider: r.meta.nextBefore, driver: d?.meta.nextBefore ?? null });
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const more = async () => {
    setBusy(true);
    try {
      if (tab === 'rider' && next.rider) {
        const r = await apiWithMeta<RiddenBooking[], Meta>('GET', `/me/bookings/history?before=${encodeURIComponent(next.rider)}`);
        setRides((x) => [...(x ?? []), ...r.data]);
        setNext((n) => ({ ...n, rider: r.meta.nextBefore }));
      } else if (tab === 'driver' && next.driver) {
        const d = await apiWithMeta<DrivenRide[], Meta>('GET', `/rides/driving/history?before=${encodeURIComponent(next.driver)}`);
        setDriven((x) => [...(x ?? []), ...d.data]);
        setNext((n) => ({ ...n, driver: d.meta.nextBefore }));
      }
    } catch (e) {
      Alert.alert('Could not load more', errText(e));
    } finally {
      setBusy(false);
    }
  };


  const showDriver = tab === 'driver' && isDriver;
  const body = (
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await load(), setRefreshing(false))} />}>
        {embedded ? null : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <BackButton />
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={s.h1}>Ride history</Text>
              <Text style={s.small}>Rides you took, and rides you drove and posted.</Text>
            </View>
          </View>
        )}
        {top}
        {embedded ? <Text style={[s.h2, { marginTop: 6 }]}>All past rides</Text> : null}

        {isDriver ? (
          <View accessibilityRole="tablist" style={{ flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: colors.surface2 }}>
            {(['rider', 'driver'] as const).map((k) => (
              <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)} style={[{ flex: 1, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, tab === k && { backgroundColor: colors.white, ...s.lift }]}>
                <Text style={{ fontSize: 15, fontWeight: tab === k ? '800' : '600', color: tab === k ? colors.ink : colors.muted }}>{k === 'rider' ? 'As rider' : 'As driver'}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {error ? <Notice tone="error">{errText(error, 'Could not load your history.')}</Notice> : null}

        {!showDriver ? (
          rides === null ? null : rides.length === 0 ? (
            <Empty title="No past rides yet">Rides you take with colleagues show up here once they are over.</Empty>
          ) : (
            rides.map((b) => {
              const look = BOOKING[b.status];
              return (
                <Card key={b.id} onPress={() => router.push({ pathname: '/trip/[bookingId]', params: { bookingId: b.id } })} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={[s.small, { flex: 1, fontWeight: '800', color: colors.ink }]}>{fmtDay(b.ride.departAt)}</Text>
                    <Badge tone={look.tone}>{look.label}</Badge>
                  </View>
                  <Text numberOfLines={1} style={s.strong}>{b.pickupLabel.split(',')[0]} → {b.dropLabel.split(',')[0]}</Text>
                  <Text numberOfLines={1} style={s.small}>
                    {b.ride.driverName ? `With ${b.ride.driverName}` : 'Driver'} · {b.ride.vehicle.color} {b.ride.vehicle.make} {b.ride.vehicle.model}
                    {b.status === 'COMPLETED' && !b.ride.ratedDriver ? ' · not rated yet' : ''}
                  </Text>
                </Card>
              );
            })
          )
        ) : (
          <>
            <Label>Rides you drove</Label>
            {driven && driven.length === 0 ? <Text style={s.small}>Rides you drive, or that colleagues booked, show up here once they are over.</Text> : null}
            {(driven ?? []).map((r) => {
              const look = RIDE[r.status];
              return (
                <Card key={r.id} onPress={() => router.push({ pathname: '/ride/[rideId]', params: { rideId: r.id } })} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={[s.small, { flex: 1, fontWeight: '800', color: colors.ink }]}>{fmtDay(r.departAt)}</Text>
                    <Badge tone={look.tone}>{look.label}</Badge>
                  </View>
                  <Text numberOfLines={1} style={s.strong}>{r.originLabel.split(',')[0]} → {r.destinationLabel.split(',')[0]}</Text>
                  <Text numberOfLines={1} style={s.small}>
                    {r.status === 'COMPLETED' ? `${r.ridersCarried} ${r.ridersCarried === 1 ? 'colleague' : 'colleagues'} rode with you` : `${r.bookings} booked`}
                    {r.distanceMeters ? ` · ${fmtKm(r.distanceMeters)}` : ''}
                    {r.status === 'CANCELLED' && r.cancelReason ? ` · ${r.cancelReason}` : ''}
                  </Text>
                </Card>
              );
            })}

            <Label>Rides you posted</Label>
            {plans.length === 0 ? <Text style={s.small}>Rides you publish show up here. Tap one to change its times or seats.</Text> : null}
            {plans.map((p) => (
              <Card key={p.id} onPress={() => router.push({ pathname: '/posted/[planId]', params: { planId: p.id } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="car" size={18} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={s.strong}>{p.originLabel.split(',')[0]} → {p.destinationLabel.split(',')[0]}</Text>
                  <Text numberOfLines={1} style={s.small}>
                    {fmtClock(p.departTime)}
                    {p.returnTime ? ` · back ${fmtClock(p.returnTime)}` : ''} · {p.oneOffDate ?? daysText(p.daysOfWeek)} · {p.seats} {p.seats === 1 ? 'seat' : 'seats'}{p.womenOnly ? ' · women only' : ''}
                  </Text>
                  <Text style={s.small}>{p.active ? `${p.upcomingRides} upcoming ${p.upcomingRides === 1 ? 'ride' : 'rides'}` : 'Stopped'}</Text>
                </View>
                {p.active ? <Badge tone="lime">live</Badge> : <Badge tone="neutral">stopped</Badge>}
                <Icon name="next" size={18} color={colors.muted} />
              </Card>
            ))}
          </>
        )}

        {(tab === 'rider' || !isDriver ? next.rider : next.driver) ? <Button variant="ghost" label="Show older rides" loading={busy} onPress={more} /> : null}
      </ScrollView>
  );
  return embedded ? body : <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>{body}</SafeAreaView>;
}
