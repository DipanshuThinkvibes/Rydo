import { useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LICENSE_CLASS_LABEL, type DriverStepName } from '@rydo/shared';
import { colors } from '@/lib/theme';
import { api, errText } from '@/lib/api';
import { latestOf, type DriverSignup, type DriverVehicle } from '@/lib/driver-signup';
import { useData } from '@/lib/hooks';
import { Icon } from '@/components/icons';
import { BackButton, Badge, Button, Card, Empty, Label, Loading, Notice, s } from '@/components/ui';
import { Preferences } from './driver-setup';

type Vehicle = DriverVehicle & { checkStatus?: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' };

const STATUS: Record<DriverSignup['status'], { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral'; text: string }> = {
  VERIFIED: { label: 'Verified', tone: 'success', text: 'You can publish rides. HR checked your licence and vehicle.' },
  PENDING: { label: 'Not verified yet', tone: 'warning', text: 'Finish driver sign-up and send it to HR. You can publish rides once HR approves.' },
  REJECTED: { label: 'Not approved', tone: 'danger', text: 'HR did not approve your request. Open driver sign-up to see what to fix.' },
  EXPIRED: { label: 'Papers expired', tone: 'danger', text: 'A document has expired. Upload the new one to keep driving.' },
};

const CHECK: Record<NonNullable<Vehicle['checkStatus']>, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  VERIFIED: { label: 'approved', tone: 'success' },
  PENDING: { label: 'not checked yet', tone: 'warning' },
  REJECTED: { label: 'not approved', tone: 'danger' },
  EXPIRED: { label: 'papers expired', tone: 'danger' },
};

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/**
 * Driver information (Menu): your driver status, licence, vehicles (add another, edit, make one the default,
 * RC / insurance / photos per vehicle, get a new vehicle checked) and the ride rules riders see.
 */
export default function DriverInfo() {
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error' | 'info'; text: string }>();
  const { data: profile, reload, error } = useData(() => api<DriverSignup | null>('GET', '/driver/profile'), [], 30_000);

  const step = (name: DriverStepName, vehicleId?: string) => router.push({ pathname: '/driver-step/[step]', params: vehicleId ? { step: name, vehicleId } : { step: name } });

  const act = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    setMsg(undefined);
    try {
      await fn();
      await reload();
      if (ok) setMsg({ tone: 'ok', text: ok });
    } catch (e) {
      setMsg({ tone: 'error', text: errText(e) });
    } finally {
      setBusy(null);
    }
  };

  // PATCH needs the whole vehicle; only isDefault changes.
  const makeDefault = (v: Vehicle) =>
    act(`def${v.id}`, () => api('PATCH', `/driver/vehicles/${v.id}`, { type: v.type, ...(v.type === 'CAR' && v.carType ? { carType: v.carType } : {}), make: v.make, model: v.model, color: v.color, plateNumber: v.plateNumber, seatCapacity: v.seatCapacity, hasAc: v.hasAc, isDefault: true }), `${v.make} ${v.model} is now your default vehicle.`);

  const check = (v: Vehicle) =>
    act(`chk${v.id}`, async () => {
      const r = await api<{ passed: boolean; vehiclePassed: boolean; checks: { group: 'VEHICLE' | 'DRIVER'; label: string; passed: boolean; detail: string }[] }>('POST', `/driver/vehicles/${v.id}/check`);
      if (!r.vehiclePassed) {
        const why = r.checks.filter((c) => c.group === 'VEHICLE' && !c.passed).map((c) => `${c.label}: ${c.detail}`).join(' ');
        throw new Error(why || 'The vehicle check did not pass. Check the RC, insurance and photos.');
      }
    }, 'Vehicle checked and approved.');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await reload(), setRefreshing(false))} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <BackButton />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={s.h1}>Driver information</Text>
            <Text style={s.small}>Your licence, vehicles and ride rules.</Text>
          </View>
        </View>

        {error && profile === undefined ? <Notice tone="error">{errText(error)}</Notice> : null}
        {profile === undefined && !error ? <Loading /> : null}

        {profile === null ? (
          <>
            <Empty title="You are not a driver yet">Offer seats to colleagues on your route. Add your licence and vehicle, and HR approves you.</Empty>
            <Button label="Become a driver" variant="lime" onPress={() => router.push('/driver-setup')} />
          </>
        ) : null}

        {profile ? (
          <>
            {msg ? <Notice tone={msg.tone === 'ok' ? 'ok' : msg.tone === 'error' ? 'error' : 'info'}>{msg.text}</Notice> : null}

            {/* Status */}
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: profile.status === 'VERIFIED' ? colors.successBg : colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="shield" size={22} color={profile.status === 'VERIFIED' ? colors.successText : colors.ink} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={s.strong}>Driver status</Text>
                  <Badge tone={STATUS[profile.status].tone}>{STATUS[profile.status].label}</Badge>
                </View>
                <Text style={s.small}>{profile.status === 'VERIFIED' && profile.verifiedAt ? `Since ${fmtDate(profile.verifiedAt)}. ` : ''}{STATUS[profile.status].text}</Text>
              </View>
            </Card>
            {profile.status !== 'VERIFIED' ? <Button small variant="ghost" label="Open driver sign-up" onPress={() => router.push('/driver-setup')} /> : null}

            {/* Licence */}
            <Label>Driving licence</Label>
            <LicenceCard profile={profile} onEdit={() => step('LICENCE')} />

            {/* Vehicles */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Label>Vehicles</Label>
              <Text style={s.small}>{profile.vehicles.length} {profile.vehicles.length === 1 ? 'vehicle' : 'vehicles'}</Text>
            </View>
            {profile.vehicles.length === 0 ? <Text style={s.small}>No vehicle yet. Add the car or bike you drive to work.</Text> : null}
            {(profile.vehicles as Vehicle[]).map((v) => (
              <VehicleCard
                key={v.id}
                v={v}
                profile={profile}
                busy={busy}
                onEdit={() => step('VEHICLE', v.id)}
                onPaper={(name) => step(name, v.id)}
                onDefault={() => makeDefault(v)}
                onCheck={() => check(v)}
              />
            ))}
            <Button label="+ Add a vehicle" variant="ghost" onPress={() => step('VEHICLE', 'new')} />

            {/* Ride rules */}
            <Preferences profile={profile} onChanged={reload} />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function LicenceCard({ profile, onEdit }: { profile: DriverSignup; onEdit: () => void }) {
  const doc = latestOf(profile.documents, 'DRIVING_LICENSE');
  const cls = profile.details?.licenseClass;
  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={[s.strong, { flex: 1 }]}>{doc?.number ?? 'No licence added'}</Text>
        {doc ? <Badge tone={doc.expired ? 'danger' : doc.status === 'APPROVED' ? 'success' : doc.status === 'PENDING' ? 'warning' : 'danger'}>{doc.expired ? 'expired' : doc.status === 'PENDING' ? 'with HR' : doc.status.toLowerCase()}</Badge> : <Badge tone="neutral">to do</Badge>}
      </View>
      {doc ? (
        <Text style={s.small}>
          {cls ? `${LICENSE_CLASS_LABEL[cls]} · ` : ''}Valid to {fmtDate(doc.expiresAt)}
          {profile.details?.drivingSince ? ` · driving since ${profile.details.drivingSince}` : ''}
        </Text>
      ) : null}
      {doc?.status === 'REJECTED' && doc.rejectReason ? <Text style={[s.small, { color: colors.danger }]}>{doc.rejectReason}</Text> : null}
      <Button small variant="soft" label={doc ? 'Update licence' : 'Add licence'} onPress={onEdit} />
    </Card>
  );
}

function VehicleCard({ v, profile, busy, onEdit, onPaper, onDefault, onCheck }: { v: Vehicle; profile: DriverSignup; busy: string | null; onEdit: () => void; onPaper: (s: DriverStepName) => void; onDefault: () => void; onCheck: () => void }) {
  const rc = latestOf(profile.documents, 'VEHICLE_RC', v.id);
  const ins = latestOf(profile.documents, 'INSURANCE', v.id);
  const photos = ['VEHICLE_PHOTO_FRONT', 'VEHICLE_PHOTO_SIDE', 'VEHICLE_PHOTO_INSIDE'].filter((k) => latestOf(profile.documents, k as Parameters<typeof latestOf>[1], v.id)).length;
  const check = v.checkStatus ? CHECK[v.checkStatus] : null;
  const paperBadge = (d: ReturnType<typeof latestOf>) => (d ? (d.expired ? 'expired' : d.status === 'PENDING' ? 'uploaded' : d.status.toLowerCase()) : 'missing');
  const papersIn = !!rc && !!ins && photos === 3;
  return (
    <Card style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={v.type === 'BIKE' ? 'wheel' : 'car'} size={22} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={s.strong}>{v.color} {v.make} {v.model}</Text>
          <Text style={s.small}>
            {v.plateNumber} · {v.type === 'BIKE' ? 'Bike' : `${v.seatCapacity} seats${v.hasAc ? ' · AC' : ''}`}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {v.isDefault ? <Badge tone="lime">Default</Badge> : null}
        {check ? <Badge tone={check.tone}>{check.label}</Badge> : null}
      </View>
      {/* Papers for this vehicle */}
      <View style={{ gap: 2 }}>
        <PaperRow label="RC (registration)" status={paperBadge(rc)} onPress={() => onPaper('RC')} />
        <PaperRow label="Insurance" status={paperBadge(ins)} onPress={() => onPaper('INSURANCE')} />
        <PaperRow label="Photos" status={`${photos} of 3`} onPress={() => onPaper('VEHICLE_PHOTOS')} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button small variant="soft" label="Edit" onPress={onEdit} style={{ flexGrow: 1 }} />
        {!v.isDefault ? <Button small variant="ghost" label="Make default" loading={busy === `def${v.id}`} disabled={!!busy} onPress={onDefault} style={{ flexGrow: 1 }} /> : null}
      </View>
      {profile.status === 'VERIFIED' && v.checkStatus !== 'VERIFIED' ? (
        <>
          <Button small variant="lime" label="Check this vehicle" loading={busy === `chk${v.id}`} disabled={!!busy || !papersIn} onPress={onCheck} />
          {!papersIn ? <Text style={s.small}>Add the RC, insurance and 3 photos first. Then RYDO checks the vehicle and you can use it for rides.</Text> : null}
        </>
      ) : null}
    </Card>
  );
}

function PaperRow({ label, status, onPress }: { label: string; status: string; onPress: () => void }) {
  const tone = status === 'approved' || status === '3 of 3' ? 'success' : status === 'missing' || status === 'expired' || status === 'rejected' || status === '0 of 3' ? 'danger' : 'warning';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.line }}>
      <Text style={[s.small, { flex: 1, color: colors.ink, fontWeight: '700' }]}>{label}</Text>
      <Badge tone={tone}>{status}</Badge>
      <Text accessibilityRole="button" accessibilityLabel={`${label}: ${status}. Open`} onPress={onPress} style={{ fontWeight: '800', color: colors.ink, textDecorationLine: 'underline' }}>Open</Text>
    </View>
  );
}

