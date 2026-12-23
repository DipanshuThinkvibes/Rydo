import { useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Alert } from '@/lib/dialog';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COMMUTE_DAYS_AHEAD, type CommuteDayView, type LegState, type SavedPlace } from '@rydo/shared';
import { colors } from '@/lib/theme';
import { api, errText } from '@/lib/api';
import { dayDate, dayNum, fmtClock, isoDay, isoDow, shortName, weekdayShort } from '@/lib/format';
import { useData } from '@/lib/hooks';
import { getOffices, getPlaces } from '@/lib/places';
import type { Office } from '@/lib/types';
import { Calendar, type DayMark } from '@/components/calendar';
import { Icon } from '@/components/icons';
import { SavedPlaces } from '@/components/saved-places';
import { AccountButton } from '@/components/account-button';
import { TabBar } from '@/components/tab-bar';
import { Button, Loading, Notice, s, Switch } from '@/components/ui';
import { TimeField } from '@/components/time-field';

type Status = 'OFFICE' | 'WFH' | 'LEAVE';
/** The choices for a day, in plain words. OFFICE = "book my rides". (WFH is not offered in the app; such a day shows as not booked.) */
const CHOICES: { status: Status; label: string }[] = [
  { status: 'OFFICE', label: 'Book ride' },
  { status: 'LEAVE', label: 'Leave' },
];
type DaySave = { date: string; status: Status; autoBook: boolean; toOfficeTime: string | null; toHomeTime: string | null };

interface Data {
  week: CommuteDayView[];
  places: SavedPlace[];
  offices: Office[];
}

/** First day of the month a date is in (YYYY-MM-DD). */
const monthOf = (iso: string) => `${iso.slice(0, 8)}01`;

/** Prototype screen 13: My commute. A month calendar: book rides for one day or a date range, mark leave days, auto-booked rides. */
export default function Commute() {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string; at?: string }>();
  const [picking, setPicking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  /** Usual times chosen here before any office day exists (undefined = take them from the saved days). */
  const [usualTimes, setUsualTimes] = useState<{ toOffice?: string | null; toHome?: string | null }>();
  const today = isoDay(0);
  // The month shown on the calendar (first day), and the day tapped in it.
  const [month, setMonth] = useState(() => monthOf(today));
  const [selected, setSelected] = useState<string | null>(null);
  // Date range mode: tap the first day, then the last day, then Book rides for every day in between.
  const [mode, setMode] = useState<'day' | 'range'>('day');
  const [range, setRange] = useState<{ from: string; to: string | null } | null>(null);
  const { data, reload } = useData<Data>(async () => {
    // Load the month shown, from today on (past days cannot be planned).
    const from = month < today ? today : month;
    const end = new Date(dayDate(month).getFullYear(), dayDate(month).getMonth() + 1, 0, 12).getDate();
    const count = end - Number(from.slice(8)) + 1;
    const [week, places, offices] = await Promise.all([
      api<CommuteDayView[]>('GET', `/me/commute?from=${from}&days=${count}`),
      getPlaces().catch(() => [] as SavedPlace[]),
      getOffices().catch(() => [] as Office[]),
    ]);
    return { week, places, offices };
  }, [month]);

  if (!data) return <Loading />;

  // The home pickup is the default home address (set on Home → To home, or here); the API uses the same one.
  const homes = data.places.filter((p) => p.label === 'HOME');
  const home = homes.find((p) => p.isDefault) ?? homes[0] ?? null;

  // Every day of the month shown, from today on.
  const days = data.week;
  // Usual times: what the person set on their office days (nothing is assumed). Used for new "Book ride" days.
  const usual = data.week.find((d) => d.status === 'OFFICE' && (d.toOfficeTime || d.toHomeTime));
  const toOffice = usualTimes?.toOffice !== undefined ? usualTimes.toOffice : (usual?.toOfficeTime ?? null);
  const toHome = usualTimes?.toHome !== undefined ? usualTimes.toHome : (usual?.toHomeTime ?? null);
  const officeDays = days.filter((d) => d.status === 'OFFICE').length;
  const autoOn = days.some((d) => d.planned) ? days.filter((d) => d.status === 'OFFICE').every((d) => d.autoBook) : true;
  const monthName = dayDate(month).toLocaleDateString('en-IN', { month: 'long' });
  // The tapped day, or the first working day of the month.
  const day = days.find((d) => d.date === selected) ?? days.find((d) => isoDow(d.date) <= 5) ?? days[0];
  // Calendar colours: Book ride (lime), Leave (amber); a dot when a ride is booked or asked.
  const marks: Record<string, DayMark> = {};
  for (const d of days) {
    const ride = [d.toOffice, d.toHome].some((l) => l.state === 'BOOKED' || l.state === 'REQUESTED');
    if (d.status === 'OFFICE') marks[d.date] = { bg: colors.lime, fg: colors.onLime, dot: ride ? colors.onLime : undefined, label: ride ? 'office day, ride booked' : 'office day' };
    else if (d.status === 'LEAVE') marks[d.date] = { bg: colors.warningBg, fg: colors.warningText, label: 'on leave' };
  }

  async function act<T>(key: string, fn: () => Promise<T>, ok?: (r: T) => string) {
    setBusy(key);
    setMsg(undefined);
    try {
      const r = await fn();
      if (ok) setMsg({ tone: 'ok', text: ok(r), at: key });
      return r;
    } catch (e) {
      setMsg({ tone: 'error', text: errText(e), at: key });
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  const save = (list: DaySave[], ok?: string) =>
    act('save', () =>
      api<CommuteDayView[]>('PUT', '/me/commute', {
        days: list.map((d) => ({ ...d, toOfficeTime: d.status === 'OFFICE' ? d.toOfficeTime : null, toHomeTime: d.status === 'OFFICE' ? d.toHomeTime : null })),
      }),
      ok ? () => ok : undefined,
    ).then((w) => w && reload());

  // A day: "Book ride" takes the usual times (or keeps its own); Leave needs no rides.
  const choose = (d: CommuteDayView, status: Status) =>
    save([{ date: d.date, status, autoBook: d.autoBook ?? true, toOfficeTime: d.status === 'OFFICE' ? d.toOfficeTime : toOffice, toHomeTime: d.status === 'OFFICE' ? d.toHomeTime : toHome }]);
  const setDayTimes = (d: CommuteDayView, t: { toOfficeTime?: string | null; toHomeTime?: string | null }) =>
    save([{ date: d.date, status: 'OFFICE', autoBook: d.autoBook ?? true, toOfficeTime: t.toOfficeTime !== undefined ? t.toOfficeTime : d.toOfficeTime, toHomeTime: t.toHomeTime !== undefined ? t.toHomeTime : d.toHomeTime }]);
  // Changing the usual times updates every office day shown.
  const setUsual = (t: { toOffice?: string | null; toHome?: string | null }) => {
    setUsualTimes((x) => ({ ...x, ...t }));
    const office = days.filter((d) => d.status === 'OFFICE');
    if (!office.length) return;
    save(
      office.map((d) => ({ date: d.date, status: 'OFFICE' as const, autoBook: d.autoBook, toOfficeTime: t.toOffice !== undefined ? t.toOffice : d.toOfficeTime, toHomeTime: t.toHome !== undefined ? t.toHome : d.toHomeTime })),
      `Updated ${office.length} office ${office.length === 1 ? 'day' : 'days'} in ${monthName}.`,
    );
  };
  const setAuto = (on: boolean) => {
    const planned = days.filter((d) => d.status);
    if (!planned.length) return setMsg({ tone: 'error', text: 'First choose your office days in step 2.', at: 'plan' });
    save(planned.map((d) => ({ date: d.date, status: d.status as Status, autoBook: on, toOfficeTime: d.toOfficeTime, toHomeTime: d.toHomeTime })));
  };
  // Every date from the first to the last day of the range (phone time).
  const rangeDates = (r: { from: string; to: string | null } | null) => {
    if (!r) return [] as string[];
    const out: string[] = [];
    for (let i = 0; ; i++) {
      const iso = isoDay(i, dayDate(r.from));
      if (iso > (r.to ?? r.from)) break;
      out.push(iso);
    }
    return out;
  };
  const picked = rangeDates(range);
  const tapRange = (iso: string) =>
    setRange((r) => (!r || r.to || iso < r.from ? { from: iso, to: null } : { from: r.from, to: iso }));
  // Book every day of the range with the usual times. Days already marked Leave stay on leave.
  const bookRange = async () => {
    if (!toOffice && !toHome) return setMsg({ tone: 'error', text: 'Set your usual times in step 1 first, so RYDO knows when to look for rides.', at: 'range' });
    const dates = rangeDates(range);
    const r = await act('range', async () => {
      let booked = 0;
      let leave = 0;
      for (let i = 0; i < dates.length; i += 31) {
        const chunk = dates.slice(i, i + 31);
        const now = await api<CommuteDayView[]>('GET', `/me/commute?from=${chunk[0]}&days=${chunk.length}`);
        const onLeave = new Set(now.filter((d) => d.status === 'LEAVE').map((d) => d.date));
        const book = chunk.filter((d) => !onLeave.has(d));
        leave += chunk.length - book.length;
        booked += book.length;
        if (book.length) await api('PUT', '/me/commute', { days: book.map((date) => ({ date, status: 'OFFICE', autoBook: autoOn, toOfficeTime: toOffice, toHomeTime: toHome })) });
      }
      return { booked, leave };
    });
    if (!r) return;
    setMsg({ tone: 'ok', text: `Rides booked for ${r.booked} ${r.booked === 1 ? 'day' : 'days'}${r.leave ? `; ${r.leave} leave ${r.leave === 1 ? 'day' : 'days'} kept` : ''}. Tap a day to mark it as leave.`, at: 'range' });
    setMode('day');
    setSelected(range?.from ?? null);
    setRange(null);
    reload();
  };
  const rangeText = range ? `${dayDate(range.from).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}${range.to ? ` – ${dayDate(range.to).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}` : '';

  const step1 = !!home && !!(toOffice || toHome);
  const needTimes = days.some((d) => d.status === 'OFFICE' && !d.toOfficeTime && !d.toHomeTime);
  const plan = () =>
    act('plan', () => api<{ requested: number; booked: number; waitlisted: number }>('POST', '/me/commute/plan'), (r) => {
      const parts = [r.booked && `${r.booked} booked`, r.requested && `${r.requested} requested`, r.waitlisted && `${r.waitlisted} on the waitlist`].filter(Boolean);
      return parts.length ? `Done: ${parts.join(', ')}.` : 'Every office day already has a ride or a waitlist place.';
    }).then(reload);


  return (
    <View style={{ flex: 1, backgroundColor: colors.white }}>
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await reload(), setRefreshing(false))} />}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text accessibilityRole="header" style={s.h1}>My week</Text>
              <Text style={s.small}>Get rides to office in 3 easy steps</Text>
            </View>
            <AccountButton />
          </View>

          {/* 1 · where from and when */}
          <Step n={1} done={step1} title="Your pickup and times" hint="Where RYDO picks you up, and when you usually travel.">
            {!home ? (
              <View style={{ gap: 8 }}>
                <Text style={s.small}>Add your home so drivers know where to pick you up. Only ride matching uses it.</Text>
                <Button small label="Set home address" onPress={() => setPicking(true)} />
              </View>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={`Home pickup: ${home.name}. Change`} onPress={() => setPicking(true)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 })}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="house" size={18} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[s.small, { fontWeight: '800' }]}>Pickup from home</Text>
                  <Text style={s.strong} numberOfLines={1}>{home.name}</Text>
                </View>
                <Text style={{ fontWeight: '800', color: colors.ink }}>Change</Text>
              </Pressable>
            )}
            <TimeField label="I leave home around" value={toOffice} onChange={(t) => setUsual({ toOffice: t })} />
            <TimeField label="I leave office around" pm clearable placeholder="No ride home" value={toHome} onChange={(t) => setUsual({ toHome: t })} />
          </Step>

          {/* 2 · which days */}
          <Step n={2} done={officeDays > 0} title="Choose your office days" hint={`Book one day, or a whole date range at once. Up to ${COMMUTE_DAYS_AHEAD} days ahead.`}>
            <View accessibilityRole="tablist" style={{ flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: colors.surface2 }}>
              {([
                { k: 'day', l: 'One day' },
                { k: 'range', l: 'Date range' },
              ] as const).map((o) => (
                <Pressable key={o.k} accessibilityRole="tab" accessibilityState={{ selected: mode === o.k }} onPress={() => (setMode(o.k), setRange(null))} style={[{ flex: 1, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, mode === o.k && { backgroundColor: colors.white, ...s.lift }]}>
                  <Text style={{ fontSize: 15, fontWeight: mode === o.k ? '800' : '600', color: mode === o.k ? colors.ink : colors.muted }}>{o.l}</Text>
                </Pressable>
              ))}
            </View>
            {/* What to do next, in one line */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, backgroundColor: colors.surface }}>
              <Icon name="sparkle" size={16} />
              <Text style={[s.small, { flex: 1, color: colors.ink }]}>
                {mode === 'day'
                  ? 'Tap a day, then choose Book ride or Leave.'
                  : !range
                    ? 'Tap the first day you need rides.'
                    : !range.to
                      ? 'Now tap the last day. Every day in between gets rides, weekends too.'
                      : 'All set. Tap Book rides below.'}
              </Text>
            </View>
            <Calendar
              value={mode === 'day' ? (day?.date ?? null) : null}
              onChange={mode === 'day' ? setSelected : tapRange}
              min={today}
              max={isoDay(COMMUTE_DAYS_AHEAD - 1)}
              marks={mode === 'day' ? marks : { ...marks, ...Object.fromEntries(picked.map((d) => [d, { bg: colors.ink, fg: colors.white, label: 'in the range' }])) }}
              onMonth={(first) => {
                setMonth(first);
                setSelected(null);
              }}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
              {[
                { bg: colors.lime, text: 'Office day' },
                { bg: colors.warningBg, text: 'Leave' },
              ].map((k) => (
                <View key={k.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: k.bg, borderWidth: 1, borderColor: colors.line }} />
                  <Text style={s.small}>{k.text}</Text>
                </View>
              ))}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.ink }} />
                <Text style={s.small}>Ride booked</Text>
              </View>
              <Text style={s.small}>{officeDays} office {officeDays === 1 ? 'day' : 'days'} in {monthName}</Text>
            </View>
            {mode === 'range' ? (
              range ? (
                <View style={{ gap: 10, padding: 14, borderRadius: 16, borderWidth: 1.5, borderColor: colors.ink }}>
                  <Text style={s.strong}>{rangeText}{range.to ? ` · ${picked.length} ${picked.length === 1 ? 'day' : 'days'}` : ''}</Text>
                  <Text style={s.small}>
                    {toOffice || toHome ? `Rides around ${[toOffice && `${fmtClock(toOffice)} to office`, toHome && `${fmtClock(toHome)} home`].filter(Boolean).join(' and ')}. Days already on leave stay on leave.` : 'Set your usual times in step 1 first.'}
                  </Text>
                  <Button label={range.to ? `Book rides for ${picked.length} ${picked.length === 1 ? 'day' : 'days'}` : 'Tap the last day'} variant="lime" loading={busy === 'range'} disabled={!range.to || (!toOffice && !toHome) || busy !== null} onPress={bookRange} />
                  <Button small variant="ghost" label="Start again" onPress={() => setRange(null)} />
                </View>
              ) : null
            ) : day ? (
              <DayCard key={day.date} d={day} busy={busy === 'save'} onChoose={(st) => choose(day, st)} onTimes={(t) => setDayTimes(day, t)} />
            ) : null}
            {msg && msg.at !== 'plan' ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
          </Step>

          {/* 3 · rides */}
          <Step n={3} done={false} title="Get your rides" hint="RYDO matches you with a colleague driving your way on each office day.">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.strong}>Book automatically</Text>
                <Text style={s.small}>RYDO books your best match a day or two before each office day. You can still change any day.</Text>
              </View>
              <Switch label="Book automatically" value={autoOn} disabled={busy !== null} onChange={setAuto} />
            </View>
            <Button label="Find rides now (next 7 days)" variant="lime" loading={busy === 'plan'} disabled={!home || officeDays === 0 || needTimes} onPress={plan} />
            {!home || officeDays === 0 || needTimes ? (
              <Text style={s.small}>{!home ? 'Add your home in step 1 first.' : officeDays === 0 ? 'Choose at least one office day in step 2 first.' : 'Some office days have no time yet. Set your times in step 1.'}</Text>
            ) : null}
            {msg && msg.at === 'plan' ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
          </Step>

        </ScrollView>
      </SafeAreaView>
      <TabBar active="commute" />

      {/* Home addresses: the default one is the pickup point. Same list as Home → To home. */}
      <Modal visible={picking} transparent animationType="slide" onRequestClose={() => setPicking(false)}>
        <Pressable accessibilityLabel="Close" onPress={() => setPicking(false)} style={{ flex: 1, backgroundColor: 'rgba(11,20,38,0.45)' }} />
        <View style={{ maxHeight: '80%', backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 36, gap: 12 }}>
          <Text style={s.h2}>Home pickup point</Text>
          <Text style={s.small}>Your default home address is used. Tap another one to make it the default, or add a new one.</Text>
          <ScrollView keyboardShouldPersistTaps="handled">
            <SavedPlaces
              kind="HOME"
              places={data.places}
              offices={data.offices}
              selectedId={home?.id ?? null}
              onChange={reload}
              onSelect={async (p) => {
                try {
                  if (!p.isDefault) await api('POST', `/me/places/${p.id}/default`);
                  await reload();
                  setPicking(false);
                } catch (e) {
                  Alert.alert('Could not save home', errText(e));
                }
              }}
            />
          </ScrollView>
          <Button variant="ghost" label="Done" onPress={() => setPicking(false)} />
        </View>
      </Modal>
    </View>
  );
}

function legText(leg: LegState) {
  if (leg.state === 'BOOKED') return { who: shortName(leg.driverName), tag: 'booked' };
  if (leg.state === 'REQUESTED') return { who: shortName(leg.driverName), tag: 'requested' };
  if (leg.state === 'WAITLISTED') return { who: null, tag: 'waitlist' };
  return { who: null, tag: 'none' };
}

function DayCard({ d, onChoose, onTimes, busy }: { d: CommuteDayView; onChoose: (s: Status) => void; onTimes: (t: { toOfficeTime?: string | null; toHomeTime?: string | null }) => void; busy: boolean }) {
  const [editing, setEditing] = useState(false);
  const status = d.status;
  const a = legText(d.toOffice);
  const b = legText(d.toHome);
  const booked = a.tag === 'booked' && (b.tag === 'booked' || !d.toHomeTime);
  const noTimes = status === 'OFFICE' && !d.toOfficeTime && !d.toHomeTime;

  const line = (time: string | null, where: string, leg: ReturnType<typeof legText>) =>
    time ? (
      <Text style={{ fontSize: 15, color: colors.muted }}>
        <Text style={{ color: colors.ink, fontWeight: '800' }}>{fmtClock(time)}</Text> {where}
        {leg.who ? (
          <>
            {' '}with <Text style={{ color: colors.ink, fontWeight: '800' }}>{leg.who}</Text>
            {leg.tag === 'requested' ? ' (asked)' : ''}
          </>
        ) : leg.tag === 'waitlist' ? ' · on the waitlist' : ' · not booked yet'}
      </Text>
    ) : null;

  return (
    <View style={{ gap: 12, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ alignItems: 'center', width: 40 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>{weekdayShort(d.date)}</Text>
          <Text style={{ fontSize: 22, fontWeight: '800', color: colors.ink }}>{dayNum(d.date)}</Text>
        </View>
        <View accessibilityRole="radiogroup" accessibilityLabel={`${weekdayShort(d.date)} ${dayNum(d.date)}`} style={{ flex: 1, flexDirection: 'row', padding: 4, borderRadius: 14, backgroundColor: colors.surface2 }}>
          {CHOICES.map((c) => {
            const on = status === c.status;
            return (
              <Pressable key={c.status} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: busy }} disabled={busy} onPress={() => !on && onChoose(c.status)} style={[{ flex: 1, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }, on && { backgroundColor: c.status === 'OFFICE' ? colors.lime : colors.white, ...s.lift }]}>
                <Text style={{ fontSize: 14, fontWeight: on ? '800' : '600', color: on ? (c.status === 'OFFICE' ? colors.onLime : colors.ink) : colors.muted }}>{c.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {status === 'OFFICE' ? (
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 12, fontWeight: '800', letterSpacing: 0.5, color: booked ? colors.successText : colors.warningText }}>
              {noTimes ? 'CHOOSE A TIME' : booked ? (d.autoBook ? 'AUTO-BOOKED' : 'BOOKED') : a.tag === 'requested' || b.tag === 'requested' ? 'ASKED DRIVERS' : d.autoBook ? 'WILL AUTO-BOOK' : 'NOT BOOKED'}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => setEditing((x) => !x)} hitSlop={8}>
              <Text style={{ fontWeight: '800', color: colors.ink, textDecorationLine: 'underline' }}>{editing ? 'Done' : 'Change times'}</Text>
            </Pressable>
          </View>
          {line(d.toOfficeTime, 'to office', a)}
          {line(d.toHomeTime, 'home', b)}
          {noTimes && !editing ? <Text style={{ fontSize: 15, color: colors.warningText }}>No time yet. Tap Change times, or set your usual times above.</Text> : null}
          {editing ? (
            <View style={{ gap: 10, marginTop: 4 }}>
              <TimeField label="Leave home around (to office)" clearable placeholder="No ride to office" value={d.toOfficeTime} onChange={(t) => onTimes({ toOfficeTime: t })} />
              <TimeField label="Leave office around (to home)" pm clearable placeholder="No ride home" value={d.toHomeTime} onChange={(t) => onTimes({ toHomeTime: t })} />
            </View>
          ) : null}
        </View>
      ) : (
        <Text style={{ fontSize: 15, color: colors.muted }}>{status === 'LEAVE' ? 'On leave · no rides booked' : status === 'WFH' ? 'No rides booked' : 'Not planned yet'}</Text>
      )}
    </View>
  );
}

/** One numbered step of My week. The number turns into a tick once the step is done. */
function Step({ n, done, title, hint, children }: { n: number; done: boolean; title: string; hint: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 14, padding: 16, borderRadius: 22, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View accessibilityLabel={done ? `Step ${n}, done` : `Step ${n}`} style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? colors.lime : colors.ink }}>
          {done ? <Icon name="check" size={16} color={colors.onLime} /> : <Text style={{ color: colors.white, fontWeight: '800', fontSize: 15 }}>{n}</Text>}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" style={[s.strong, { fontSize: 18 }]}>{title}</Text>
          <Text style={s.small}>{hint}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}
