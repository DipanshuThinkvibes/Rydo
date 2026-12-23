import { Pressable } from 'react-native';
import { colors } from '@/lib/theme';
import { Icon } from './icons';

/**
 * Round "my location" button on a map, like Google Maps: a white circle with a crosshair (blue once the map shows
 * where you are). Tapping it zooms the map in on your location, or asks for location when it is off.
 */
export function LocateButton({ onPress, located }: { onPress: () => void; located: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={located ? 'Show my location' : 'Turn on location to show where you are'}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        width: 50,
        height: 50,
        borderRadius: 25,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.8 : 1,
        shadowColor: '#000',
        shadowOpacity: 0.22,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 6,
      })}
    >
      <Icon name="locate" size={24} color={located ? colors.youAreHere : '#4A5568'} />
    </Pressable>
  );
}
