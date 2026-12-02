import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { colors } from '@/lib/theme';
import { dayDate, isoDay } from '@/lib/format';
import { Icon } from './icons';
import { s } from './ui';

const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** YYYY-MM-DD of the first day of a month. */
const monthStart = (y: number, m: number) => isoDay(0, new Date(y, m, 1, 12));

/** How a day looks on the calendar (My week colours office / WFH / leave days; `dot` = a ride is booked). */
export type DayMark = { bg: string; fg: string; dot?: string; label?: string };

/**
 * A month calendar to pick one date (YYYY-MM-DD, phone time). Days before `min` or after `max` cannot be picked.
 * Nothing is picked until the person taps a day. `marks` colours days; `onMonth` gets the first day of the month shown.
 */
export function Calendar({ value, onChange, min, max, label, marks, onMonth }: { value: string | null; onChange: (iso: string) => void; min: string; max: string; label?: string; marks?: Record<string, DayMark>; onMonth?: (firstDay: string) => void }) {
  const first = dayDate(value ?? min);
  const [view, setView] = useState({ y: first.getFullYear(), m: first.getMonth() });
  const today = isoDay(0);

  const start = new Date(view.y, view.m, 1, 12);
  const lead = (start.getDay() + 6) % 7; // Monday first
  const daysIn = new Date(view.y, view.m + 1, 0, 12).getDate();
  const cells: (string | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: daysIn }, (_, i) => isoDay(0, new Date(view.y, view.m, i + 1, 12)))];
  while (cells.length % 7) cells.push(null);

  const canPrev = monthStart(view.y, view.m) > min;
  const canNext = monthStart(view.y, view.m + 1) <= max;
  const move = (n: number) => {
    const next = new Date(view.y, view.m + n, 1, 12);
    setView({ y: next.getFullYear(), m: next.getMonth() });
    onMonth?.(monthStart(next.getFullYear(), next.getMonth()));
  };

  const arrow = (dir: -1 | 1, enabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dir < 0 ? 'Previous month' : 'Next month'}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={() => move(dir)}
      hitSlop={6}
      style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2, opacity: enabled ? 1 : 0.35 }}
    >
      <View style={{ transform: [{ rotate: dir < 0 ? '180deg' : '0deg' }] }}>
        <Icon name="next" size={18} />
      </View>
    </Pressable>
  );

  return (
    <View style={{ gap: 10 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={{ borderRadius: 18, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white, padding: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {arrow(-1, canPrev)}
          <Text accessibilityRole="header" style={[s.strong, { flex: 1, textAlign: 'center', fontSize: 16 }]}>
            {MONTHS[view.m]} {view.y}
          </Text>
          {arrow(1, canNext)}
        </View>
        <View style={{ flexDirection: 'row' }}>
          {WEEK.map((w) => (
            <Text key={w} style={{ flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '800', color: colors.muted }}>{w}</Text>
          ))}
        </View>
        {Array.from({ length: cells.length / 7 }, (_, row) => (
          <View key={row} style={{ flexDirection: 'row' }}>
            {cells.slice(row * 7, row * 7 + 7).map((iso, i) => {
              if (!iso) return <View key={i} style={{ flex: 1, height: 42 }} />;
              const off = iso < min || iso > max;
              const on = iso === value;
              const isToday = iso === today;
              const d = dayDate(iso);
              const mark = off ? undefined : marks?.[iso];
              return (
                <Pressable
                  key={iso}
                  accessibilityRole="button"
                  accessibilityLabel={d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }) + (marks?.[iso]?.label ? `, ${marks[iso].label}` : '')}
                  accessibilityState={{ selected: on, disabled: off }}
                  disabled={off}
                  onPress={() => onChange(iso)}
                  style={{ flex: 1, height: 42, alignItems: 'center', justifyContent: 'center' }}
                >
                  {marks ? (
                    // Coloured day: the colour says the plan, a thick ring marks the chosen day.
                    <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: mark?.bg ?? 'transparent', borderWidth: on ? 2.5 : isToday ? 1.5 : 0, borderColor: colors.ink }}>
                      <Text style={{ fontSize: 15, fontWeight: on || isToday || mark ? '800' : '600', color: off ? colors.lineStrong : (mark?.fg ?? colors.ink) }}>{d.getDate()}</Text>
                      {mark?.dot ? <View style={{ position: 'absolute', bottom: 3, width: 5, height: 5, borderRadius: 3, backgroundColor: mark.dot }} /> : null}
                    </View>
                  ) : (
                    <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.lime : 'transparent', borderWidth: isToday && !on ? 1.5 : 0, borderColor: colors.ink }}>
                      <Text style={{ fontSize: 15, fontWeight: on || isToday ? '800' : '600', color: on ? colors.onLime : off ? colors.lineStrong : colors.ink }}>{d.getDate()}</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}
