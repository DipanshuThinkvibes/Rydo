import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { Icon, type IconName } from './icons';

/** 'drive' is not a tab any more (it opens from the Menu); its screen still shows the bar with nothing selected. */
export type Tab = 'home' | 'commute' | 'trips' | 'drive' | 'admin' | 'menu';

const TABS: { key: Tab; label: string; icon: IconName; href: '/' | '/commute' | '/trips' | '/admin' | '/menu' }[] = [
  { key: 'home', label: 'Home', icon: 'home', href: '/' },
  { key: 'commute', label: 'My week', icon: 'calendar', href: '/commute' },
  { key: 'trips', label: 'My rides', icon: 'ticket', href: '/trips' },
  { key: 'admin', label: 'Admin', icon: 'shield', href: '/admin' },
  { key: 'menu', label: 'Menu', icon: 'menu', href: '/menu' },
];

/**
 * Bottom tabs. Employees: Home, My week, My rides, Menu (Drive opens from the Menu and Home's Ride/Drive switch;
 * Chat from Home's chat button and the Menu).
 * Admin accounts (company, HR, ride desk) never ride or drive: Admin and Menu only.
 */
export function TabBar({ active, dark }: { active: Tab; dark?: boolean }) {
  const { isAdmin } = useSession();
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        paddingTop: 8,
        paddingBottom: Math.max(insets.bottom, 10),
        backgroundColor: dark ? colors.panel : colors.white,
        borderTopWidth: 1,
        borderTopColor: dark ? colors.panel2 : colors.line,
      }}
    >
      {TABS.filter((t) => (isAdmin ? t.key === 'admin' || t.key === 'menu' : t.key !== 'admin')).map((t) => {
        const on = t.key === active;
        const fg = on ? colors.onLime : dark ? colors.panelMuted : colors.muted;
        return (
          <Pressable
            key={t.key}
            accessibilityRole="tab"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: on }}
            onPress={() => !on && router.replace(t.href)}
            style={{ flex: 1, alignItems: 'center', gap: 4 }}
          >
            <View style={{ width: 60, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.lime : 'transparent' }}>
              <Icon name={t.icon} size={22} color={fg} />
            </View>
            <Text style={{ fontSize: 12, fontWeight: on ? '800' : '600', color: on ? (dark ? colors.onPanel : colors.ink) : fg }}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
