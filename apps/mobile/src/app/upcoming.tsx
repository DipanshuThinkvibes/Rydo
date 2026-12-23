import { useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';
import { api, errText } from '@/lib/api';
import { useData } from '@/lib/hooks';
import type { Booking, RideReq } from '@/lib/types';
import { upcomingRides, UpcomingRideCard } from '@/components/upcoming-ride';
import { BackButton, Button, Empty, Loading, Notice, s } from '@/components/ui';

/** Every upcoming ride (booked, or waiting for the driver), soonest first. Opened from Home's "Show more". */
export default function UpcomingScreen() {
  const [refreshing, setRefreshing] = useState(false);
  const { data, reload, error } = useData(async () => {
    const [bookings, requests] = await Promise.all([api<Booking[]>('GET', '/me/bookings'), api<RideReq[]>('GET', '/me/requests')]);
    return upcomingRides(bookings, requests);
  }, [], 30_000);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await reload(), setRefreshing(false))} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <BackButton />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={s.h1}>Upcoming rides</Text>
            <Text style={s.small}>{data ? `${data.length} ${data.length === 1 ? 'ride' : 'rides'} coming up` : 'Your booked rides and requests'}</Text>
          </View>
        </View>
        {error && !data ? <Notice tone="error">{errText(error, 'Could not load your rides.')}</Notice> : null}
        {!data && !error ? <Loading /> : null}
        {data && data.length === 0 ? <Empty title="No rides coming up">Find a ride and it shows up here.</Empty> : null}
        {data?.map((item) => <UpcomingRideCard key={item.kind === 'booking' ? item.b.id : item.r.id} item={item} />)}
        {data ? <Button variant="ghost" label="Find a ride" onPress={() => router.push('/plan')} /> : null}
        <Button variant="ghost" label="Ride history" onPress={() => router.push('/history')} />
      </ScrollView>
    </SafeAreaView>
  );
}
