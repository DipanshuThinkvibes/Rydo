import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RidePlanEdit, RidePlanView } from '@rydo/shared';
import { colors } from '@/lib/theme';
import { api, errText } from '@/lib/api';
import { Alert } from '@/lib/dialog';
import { dayDate, fmtClock, fmtDay } from '@/lib/format';
import { useData } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { TimeField } from '@/components/time-field';
import { BackButton, Badge, Button, Card, Label, Loading, Notice, s, Stepper, SwitchRow } from '@/components/ui';

const DAY = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const daysText = (d: number[]) => (d.join() === '1,2,3,4,5' ? 'Every Mon–Fri' : `Every ${d.map((x) => DAY[x - 1]).join(' ')}`);

/**
 * A ride the driver posted (a ride plan): change the leave time, the return trip, seats and women-only; every upcoming ride
 * follows. When riders are booked, the driver is asked whether to tell them about a new time.
 */
export default function PostedRide() {
  const { planId } = useLocalSearchParams<{ planId: string }>();
  const { features } = useSession();
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string }>();
  const { data: plan, reload, error } = useData(() => api<RidePlanView>('GET', `/ride-plans/${planId}`), [planId]);

  // The form, starting from the saved plan.
  const [depart, setDepart] = useState<string | null>(null);
  const [withReturn, setWithReturn] = useState(false);
  const [back, setBack] = useState<string | null>(null);
  const [seats, setSeats] = useState(1);
  const [womenOnly, setWomenOnly] = useState(false);
  const reset = (p: RidePlanView) => {
    setDepart(p.departTime);
    setWithReturn(!!p.returnTime);
    setBack(p.returnTime);
    setSeats(p.seats);
    setWomenOnly(p.womenOnly);
  };
  useEffect(() => {
    if (plan) reset(plan);
  }, [plan]);

  if (!plan) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface, padding: 20, gap: 14 }}>
        <BackButton />
        {error ? <Notice tone="error">{errText(error, 'Could not load this ride.')}</Notice> : <Loading />}
      </SafeAreaView>
    );
  }

  const newReturn = withReturn ? back : null;
  const change: Omit<RidePlanEdit, 'notifyRiders'> = {
    ...(depart && depart !== plan.departTime ? { departTime: depart } : {}),
    ...(newReturn !== plan.returnTime && (newReturn || !withReturn) ? { returnTime: newReturn } : {}),
    ...(seats !== plan.seats ? { seats } : {}),
    ...(womenOnly !== plan.womenOnly ? { womenOnly } : {}),
  };
  const dirty = Object.keys(change).length > 0;
  const returnBad = withReturn && (!back || (!!depart && back <= depart));
  const timeMoved = change.departTime !== undefined || (change.returnTime !== undefined && change.returnTime !== null && plan.returnTime !== null);
  const returnRiders = plan.rides.filter((r) => r.leg === 'RETURN').reduce((n, r) => n + r.riders, 0);

  const send = async (notifyRiders: boolean) => {
    setBusy('save');
    setMsg(undefined);
    try {
      const r = await api<{ movedRides: number; cancelledReturns: number; ridesCreated: number; notified: number }>('PATCH', `/ride-plans/${plan.id}`, { ...change, notifyRiders });
      await reload();
      const parts = [
        r.movedRides && `${r.movedRides} ${r.movedRides === 1 ? 'ride' : 'rides'} moved to the new time`,
        r.notified && `${r.notified} ${r.notified === 1 ? 'rider' : 'riders'} told`,
        r.cancelledReturns && `${r.cancelledReturns} return ${r.cancelledReturns === 1 ? 'ride' : 'rides'} cancelled`,
        r.ridesCreated && `${r.ridesCreated} new ${r.ridesCreated === 1 ? 'ride' : 'rides'} added`,
      ].filter(Boolean);
      setMsg({ tone: 'ok', text: `Saved.${parts.length ? ` ${parts.join(', ')}.` : ''}` });
    } catch (e) {
      setMsg({ tone: 'error', text: errText(e) });
    } finally {
      setBusy(null);
    }
  };

  const save = () => {
    const removingReturn = change.returnTime === null && returnRiders > 0;
    if (timeMoved && plan.bookedRiders > 0) {
      // The pop-up the driver answers: tell the booked riders about the new time?
      Alert.alert(
        'Update your riders?',
        `${plan.bookedRiders} ${plan.bookedRiders === 1 ? 'rider has' : 'riders have'} booked these rides. Send them a notification with the new time?${removingReturn ? ' Riders on the return rides are told those rides are cancelled.' : ''}`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'No, just save', onPress: () => send(false) },
          { text: 'Yes, tell them', onPress: () => send(true) },
        ],
      );
      return;
    }
    if (removingReturn) {
      Alert.alert('Remove the return trip?', `${returnRiders} ${returnRiders === 1 ? 'rider is' : 'riders are'} booked on return rides. Those rides are cancelled and the riders are told.`, [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => send(false) },
      ]);
      return;
    }
    send(false);
  };

  const stop = () =>
    Alert.alert('Stop this ride?', 'Its upcoming rides are cancelled and booked riders are told.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: () => api('DELETE', `/ride-plans/${plan.id}`).then(reload, (e) => Alert.alert('Could not stop', errText(e))) },
    ]);

  const when = plan.oneOffDate ? dayDate(plan.oneOffDate).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : daysText(plan.daysOfWeek);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await reload(), setRefreshing(false))} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <BackButton />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={s.h1}>Your posted ride</Text>
            <Text style={s.small}>{when}</Text>
          </View>
          <Badge tone={plan.active ? 'lime' : 'neutral'}>{plan.active ? 'Live' : 'Stopped'}</Badge>
        </View>

        <Card style={{ gap: 6 }}>
          <Text style={[s.strong, { fontSize: 17 }]}>{plan.originLabel.split(',')[0]} → {plan.destinationLabel.split(',')[0]}</Text>
          <Text style={s.small}>
            Leaves {fmtClock(plan.departTime)}
            {plan.returnTime ? ` · back ${fmtClock(plan.returnTime)}` : ''} · {plan.seats} {plan.seats === 1 ? 'seat' : 'seats'}
            {plan.womenOnly ? ' · women only' : ''}
          </Text>
          <Text style={s.small}>{plan.vehicle.make} {plan.vehicle.model} · {plan.vehicle.plateNumber}</Text>
          <Text style={s.small}>{plan.bookedRiders ? `${plan.bookedRiders} ${plan.bookedRiders === 1 ? 'rider' : 'riders'} booked on upcoming rides` : 'Nobody has booked yet'}</Text>
        </Card>

        {plan.active ? (
          <Card style={{ gap: 14 }}>
            <Label>Change this ride</Label>
            <TimeField label="Leave at" value={depart} onChange={setDepart} />
            <SwitchRow label="Return trip" value={withReturn} onChange={setWithReturn} />
            {withReturn ? <TimeField label="Return at" pm value={back} onChange={setBack} error={withReturn && back && depart && back <= depart ? 'The return must be later than the time you leave.' : undefined} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View>
                <Text style={s.strong}>Seats to offer</Text>
                <Text style={s.small}>Up to {plan.vehicle.type === 'BIKE' ? 1 : plan.vehicle.seatCapacity} on this {plan.vehicle.type === 'BIKE' ? 'bike' : 'car'}</Text>
              </View>
              <Stepper label="Seats" value={seats} onChange={setSeats} min={1} max={plan.vehicle.type === 'BIKE' ? 1 : plan.vehicle.seatCapacity} />
            </View>
            {features.womenOnly !== false ? <SwitchRow label="Women riders only" value={womenOnly} onChange={setWomenOnly} /> : null}
            <Text style={s.small}>The route and days stay as posted. To change them, stop this ride and publish a new one.</Text>
            {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Undo" variant="ghost" style={{ flex: 1 }} disabled={!dirty || !!busy} onPress={() => (reset(plan), setMsg(undefined))} />
              <Button label="Save changes" style={{ flex: 1 }} loading={busy === 'save'} disabled={!dirty || returnBad || !depart} onPress={save} />
            </View>
          </Card>
        ) : null}

        <View style={{ gap: 8 }}>
          <Label>Upcoming rides</Label>
          {plan.rides.length === 0 ? <Text style={s.small}>{plan.active ? 'No rides in the next 14 days.' : 'This ride is stopped.'}</Text> : null}
          {plan.rides.map((r) => (
            <Card key={r.id} onPress={() => router.push({ pathname: '/ride/[rideId]', params: { rideId: r.id } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={s.strong}>{fmtDay(r.departAt)}</Text>
                <Text style={s.small}>{r.leg === 'OUT' ? 'Outbound' : 'Return'} · {r.seatsBooked} of {r.seatsTotal} seats booked</Text>
              </View>
              {r.riders ? <Badge tone="lime">{`${r.riders} booked`}</Badge> : null}
            </Card>
          ))}
        </View>

        {plan.active ? <Button label="Stop this ride" variant="ghost" onPress={stop} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
