import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Platform, Pressable, Text, View } from 'react-native';
import { colors } from '@/lib/theme';
import { apiWithMeta, errText } from '@/lib/api';
import { fmtWhen } from '@/lib/format';
import { useData } from '@/lib/hooks';
import { Icon } from '@/components/icons';
import { ManageScreen } from '@/components/manage-screen';
import { Badge, Button, Card, Empty, Loading, Notice, s } from '@/components/ui';

interface AuditRow {
  id: string;
  action: string;
  before: unknown;
  after: unknown;
  createdAt: string;
  actor: { name: string | null; email: string | null } | null;
  /** One employee's history only: true = the employee did it. */
  byEmployee?: boolean;
}

/** Plain words for the actions people see most; others are spelled out from the code. */
const LABEL: Record<string, string> = {
  PROFILE_UPDATED: 'Changed profile details',
  PROFILE_PHOTO_CHANGED: 'Changed profile photo',
  PROFILE_PHOTO_REMOVED: 'Removed profile photo',
  PASSWORD_CHANGED: 'Changed password',
  PASSWORD_SET: 'Set a password',
  NOTIFICATION_SETTINGS_CHANGED: 'Changed notification settings',
  PLACE_SAVED: 'Saved an address',
  PLACE_UPDATED: 'Edited a saved address',
  PLACE_DEFAULT_CHANGED: 'Changed default address',
  PLACE_DELETED: 'Deleted a saved address',
  VEHICLE_ADDED: 'Added a vehicle',
  VEHICLE_UPDATED: 'Edited a vehicle',
  DRIVER_PROFILE_UPDATED: 'Changed driver details',
  MEMBER_SUSPENDED: 'Suspended',
  MEMBER_REACTIVATED: 'Reactivated',
  MEMBER_DEPARTMENT_CHANGED: 'Department changed',
  ROLES_CHANGED: 'Roles changed',
  BOOKING_CANCELLED: 'Cancelled a seat',
  RIDE_CANCELLED: 'Cancelled a ride',
  RIDE_EDITED: 'Changed a ride',
};
const FIELD: Record<string, string> = { phone: 'Phone', additionalPhone: 'Extra phone', gender: 'Gender', departmentId: 'Department', plateNumber: 'Number plate', seatCapacity: 'Seats', isDefault: 'Default', emailUpdates: 'Email updates', pushUpdates: 'Push updates' };
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** "Extra phone: — → +91 98450 11111", one line per changed field (when before and after are simple objects). */
function changes(before: unknown, after: unknown) {
  const b = (before && typeof before === 'object' ? before : {}) as Record<string, unknown>;
  const a = (after && typeof after === 'object' ? after : {}) as Record<string, unknown>;
  return [...new Set([...Object.keys(b), ...Object.keys(a)])]
    // Internal ids (ride, booking …) mean nothing to HR; the full record stays one tap away.
    .filter((k) => !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(a[k] ?? b[k] ?? '')))
    .filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]) || !(k in b))
    .map((k) => `${FIELD[k] ?? k}: ${k in b ? `${show(b[k])} → ` : ''}${show(a[k])}`);
}
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });
/** "MEMBER_APPROVED" → "Member approved" (same as the web). */
const actionLabel = (a: string) => LABEL[a] ?? a.charAt(0) + a.slice(1).toLowerCase().replace(/_/g, ' ');

/**
 * The company's own activity log, newest first (web Activity). It can't be edited or deleted.
 * With `?member=<id>&name=`: one employee's history (Employees → History): their own changes and what was done to them.
 */
export default function Activity() {
  const { member, name } = useLocalSearchParams<{ member?: string; name?: string }>();
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const base = member ? `/admin/members/${member}/history` : '/admin/audit';
  const query = (before?: string) => apiWithMeta<AuditRow[], { next: string | null }>('GET', `${base}?limit=40${before ? `&before=${encodeURIComponent(before)}` : ''}`);
  const { reload, error } = useData(async () => {
    const r = await query();
    setRows(r.data);
    setNext(r.meta.next);
    return true;
  }, [member]);

  return (
    <ManageScreen
      title={member ? `History · ${name ?? 'Employee'}` : 'Activity'}
      sub={member ? 'Everything this employee changed, and what HR or admins changed for them. Newest first; it cannot be edited.' : 'Every change in your company, by admins and by employees, newest first. RYDO support visits show here too.'}
      roles={['ORG_ADMIN', 'HR_ADMIN']}
      onRefresh={reload}
    >
      {error && !rows ? <Notice tone="error">{errText(error)}</Notice> : null}
      {!rows && !error ? <Loading /> : null}
      {rows?.length === 0 ? <Empty title="No activity yet" /> : null}
      {rows?.length ? (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {rows.map((r, i) => {
            const alert = r.action.startsWith('SOS_') || r.action.startsWith('SUPPORT_');
            return (
              <View key={r.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: open === r.id }} onPress={() => setOpen(open === r.id ? null : r.id)} style={[s.row, { paddingVertical: 12 }]}>
                  <Icon name={alert ? 'shield' : 'clock'} size={18} color={alert ? colors.danger : colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.strong}>{actionLabel(r.action)}</Text>
                    <Text style={[s.small, { fontSize: 12 }]}>{r.actor?.name ?? 'System'} · {fmtWhen(r.createdAt)}</Text>
                    {/* The fields that changed, in plain words */}
                    {changes(r.before, r.after).slice(0, 3).map((line) => (
                      <Text key={line} numberOfLines={1} style={[s.small, { fontSize: 12, color: colors.ink }]}>{line}</Text>
                    ))}
                  </View>
                  {member ? <Badge tone={r.byEmployee ? 'neutral' : 'warning'}>{r.byEmployee ? 'by employee' : r.actor ? 'by admin' : 'system'}</Badge> : null}
                  {r.actor?.name === 'RYDO team' ? <Badge tone="ink">RYDO</Badge> : null}
                </Pressable>
                {open === r.id ? (
                  <View style={{ gap: 6, paddingBottom: 12 }}>
                    {r.before != null ? <Text style={[s.small, { fontFamily: MONO, fontSize: 12 }]}>Before{'\n'}{JSON.stringify(r.before, null, 2)}</Text> : null}
                    {r.after != null ? <Text style={[s.small, { fontFamily: MONO, fontSize: 12 }]}>After{'\n'}{JSON.stringify(r.after, null, 2)}</Text> : null}
                    {r.before == null && r.after == null ? <Text style={s.small}>No details recorded.</Text> : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : null}
      {next ? (
        <Button
          small
          variant="ghost"
          label="Load more"
          loading={more}
          onPress={async () => {
            setMore(true);
            try {
              const r = await query(next);
              setRows((x) => [...(x ?? []), ...r.data]);
              setNext(r.meta.next);
            } finally {
              setMore(false);
            }
          }}
        />
      ) : null}
    </ManageScreen>
  );
}
