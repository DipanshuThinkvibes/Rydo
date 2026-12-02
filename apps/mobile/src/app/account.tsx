import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { api, errText, RequestError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { colors } from '@/lib/theme';
import { AccountFrame, Section, useAccount, type EmailState, type Msg } from '@/components/account-hub';
import { Icon, type IconName } from '@/components/icons';
import { Select } from '@/components/select';
import { Badge, Button, Field, Notice, s } from '@/components/ui';

const GENDERS = [
  { value: 'UNDISCLOSED', label: 'Prefer not to say' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'MALE', label: 'Male' },
  { value: 'OTHER', label: 'Other' },
];

/** Profile tab (web /account): who you are, how others see you, and what is left to complete. */
export default function AccountScreen() {
  return (
    <AccountFrame tab="profile">
      <ProfileTab />
    </AccountFrame>
  );
}

function ProfileTab() {
  const { me, active, reload } = useSession();
  const { profile, reloadProfile, removePhoto, photoUrl } = useAccount();
  const [name, setName] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [gender, setGender] = useState<string | null>(null);
  const [pMsg, setPMsg] = useState<Msg>();
  const [pFields, setPFields] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // Additional phone: the one detail people can add, change or remove themselves.
  const [extra, setExtra] = useState<string | null>(null);
  const [extraMsg, setExtraMsg] = useState<Msg>();
  const [extraBusy, setExtraBusy] = useState(false);

  // The form starts from the saved profile and only keeps what the person has changed.
  const nameVal = name ?? profile?.name ?? me?.user.name ?? '';
  const phoneVal = phone ?? profile?.phone ?? '';
  const genderVal = gender ?? profile?.gender ?? 'UNDISCLOSED';

  // Name, phone and gender come from sign-up and are fixed. Only a phone or gender that was never given can be added (once).
  const savedPhone = profile?.phone ?? null;
  const savedGender = profile?.gender ?? 'UNDISCLOSED';
  const canAddPhone = active && !!profile && !savedPhone;
  const canAddGender = active && !!profile && savedGender === 'UNDISCLOSED';
  const adding = (canAddPhone && !!phoneVal.trim()) || (canAddGender && genderVal !== 'UNDISCLOSED');

  const saveProfile = async () => {
    setPFields({});
    setPMsg(undefined);
    setSaving(true);
    try {
      await api('PATCH', '/me', { ...(canAddPhone && phoneVal.trim() ? { phone: phoneVal } : {}), ...(canAddGender && genderVal !== 'UNDISCLOSED' ? { gender: genderVal } : {}) });
      await Promise.all([reloadProfile(), reload()]);
      setName(null);
      setPhone(null);
      setGender(null);
      setPMsg({ tone: 'ok', text: 'Profile saved.' });
    } catch (err) {
      if (err instanceof RequestError) setPFields(err.fields ?? {});
      setPMsg({ tone: 'error', text: errText(err) });
    } finally {
      setSaving(false);
    }
  };
  const saveExtra = async (value: string | null) => {
    setExtraBusy(true);
    setExtraMsg(undefined);
    try {
      await api('PATCH', '/me', { additionalPhone: value });
      await reloadProfile();
      setExtra(null);
      setExtraMsg({ tone: 'ok', text: value ? 'Additional phone number saved.' : 'Additional phone number removed.' });
    } catch (err) {
      setExtraMsg({ tone: 'error', text: errText(err) });
    } finally {
      setExtraBusy(false);
    }
  };

  return (
    <>
      <Section icon="user" title="Profile" sub={active ? 'This is how colleagues see you. Your phone number stays private.' : 'Your name as RYDO staff and colleagues see it.'}>
        {/* Details from sign-up, shown as information (not form fields). */}
        <View style={{ borderRadius: 16, backgroundColor: colors.surface, paddingHorizontal: 14 }}>
          <InfoRow label="Name" value={nameVal} first />
          {active ? <InfoRow label="Employee ID" value={profile?.employeeId ?? ''} /> : null}
          {active && !canAddPhone ? <InfoRow label="Phone (private)" value={savedPhone ?? ''} /> : null}
          <InfoRow label="Email" value={profile?.email ?? me?.user.email ?? ''} />
          {active && !canAddGender ? <InfoRow label="Gender" value={GENDERS.find((g) => g.value === savedGender)?.label ?? ''} /> : null}
        </View>
        {active && canAddPhone ? <Field label="Add your phone (private)" value={phoneVal} onChangeText={setPhone} placeholder="+91 98765 43210" keyboardType="phone-pad" autoComplete="tel" error={pFields.phone} /> : null}
        {active && canAddGender ? <Select label="Add your gender (only used for women-only rides)" value={genderVal} options={GENDERS} onChange={setGender} /> : null}
        <Text style={s.small}>{canAddPhone || canAddGender ? 'You can add a missing phone or gender once. After that, ask your HR team to change your details.' : 'Your name, employee ID, phone, email and gender come from sign-up and cannot be changed. Ask your HR team if something is wrong.'}</Text>
        {pMsg ? <Notice tone={pMsg.tone}>{pMsg.text}</Notice> : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {canAddPhone || canAddGender ? <Button label="Save" loading={saving} disabled={!adding} onPress={saveProfile} style={{ flex: 1 }} /> : null}
          {photoUrl ? <Button label="Remove photo" variant="ghost" onPress={removePhoto} /> : null}
        </View>
      </Section>

      {active && profile ? (
        <Section icon="chat" title="Additional phone number" sub="Optional. Private like your main number, never shown to colleagues.">
          {extra === null && profile.additionalPhone ? (
            <>
              <View style={{ borderRadius: 16, backgroundColor: colors.surface, paddingHorizontal: 14 }}>
                <InfoRow label="Additional phone" value={profile.additionalPhone} first />
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button small label="Change" variant="ghost" style={{ flex: 1 }} onPress={() => setExtra(profile.additionalPhone ?? '')} />
                <Button small label="Remove" variant="ghost" style={{ flex: 1 }} loading={extraBusy} onPress={() => saveExtra(null)} />
              </View>
            </>
          ) : extra === null ? (
            <Button small label="Add an additional phone number" variant="ghost" onPress={() => setExtra('')} />
          ) : (
            <>
              <Field label="Additional phone" value={extra} onChangeText={setExtra} placeholder="+91 98765 43210" keyboardType="phone-pad" autoComplete="tel" />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button small label="Cancel" variant="ghost" style={{ flex: 1 }} onPress={() => (setExtra(null), setExtraMsg(undefined))} />
                <Button small label="Save" style={{ flex: 1 }} loading={extraBusy} disabled={extra.trim().length < 7} onPress={() => saveExtra(extra.trim())} />
              </View>
            </>
          )}
          {extraMsg ? <Notice tone={extraMsg.tone}>{extraMsg.text}</Notice> : null}
        </Section>
      ) : null}

      {profile && profile.rating.recentComments.length > 0 ? (
        <Section icon="star" title="What people said">
          {profile.rating.recentComments.map((c, i) => (
            <Text key={i} style={s.body}>
              <Text style={{ color: '#F59E0B' }}>{'★'.repeat(c.stars)}</Text> {c.comment}
            </Text>
          ))}
        </Section>
      ) : null}

      {!active ? (
        <Section icon="shield" title="Your access">
          <Text style={s.body}>
            You are signed in as RYDO staff. Owner tools are under the <Text style={{ fontWeight: '800', color: colors.ink }}>RYDO owner</Text> tab, and your devices and password are under{' '}
            <Text style={{ fontWeight: '800', color: colors.ink }}>Security</Text>.
          </Text>
        </Section>
      ) : null}
    </>
  );
}


/** A detail that cannot be edited here: label and value, no input. */
function InfoRow({ label, value, first }: { label: string; value: string; first?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value || 'not given'}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderTopColor: colors.line }}>
      <Text style={[s.small, { width: 110 }]}>{label}</Text>
      <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: value ? colors.ink : colors.muted, textAlign: 'right' }} numberOfLines={2}>{value || 'Not given'}</Text>
    </View>
  );
}
