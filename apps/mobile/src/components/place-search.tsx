import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Place, PlaceSuggestion } from '@rydo/shared';
import { colors } from '@/lib/theme';
import { errText } from '@/lib/api';
import { autocomplete, newPlaceSession, placeFromSuggestion } from '@/lib/places';
import { Icon, type IconName } from './icons';
import { DEFAULT_PIN, PinAdjust } from './pin-picker';
import type { Saved } from './place-picker';
import { Notice } from './ui';

/**
 * A place field you type into on the same screen (no separate search page). Shows the chosen place until focused;
 * while focused the text is the search, and the screen shows <PlaceSuggestions> below it.
 */
export function PlaceInput({ value, placeholder, active, query, onFocus, onQuery, onCancel, tone = 'light', accent }: {
  value: Place | null;
  placeholder: string;
  active: boolean;
  query: string;
  onFocus: () => void;
  onQuery: (q: string) => void;
  onCancel: () => void;
  /** light: on a white screen; panel: on the dark route card (Publish). */
  tone?: 'light' | 'panel';
  /** Drawn on the focused field's border (pickup vs drop). */
  accent?: boolean;
}) {
  const panel = tone === 'panel';
  const fg = panel ? colors.onPanel : colors.ink;
  const muted = panel ? colors.panelMuted : colors.muted;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: 54, borderRadius: 16, paddingHorizontal: 14, gap: 8, backgroundColor: panel ? colors.panel2 : active ? colors.white : colors.surface, borderWidth: 2, borderColor: active ? (panel ? colors.lime : colors.ink) : accent ? colors.ink : 'transparent' }}>
      <TextInput
        value={active ? query : (value?.label ?? '')}
        onFocus={onFocus}
        onChangeText={onQuery}
        placeholder={placeholder}
        placeholderTextColor={muted}
        accessibilityLabel={placeholder}
        autoCorrect={false}
        returnKeyType="search"
        style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: value && !active ? '700' : '600', color: fg }}
      />
      {active ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel search" hitSlop={8} onPress={() => (Keyboard.dismiss(), onCancel())}>
          <Icon name="close" size={18} color={muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Dropdown under a focused <PlaceInput>, like ride apps: matching places while typing (the typed part in bold), the saved
 * places before anything is typed, and "Set location on map". A search result, the current location or the map pick
 * opens the movable pin to mark the exact spot. The caller places it (absolute, under the fields) at screen level so
 * taps reach it on Android.
 */
export function PlaceSuggestions({ query, saved, title, onPick, top }: { query: string; saved: Saved[]; title: string; onPick: (p: Place) => void; top: number }) {
  const [items, setItems] = useState<PlaceSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [adjust, setAdjust] = useState<Place | null>(null);
  const session = useRef(newPlaceSession());
  const here = saved.find((sv) => sv.key === 'here')?.place ?? null;

  useEffect(() => {
    if (query.trim().length < 2) {
      setItems([]);
      return;
    }
    const t = setTimeout(() => {
      setBusy(true);
      autocomplete(query.trim(), session.current)
        .then((r) => (setItems(r), setError(undefined)))
        .catch((e) => setError(errText(e, 'Place search is not available right now.')))
        .finally(() => setBusy(false));
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const pick = async (s: PlaceSuggestion) => {
    setBusy(true);
    try {
      setAdjust(await placeFromSuggestion(s, session.current));
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const q = query.trim();
  // The typed text in bold within the place name, the way ride apps show matches.
  const bold = (text: string) => {
    const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return <Text style={{ fontWeight: '600' }}>{text}</Text>;
    return (
      <Text style={{ fontWeight: '600' }}>
        {text.slice(0, i)}
        <Text style={{ fontWeight: '900' }}>{text.slice(i, i + q.length)}</Text>
        {text.slice(i + q.length)}
      </Text>
    );
  };

  const row = (key: string, icon: IconName, main: string, sub: string | undefined, onPress: () => void, last = false) => (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={sub ? `${main}, ${sub}` : main} onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: pressed ? colors.surface : colors.white, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.line })}>
      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: icon === 'building' ? colors.inkBg : colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={16} color={icon === 'building' ? colors.lime : colors.ink} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 15, color: colors.ink }}>{bold(main)}</Text>
        {sub ? <Text numberOfLines={1} style={{ fontSize: 13, color: colors.muted, marginTop: 1 }}>{sub}</Text> : null}
      </View>
    </Pressable>
  );

  const typing = q.length >= 2;
  const mapRow = (last: boolean) => row('map', 'pin', 'Set location on map', 'Drop a pin at a gate or landmark', () => setAdjust({ label: 'Pinned location', ...(here ?? DEFAULT_PIN) }), last);
  return (
    <View style={{ position: 'absolute', top, left: 20, right: 20, zIndex: 50, elevation: 12, maxHeight: 380, borderRadius: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, overflow: 'hidden' }}>
      <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {busy ? <ActivityIndicator color={colors.ink} style={{ marginVertical: 10 }} /> : null}
        {error ? <View style={{ padding: 10 }}><Notice tone="error">{error}</Notice></View> : null}
        {typing ? (
          <>
            {items.map((it) => row(it.placeId, 'pin', it.main, it.secondary, () => pick(it)))}
            {!busy && !error && items.length === 0 ? <Text style={{ fontSize: 13, color: colors.muted, paddingHorizontal: 14, paddingVertical: 12 }}>No places found. Try another name, or set the location on the map.</Text> : null}
            {mapRow(true)}
          </>
        ) : (
          <>
            {mapRow(saved.length === 0)}
            {saved.map((sv, i) => row(sv.key, sv.icon, sv.title, sv.sub, () => (sv.key === 'here' ? setAdjust(sv.place) : onPick(sv.place)), i === saved.length - 1))}
          </>
        )}
      </ScrollView>

      {/* The movable pin needs the whole screen. */}
      <Modal visible={!!adjust} animationType="slide" onRequestClose={() => setAdjust(null)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }}>
          {adjust ? (
            <PinAdjust
              start={adjust}
              here={here}
              title={title}
              onBack={() => setAdjust(null)}
              onConfirm={(p) => {
                setAdjust(null);
                session.current = newPlaceSession();
                onPick(p);
              }}
            />
          ) : null}
        </SafeAreaView>
      </Modal>
    </View>
  );
}
