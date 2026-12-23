import { useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, ScrollView, Text, View } from 'react-native';
import { Alert } from '@/lib/dialog';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ONE_OFF_DAYS_AHEAD, type Place, type RoutePreview, type SavedPlace } from '@rydo/shared';
import { colors } from '@/lib/theme';
import { api, errText } from '@/lib/api';
import { dayDate, fmtKm, fmtMin, isoDay } from '@/lib/format';
import { commuteEnds, getOffices, getPlaces } from '@/lib/places';
import { useSession } from '@/lib/session';
import type { DriverProfile, Office } from '@/lib/types';
import { buildSaved, type Saved } from '@/components/place-picker';
import { PlaceInput, PlaceSuggestions } from '@/components/place-search';
import { DateTimeField, TimeField } from '@/components/time-field';
import { BackButton, Button, Chip, Label, Notice, s, Stepper, Switch } from '@/components/ui';

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** Prototype screen 12: publish a one-off or repeating ride. */
export default function Publish() {
  const { features } = useSession();
  const [profile, setProfile] = useState<DriverProfile | null>(null);
  const [offices, setOffices] = useState<Office[]>([]);
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  // The place field being typed into; its suggestions show on this screen in place of the form.
  const [active, setActive] = useState<'origin' | 'destination' | null>(null);
  const [query, setQuery] = useState('');
  const [dropTop, setDropTop] = useState(0); // bottom of the route card, where the dropdown opens
  const closeSearch = () => (setActive(null), setQuery(''), Keyboard.dismiss());
  // Times are chosen in the time picker; nothing is suggested. null = not chosen yet.
  const [depart, setDepart] = useState<string | null>(null);
  const [withReturn, setWithReturn] = useState(false); // off until the driver switches on a return trip
  const [back, setBack] = useState<string | null>(null);
  const returnBeforeLeave = withReturn && !!depart && !!back && back <= depart;
  const timesOk = !!depart && (!withReturn || (!!back && !returnBeforeLeave));
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [seats, setSeats] = useState(3);
  // One ride on a date picked in the calendar, or a weekly repeat on the days ticked. Nothing is pre-picked.
  const [when, setWhen] = useState<'date' | 'weekly'>('date');
  const [date, setDate] = useState<string | null>(null);
  const [days, setDays] = useState<number[]>([]);
  const [womenOnly, setWomenOnly] = useState(false);
  const [preview, setPreview] = useState<RoutePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    api<DriverProfile | null>('GET', '/driver/profile').then((p) => {
      setProfile(p);
      const v = p?.vehicles.find((x) => x.isDefault) ?? p?.vehicles[0];
      if (v) {
        setVehicleId(v.id);
        setSeats(Math.min(3, v.type === 'BIKE' ? 1 : v.seatCapacity));
      }
    }, () => undefined);
    Promise.all([getOffices().catch(() => [] as Office[]), getPlaces().catch(() => [] as SavedPlace[])]).then(([o, mine]) => {
      setOffices(o);
      setPlaces(mine);
      // Default home → default office (the usual morning ride).
      const ends = commuteEnds(mine, o);
      if (ends.home) setOrigin((cur) => cur ?? ends.home);
      if (ends.office) setDestination((cur) => cur ?? ends.office);
    });
  }, []);

  useEffect(() => {
    setPreview(null);
    if (!origin || !destination) return;
    const q = `fromLat=${origin.lat}&fromLng=${origin.lng}&toLat=${destination.lat}&toLng=${destination.lng}`;
    api<RoutePreview>('GET', `/maps/route?${q}`).then(setPreview, () => undefined);
  }, [origin, destination]);

  const vehicle = profile?.vehicles.find((v) => v.id === vehicleId);
  const maxSeats = vehicle ? (vehicle.type === 'BIKE' ? 1 : vehicle.seatCapacity) : 4;
  const saved: Saved[] = useMemo(() => buildSaved(places, offices), [places, offices]);
  const dayText =
    when === 'date'
      ? date
        ? dayDate(date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
        : 'pick a date'
      : days.join() === '1,2,3,4,5'
        ? 'Mon–Fri'
        : days.length
          ? days.map((d) => DAYS[d - 1]).join(' ')
          : 'pick days';
  const whenOk = when === 'date' ? !!date : days.length > 0;
  // A ride today cannot leave in the past.
  const leftAlready = when === 'date' && date === isoDay(0) && !!depart && depart <= new Date().toTimeString().slice(0, 5);

  async function publish() {
    if (!origin || !destination || !vehicleId) return;
    setBusy(true);
    setError(undefined);
    try {
      await api('POST', '/ride-plans', { vehicleId, origin, destination, departTime: depart, returnTime: withReturn ? back : undefined, ...(when === 'date' ? { oneOffDate: date, daysOfWeek: [] } : { daysOfWeek: days }), seats, womenOnly });
      Alert.alert('Ride published', 'Colleagues on your route can request seats now. You will get a pop-up for each request.');
      router.back();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  const placeRow = (which: 'origin' | 'destination', p: Place | null) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={which === 'origin' ? { width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: colors.lime } : { width: 15, height: 15, borderRadius: 3, backgroundColor: colors.lime }} />
      <View style={{ flex: 1 }}>
        <PlaceInput
          tone="panel"
          value={p}
          placeholder={which === 'origin' ? 'Where do you start?' : 'Where are you going?'}
          active={active === which}
          query={query}
          onFocus={() => (setActive(which), setQuery(''))}
          onQuery={setQuery}
          onCancel={closeSearch}
        />
      </View>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }}>
      <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 8 }}>
        <BackButton />
        <Text accessibilityRole="header" style={s.h1}>Publish a ride</Text>
      </View>
      {/* The route card stays at the top; while a place is typed into, the suggestions drop down over the form. */}
      <View onLayout={(e) => setDropTop(e.nativeEvent.layout.y + e.nativeEvent.layout.height + 6)} style={{ paddingHorizontal: 20, paddingBottom: 14 }}>
      <View style={{ backgroundColor: colors.panel, borderRadius: 22, padding: 18, gap: 10 }}>
        {placeRow('origin', origin)}
        {placeRow('destination', destination)}
        <Text style={{ color: colors.panelMuted, fontSize: 14 }}>{preview ? `${fmtKm(preview.distanceMeters)} · about ${fmtMin(preview.durationSeconds)} · riders on this route get matched` : 'Type a place to change it'}</Text>
      </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 130, gap: 22 }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 12 }}>
          <Label>When</Label>
          <View accessibilityRole="tablist" style={{ flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: colors.surface2 }}>
            {(['date', 'weekly'] as const).map((k) => (
              <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: when === k }} onPress={() => setWhen(k)} style={[{ flex: 1, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, when === k && { backgroundColor: colors.white, ...s.lift }]}>
                <Text style={{ fontSize: 15, fontWeight: when === k ? '800' : '600', color: when === k ? colors.ink : colors.muted }}>{k === 'date' ? 'One date' : 'Every week'}</Text>
              </Pressable>
            ))}
          </View>
          {when === 'date' ? (
            <DateTimeField
              label="Date & leave time"
              date={date}
              time={depart}
              min={isoDay(0)}
              max={isoDay(ONE_OFF_DAYS_AHEAD)}
              onChange={(dt, t) => {
                setDate(dt);
                setDepart(t);
              }}
              error={leftAlready ? 'That time has already passed today.' : undefined}
            />
          ) : null}
        </View>
        {when === 'weekly' ? (
          <View style={{ gap: 12 }}>
            <Label>Repeat every week on</Label>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {DAYS.map((d, i) => {
                const n = i + 1;
                const on = days.includes(n);
                return (
                  <Pressable key={d} accessibilityRole="checkbox" accessibilityLabel={d} accessibilityState={{ checked: on }} onPress={() => setDays((x) => (on ? x.filter((y) => y !== n) : [...x, n].sort()))} style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.lime : colors.white, borderWidth: 1.5, borderColor: on ? colors.lime : colors.lineStrong }}>
                    <Text style={{ fontWeight: '800', color: on ? colors.onLime : colors.ink }}>{d}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {when === 'weekly' ? (
          <View style={{ gap: 12 }}>
            <TimeField label="Leave at" value={depart} onChange={setDepart} />
          </View>
        ) : null}

        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={s.strong}>Return trip in the evening</Text>
            <Switch label="Return trip in the evening" value={withReturn} onChange={setWithReturn} />
          </View>
          {withReturn && <TimeField label="Return at" pm value={back} onChange={setBack} error={returnBeforeLeave ? 'The return must be later than the time you leave.' : undefined} />}
        </View>

        <View style={{ gap: 12 }}>
          <Label>Vehicle</Label>
          {!profile?.vehicles.length ? <Notice tone="info">Add your vehicle on the RYDO web app first (Drive page).</Notice> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {profile?.vehicles.map((v) => (
              <Pressable
                key={v.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: v.id === vehicleId }}
                onPress={() => {
                  setVehicleId(v.id);
                  setSeats((n) => Math.min(n, v.type === 'BIKE' ? 1 : v.seatCapacity));
                }}
                style={{ flexBasis: '47%', flexGrow: 1, borderRadius: 18, padding: 14, gap: 4, borderWidth: 2, borderColor: v.id === vehicleId ? colors.ink : colors.line }}
              >
                <Text style={s.strong}>{v.make} {v.model}</Text>
                <Text style={s.small}>{v.type === 'BIKE' ? 'Bike' : `${v.color}${v.hasAc ? ' · AC' : ''}`} · {v.plateNumber}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={s.strong}>Seats to offer</Text>
            <Text style={s.small}>Up to {maxSeats} on this {vehicle?.type === 'BIKE' ? 'bike' : 'car'}</Text>
          </View>
          <Stepper label="Seats" value={seats} onChange={setSeats} min={1} max={maxSeats} />
        </View>


        {features.womenOnly !== false && (
          <View style={{ gap: 12 }}>
            <Label>Ride preferences</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Chip tone="lime" label="Women riders only" selected={womenOnly} onPress={() => setWomenOnly(!womenOnly)} />
            </View>
          </View>
        )}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </ScrollView>

      {!active ? (
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 30, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line }}>
        <Button label={`Publish · ${seats} seat${seats > 1 ? 's' : ''}, ${dayText}`} loading={busy} disabled={!origin || !destination || !vehicleId || !whenOk || !timesOk || leftAlready} onPress={publish} />
      </View>
      ) : null}

      {active ? (
        <>
          {/* Tapping outside the dropdown closes it. */}
          <Pressable accessibilityLabel="Close place search" onPress={closeSearch} style={{ position: 'absolute', top: dropTop - 6, left: 0, right: 0, bottom: 0, zIndex: 40, backgroundColor: 'rgba(0,0,0,0.12)' }} />
          <PlaceSuggestions
            top={dropTop}
            query={query}
            saved={saved}
            title={active === 'origin' ? 'Start' : 'Destination'}
            onPick={(p) => {
              if (active === 'origin') setOrigin(p);
              else setDestination(p);
              closeSearch();
            }}
          />
        </>
      ) : null}
      </View>
    </SafeAreaView>
  );
}
