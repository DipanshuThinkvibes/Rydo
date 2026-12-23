import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { colors } from '@/lib/theme';
import { dayDate, fmtClock, isoDay } from '@/lib/format';
import { Calendar } from './calendar';
import { Icon } from './icons';
import { Button, s } from './ui';

const pad = (n: number) => String(n).padStart(2, '0');
/** "HH:mm" (24 h) → hour 1–12, minute, PM. */
function split(hhmm: string | null) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return { hour: h % 12 || 12, minute: m, pm: h >= 12 };
}
const join = (hour: number, minute: number, pm: boolean) => `${pad((hour % 12) + (pm ? 12 : 0))}:${pad(minute)}`;
/** The next whole 5 minutes from now, for "Now". */
function nowRounded() {
  const step = 5 * 60_000;
  const d = new Date(Math.ceil(Date.now() / step) * step);
  const h = d.getHours();
  return { hour: h % 12 || 12, minute: d.getMinutes(), pm: h >= 12 };
}
const dateText = (iso: string, withYear = true) => dayDate(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });

// ── The round clock ──

const SIZE = 248;
const R = 92; // where the numbers sit
/**
 * A clock face: tap an hour (1–12) or a minute (00–55, 5-minute steps). A hand points from the centre to the chosen one.
 */
function ClockFace({ step, hour, minute, onPick }: { step: 'hour' | 'minute'; hour: number | null; minute: number | null; onPick: (n: number) => void }) {
  const marks = Array.from({ length: 12 }, (_, i) => (step === 'hour' ? (i === 0 ? 12 : i) : i * 5));
  const chosen = step === 'hour' ? hour : minute;
  const index = chosen === null ? null : step === 'hour' ? chosen % 12 : Math.round(chosen / 5) % 12;
  return (
    <View style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: colors.surface2, alignSelf: 'center' }}>
      {index !== null ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE, transform: [{ rotate: `${index * 30}deg` }] }}>
          <View style={{ position: 'absolute', left: SIZE / 2 - 1, top: SIZE / 2 - R, width: 2, height: R, backgroundColor: colors.ink }} />
        </View>
      ) : null}
      <View pointerEvents="none" style={{ position: 'absolute', left: SIZE / 2 - 5, top: SIZE / 2 - 5, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.ink }} />
      {marks.map((n, i) => {
        const a = (i * Math.PI) / 6;
        const on = i === index;
        return (
          <Pressable
            key={n}
            accessibilityRole="button"
            accessibilityLabel={step === 'hour' ? `${n} o'clock` : `${pad(n)} minutes`}
            accessibilityState={{ selected: on }}
            onPress={() => onPick(n)}
            hitSlop={4}
            style={{ position: 'absolute', left: SIZE / 2 + R * Math.sin(a) - 20, top: SIZE / 2 - R * Math.cos(a) - 20, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.lime : 'transparent' }}
          >
            <Text style={{ fontSize: 16, fontWeight: on ? '800' : '700', color: on ? colors.onLime : colors.ink }}>{step === 'hour' ? n : pad(n)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** HH : MM boxes (tap one to change it), AM/PM and the clock. */
function TimePanel({ step, setStep, hour, minute, pm, setHour, setMinute, setPm }: { step: 'hour' | 'minute'; setStep: (s: 'hour' | 'minute') => void; hour: number | null; minute: number | null; pm: boolean; setHour: (h: number) => void; setMinute: (m: number) => void; setPm: (p: boolean) => void }) {
  const box = (text: string, on: boolean, onPress: () => void, a11y: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} accessibilityState={{ selected: on }} onPress={onPress} style={{ width: 64, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.lime : colors.surface2, borderWidth: on ? 0 : 1.5, borderColor: colors.line }}>
      <Text style={{ fontSize: 26, fontWeight: '800', color: on ? colors.onLime : colors.ink }}>{text}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        {box(hour === null ? '--' : pad(hour), step === 'hour', () => setStep('hour'), 'Change the hour')}
        <Text style={{ fontSize: 26, fontWeight: '800', color: colors.ink }}>:</Text>
        {box(minute === null ? '--' : pad(minute), step === 'minute', () => setStep('minute'), 'Change the minutes')}
        <View accessibilityRole="radiogroup" style={{ marginLeft: 8, padding: 4, borderRadius: 14, backgroundColor: colors.surface2, flexDirection: 'row' }}>
          {(['AM', 'PM'] as const).map((k) => {
            const on = (k === 'PM') === pm;
            return (
              <Pressable key={k} accessibilityRole="radio" accessibilityLabel={k} accessibilityState={{ checked: on }} onPress={() => setPm(k === 'PM')} style={[{ width: 46, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }, on && { backgroundColor: colors.white, ...s.lift }]}>
                <Text style={{ fontSize: 14, fontWeight: on ? '800' : '600', color: on ? colors.ink : colors.muted }}>{k}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <ClockFace
        step={step}
        hour={hour}
        minute={minute}
        onPick={(n) => {
          if (step === 'hour') {
            setHour(n);
            setStep('minute');
          } else setMinute(n);
        }}
      />
    </View>
  );
}

/** The bottom sheet both fields open. */
function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(11,20,38,0.45)' }} />
      <View style={{ maxHeight: '90%', backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 30 }}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

function FieldButton({ label, text, placeholder, icon, error, onPress, onClear }: { label: string; text: string | null; placeholder: string; icon: 'clock' | 'calendar'; error?: string; onPress: () => void; onClear?: () => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${text ?? 'not chosen'}. Change`} onPress={onPress} style={[s.input, { flexDirection: 'row', alignItems: 'center', gap: 10 }, error ? { borderColor: colors.danger } : null]}>
        <Icon name={icon} size={20} color={text ? colors.ink : colors.muted} />
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, fontWeight: text ? '800' : '600', color: text ? colors.ink : colors.muted }}>{text ?? placeholder}</Text>
        {text && onClear ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Clear ${label.toLowerCase()}`} onPress={onClear} hitSlop={8}>
            <Icon name="close" size={18} color={colors.muted} />
          </Pressable>
        ) : (
          <Icon name="next" size={18} color={colors.muted} />
        )}
      </Pressable>
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

// ── Time only (weekly rides, the return trip) ──

/**
 * Choose a time on a clock: tap the hour, then the minutes, AM or PM, then Done. Calls onChange with "HH:mm" (24 h).
 * Nothing is chosen until the person picks. `pm` starts on PM while nothing is chosen (an evening return).
 */
export function TimeField({ label, value, onChange, error, pm: startPm = false, clearable = false, placeholder = 'Choose a time' }: { label: string; value: string | null; onChange: (hhmm: string | null) => void; error?: string; pm?: boolean; /** Show × to clear the time (onChange(null)). */ clearable?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'hour' | 'minute'>('hour');
  const [hour, setHour] = useState<number | null>(null);
  const [minute, setMinute] = useState<number | null>(null);
  const [pm, setPm] = useState(startPm);

  useEffect(() => {
    if (!open) return;
    const t = split(value);
    setHour(t?.hour ?? null);
    setMinute(t?.minute ?? null);
    setPm(t ? t.pm : startPm);
    setStep('hour');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = hour !== null && minute !== null;
  return (
    <>
      <FieldButton label={label} icon="clock" text={value ? fmtClock(value) : null} placeholder={placeholder} error={error} onPress={() => setOpen(true)} onClear={clearable ? () => onChange(null) : undefined} />
      <Sheet open={open} onClose={() => setOpen(false)}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={[s.h2, { flex: 1 }]}>{label}</Text>
          <Text style={{ fontSize: 12, fontWeight: '800', letterSpacing: 0.8, color: colors.muted }}>{step === 'hour' ? 'SELECT HOUR' : 'SELECT MINUTE'}</Text>
        </View>
        <TimePanel step={step} setStep={setStep} hour={hour} minute={minute} pm={pm} setHour={setHour} setMinute={setMinute} setPm={setPm} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label="Cancel" variant="ghost" style={{ flex: 1 }} onPress={() => setOpen(false)} />
          <Button label="Done" style={{ flex: 1 }} disabled={!ready} onPress={() => (ready ? (onChange(join(hour, minute, pm)), setOpen(false)) : undefined)} />
        </View>
      </Sheet>
    </>
  );
}

// ── Date, then time ──

/**
 * One field for a date and a time: the calendar first; choosing a date shows the clock (hour, then minutes, AM/PM).
 * "Today" picks today; "Now" picks the next 5 minutes. Calls onChange(date "YYYY-MM-DD", time "HH:mm") on Done.
 */
export function DateTimeField({ label, date, time, onChange, min, max, error }: { label: string; date: string | null; time: string | null; onChange: (date: string | null, time: string | null) => void; min: string; max: string; error?: string }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'date' | 'hour' | 'minute'>('date');
  const [d, setD] = useState<string | null>(null);
  const [hour, setHour] = useState<number | null>(null);
  const [minute, setMinute] = useState<number | null>(null);
  const [pm, setPm] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = split(time);
    setD(date);
    setHour(t?.hour ?? null);
    setMinute(t?.minute ?? null);
    setPm(t?.pm ?? false);
    setStep('date');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = isoDay(0);
  const pickDate = (iso: string) => {
    setD(iso);
    setStep('hour');
  };
  const ready = !!d && hour !== null && minute !== null;
  const text = date ? `${dateText(date)}${time ? ` · ${fmtClock(time)}` : ''}` : null;

  return (
    <>
      <FieldButton label={label} icon="calendar" text={text} placeholder="Select date & time" error={error} onPress={() => setOpen(true)} onClear={() => onChange(null, null)} />
      <Sheet open={open} onClose={() => setOpen(false)}>
        {step === 'date' ? (
          <>
            <Text style={s.h2}>{label}</Text>
            <Calendar value={d} min={min} max={max} onChange={pickDate} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {today >= min && today <= max ? <Button label="Today" variant="ghost" style={{ flex: 1 }} onPress={() => pickDate(today)} /> : null}
              <Button label={d ? 'Choose the time' : 'Pick a date'} style={{ flex: 1 }} disabled={!d} onPress={() => setStep('hour')} />
            </View>
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Back to the calendar" onPress={() => setStep('date')} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                <Icon name="back" size={18} />
                <Text style={[s.strong, { fontSize: 16 }]}>{d ? dateText(d, false) : 'Date'}</Text>
              </Pressable>
              <Text style={{ fontSize: 12, fontWeight: '800', letterSpacing: 0.8, color: colors.muted }}>{step === 'hour' ? 'SELECT HOUR' : 'SELECT MINUTE'}</Text>
            </View>
            <TimePanel step={step} setStep={setStep} hour={hour} minute={minute} pm={pm} setHour={setHour} setMinute={setMinute} setPm={setPm} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button
                label="Now"
                variant="ghost"
                style={{ flex: 1 }}
                onPress={() => {
                  const n = nowRounded();
                  setHour(n.hour);
                  setMinute(n.minute);
                  setPm(n.pm);
                  setStep('minute');
                }}
              />
              <Button label="Done" style={{ flex: 1 }} disabled={!ready} onPress={() => (ready ? (onChange(d, join(hour, minute, pm)), setOpen(false)) : undefined)} />
            </View>
          </>
        )}
      </Sheet>
    </>
  );
}
