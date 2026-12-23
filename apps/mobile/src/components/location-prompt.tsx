import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { colors } from '@/lib/theme';
import type { LocationProblem } from '@/lib/location';
import { Icon } from './icons';

const TEXT: Record<Exclude<LocationProblem, null>, { body: string; button: string }> = {
  denied: { body: 'Location is off for RYDO. Allow it to see where you are and to use it as your pickup.', button: 'Allow location' },
  blocked: { body: 'You turned location off for RYDO. Open Settings, then Location, and choose "While using the app".', button: 'Open settings' },
  'gps-off': { body: "Your phone's location (GPS) is switched off.", button: 'Turn on location' },
};

/** Shown when the app has no location: why, and one button to fix it (ask again, open Settings, or switch on GPS). */
export function LocationPrompt({ problem, onRetry, compact }: { problem: LocationProblem; onRetry: () => Promise<void> | void; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  if (!problem) return null;
  const t = TEXT[problem];
  return (
    <View accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: compact ? 10 : 12, borderRadius: 16, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 4 }}>
      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.warningBg, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="pin" size={18} color={colors.warningText} />
      </View>
      <Text style={{ flex: 1, fontSize: 13, color: colors.ink, lineHeight: 18 }}>{t.body}</Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={async () => {
          setBusy(true);
          try {
            await onRetry();
          } finally {
            setBusy(false);
          }
        }}
        style={{ height: 36, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.lime, alignItems: 'center', justifyContent: 'center' }}
      >
        {busy ? <ActivityIndicator color={colors.onLime} /> : <Text style={{ fontSize: 13, fontWeight: '800', color: colors.onLime }}>{t.button}</Text>}
      </Pressable>
    </View>
  );
}
