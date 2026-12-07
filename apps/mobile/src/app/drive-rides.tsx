import { useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';
import { api, errText, RequestError } from '@/lib/api';
import { Alert } from '@/lib/dialog';
import { fmtClock, fmtWhen } from '@/lib/format';
import { useData } from '@/lib/hooks';
import type { DrivingRide } from '@/lib/types';
import { Icon } from '@/components/icons';
import { TimeField } from '@/components/time-field';
import { BackButton, Badge, Button, Card, Empty, Loading, Notice, s, Stepper } from '@/components/ui';

/** "HH:MM" of a ride's departure, in phone time (the company's time on a phone in India). */
const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * The driver's upcoming rides (opened from the Drive page). Each ride can be changed on its own: a new leave time the
 * same day, or more / fewer seats. When the time changes and riders are booked, the driver is asked whether to tell them.
 */
export default function DriveRides() {
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<DrivingRide | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string }>();
  const { data, reload, error } = useData(() => api<DrivingRide[]>('GET', '/rides/driving'), [], 20_000);
  const rides = (data ?? []).filter((r) => ['SCHEDULED', 'FULL', 'IN_PROGRESS'].includes(r.status)).sort((a, b) => a.departAt.localeCompare(b.departAt));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 48 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await reload(), setRefreshing(false))} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <BackButton />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={s.h1}>Upcoming rides</Text>
            <Text style={s.small}>Tap Change to move one ride or change its seats.</Text>
          </View>
        </View>
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        {error && !data ? <Notice tone="error">{errText(error)}</Notice> : null}
        {!data && !error ? <Loading /> : null}
        {data && rides.length === 0 ? (
          <>
            <Empty title="No upcoming rides">Publish a ride and colleagues on your route can request a seat.</Empty>
            <Button label="Publish a ride" variant="lime" onPress={() => router.push('/publish')} />
          </>
        ) : null}

        {rides.map((r) => {
          const live = r.status === 'IN_PROGRESS';
          return (
            <Card key={r.id} style={{ gap: 10 }}>
              <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/ride/[rideId]', params: { rideId: r.id } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="car" size={20} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.strong}>{fmtWhen(r.departAt)}</Text>
                  <Text numberOfLines={1} style={s.small}>{r.originLabel.split(',')[0]} → {r.destinationLabel.split(',')[0]}</Text>
                </View>
                <Icon name="next" size={20} color={colors.muted} />
              </Pressable>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <Badge tone={r.seatsBooked ? 'success' : 'neutral'}>{`${r.seatsBooked}/${r.seatsTotal} booked`}</Badge>
                {r.pendingRequests ? <Badge tone="lime">{`${r.pendingRequests} new ${r.pendingRequests === 1 ? 'request' : 'requests'}`}</Badge> : null}
                {live ? <Badge tone="warning">under way</Badge> : r.status === 'FULL' ? <Badge tone="ink">full</Badge> : null}
              </View>
              {!live ? <Button small variant="soft" label="Change" onPress={() => (setMsg(undefined), setEditing(r))} /> : null}
            </Card>
          );
        })}
      </ScrollView>

      {editing ? (
        <EditRide
          ride={editing}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            setMsg({ tone: 'ok', text });
            reload();
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

/** Bottom sheet to change one ride: leave time (same day) and seats. Asks before telling booked riders about a new time. */
function EditRide({ ride, onClose, onSaved }: { ride: DrivingRide; onClose: () => void; onSaved: (text: string) => void }) {
  const [time, setTime] = useState<string | null>(hhmm(ride.departAt));
  const [seats, setSeats] = useState(ride.seatsTotal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const timeChanged = !!time && time !== hhmm(ride.departAt);
  const seatsChanged = seats !== ride.seatsTotal;

  const send = async (notifyRiders: boolean) => {
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      const r = await api<{ moved: boolean; notified: number }>('PATCH', `/rides/${ride.id}`, { ...(timeChanged ? { departTime: time } : {}), ...(seatsChanged ? { seats } : {}), notifyRiders });
      onSaved(r.notified ? `Ride changed. ${r.notified} ${r.notified === 1 ? 'rider was' : 'riders were'} told.` : 'Ride changed.');
    } catch (e) {
      if (e instanceof RequestError && e.fields) setFields(e.fields);
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    // A new time with riders booked: ask whether to tell them (like the posted-ride editor).
    if (timeChanged && ride.seatsBooked > 0) {
      Alert.alert(
        'Tell your riders?',
        `${ride.seatsBooked} ${ride.seatsBooked === 1 ? 'rider is' : 'riders are'} booked on this ride. Send them a notification that it now leaves at ${fmtClock(time!)}?`,
        [
          { text: 'No', style: 'cancel', onPress: () => send(false) },
          { text: 'Yes, notify', onPress: () => send(true) },
        ],
      );
      return;
    }
    send(false);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(11,20,38,0.45)' }} />
      <View style={{ backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 36, gap: 14 }}>
        <View>
          <Text style={s.h2}>Change this ride</Text>
          <Text style={s.small}>{fmtWhen(ride.departAt)} · {ride.originLabel.split(',')[0]} → {ride.destinationLabel.split(',')[0]}</Text>
        </View>
        <TimeField label="Leave at (same day)" value={time} onChange={setTime} error={fields.departTime} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={s.strong}>Seats to offer</Text>
            <Text style={s.small}>{ride.seatsBooked ? `${ride.seatsBooked} already booked` : 'Nobody booked yet'}</Text>
          </View>
          <Stepper label="Seats" value={seats} onChange={setSeats} min={Math.max(1, ride.seatsBooked)} max={6} />
        </View>
        {fields.seats ? <Text style={[s.small, { color: colors.danger }]}>{fields.seats}</Text> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Text style={s.small}>Only this ride changes. To change every ride of a repeating plan, edit the posted ride instead.</Text>
        <Button label="Save changes" loading={busy} disabled={!timeChanged && !seatsChanged} onPress={save} />
        <Button variant="ghost" label="Cancel" onPress={onClose} />
      </View>
    </Modal>
  );
}
