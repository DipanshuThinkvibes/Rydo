import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { colors } from '@/lib/theme';
import { activeFilters, NO_FILTERS, type Draft } from '@/lib/places';
import { Icon } from './icons';
import { Button, Label, s, SwitchRow } from './ui';

type Filters = Pick<Draft, 'womenOnly' | 'vehicleType'>;

/**
 * Small segmented choice: Car / Bike. Nothing picked = no preference;
 * tapping the picked option again unpicks it (back to `none`).
 */
function Segment<T extends string>({ value, none, options, onChange }: { value: T; none: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', padding: 4, borderRadius: 14, backgroundColor: colors.surface2 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(on ? none : o.value)} style={[{ flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }, on && { backgroundColor: colors.white, ...s.lift }]}>
            <Text style={{ fontSize: 14, fontWeight: on ? '800' : '600', color: on ? colors.ink : colors.muted }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** "Filters" button for Find a ride; shows how many filters are on. */
export function FiltersButton({ d, onPress }: { d: Draft; onPress: () => void }) {
  const n = activeFilters(d);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={n ? `Filters, ${n} on` : 'Filters'}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, borderRadius: 16, paddingHorizontal: 16, borderWidth: 1.5, borderColor: n ? colors.ink : colors.lineStrong, backgroundColor: pressed ? colors.surface2 : colors.white })}
    >
      <Icon name="layers" size={18} />
      <Text style={[s.strong, { flex: 1, fontSize: 15 }]}>Filters</Text>
      {n ? (
        <View style={{ minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6, backgroundColor: colors.lime, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 13, fontWeight: '800', color: colors.onLime }}>{n}</Text>
        </View>
      ) : (
        <Text style={s.small}>No filters</Text>
      )}
      <Icon name="next" size={18} color={colors.muted} />
    </Pressable>
  );
}

/** Bottom sheet with the ride search filters: Car / Bike and women-only rides. */
export function RideFilters({ visible, d, womenOnlyAllowed, onApply, onClose }: { visible: boolean; d: Draft; womenOnlyAllowed: boolean; onApply: (f: Filters) => void; onClose: () => void }) {
  const [f, setF] = useState<Filters>({ womenOnly: d.womenOnly, vehicleType: d.vehicleType });
  useEffect(() => {
    if (visible) setF({ womenOnly: d.womenOnly, vehicleType: d.vehicleType });
  }, [visible, d.womenOnly, d.vehicleType]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close filters" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(11,20,38,0.45)' }} />
      <View style={{ maxHeight: '85%', backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[s.h2, { flex: 1 }]}>Filters</Text>
            <Pressable accessibilityRole="button" onPress={() => setF({ womenOnly: NO_FILTERS.womenOnly, vehicleType: NO_FILTERS.vehicleType })} hitSlop={8}>
              <Text style={{ fontWeight: '800', color: colors.ink, textDecorationLine: 'underline' }}>Clear all</Text>
            </Pressable>
          </View>

          <View style={{ gap: 10 }}>
            <Label>Vehicle</Label>
            <Segment
              value={f.vehicleType}
              none="ANY"
              options={[
                { value: 'CAR', label: 'Car' },
                { value: 'BIKE', label: 'Bike' },
              ]}
              onChange={(vehicleType) => setF({ ...f, vehicleType })}
            />
            {f.vehicleType === 'ANY' ? <Text style={s.small}>Pick one, or leave both off to see cars and bikes.</Text> : null}
          </View>

          {womenOnlyAllowed ? (
            <View style={{ gap: 4 }}>
              <SwitchRow label="Women-only rides" value={f.womenOnly} onChange={(womenOnly) => setF({ ...f, womenOnly })} />
              <Text style={s.small}>Only rides the driver set for women riders.</Text>
            </View>
          ) : null}

          <Button label="Apply filters" onPress={() => onApply(f)} />
        </ScrollView>
      </View>
    </Modal>
  );
}
