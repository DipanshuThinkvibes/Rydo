import { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { EMPLOYEE_IMPORT_COLUMNS, EMPLOYEE_IMPORT_MAX_ROWS, type EmployeeImportPreview, type EmployeeImportPreviewRow } from '@rydo/shared';
import { colors } from '@/lib/theme';
import { api, errText } from '@/lib/api';
import { appendFile } from '@/lib/photo';
import { ManageScreen } from '@/components/manage-screen';
import { Badge, Button, Card, Label, Notice, s, SwitchRow } from '@/components/ui';

const TYPES = ['text/csv', 'text/comma-separated-values', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/plain'];
const LABEL = Object.fromEntries(EMPLOYEE_IMPORT_COLUMNS.map((c) => [c.key, c.label]));
const STATUS: Record<EmployeeImportPreviewRow['status'], { label: string; tone: 'success' | 'neutral' | 'danger' }> = {
  NEW: { label: 'will be added', tone: 'success' },
  MEMBER: { label: 'already an employee', tone: 'neutral' },
  ERROR: { label: 'fix in the file', tone: 'danger' },
};

/**
 * Add employees from a CSV or Excel file (HR / company admin). 1) Choose the file: every row is checked and shown,
 * nothing is saved yet. 2) Import: the good rows become active employees, optionally with a welcome email.
 */
export default function ImportEmployees() {
  const [file, setFile] = useState<string | null>(null);
  const [preview, setPreview] = useState<EmployeeImportPreview | null>(null);
  const [busy, setBusy] = useState<'read' | 'import' | null>(null);
  const [error, setError] = useState<string>();
  const [welcome, setWelcome] = useState(true);
  const [done, setDone] = useState<{ added: number; alreadyEmployees: number; skipped: number; departmentsCreated: number } | null>(null);
  const [showAll, setShowAll] = useState(false);

  const choose = async () => {
    setError(undefined);
    setDone(null);
    const r = await DocumentPicker.getDocumentAsync({ type: TYPES, copyToCacheDirectory: true, multiple: false });
    if (r.canceled || !r.assets[0]) return;
    const a = r.assets[0];
    setFile(a.name);
    setPreview(null);
    setBusy('read');
    try {
      const form = new FormData();
      await appendFile(form, 'file', { uri: a.uri, name: a.name, type: a.mimeType ?? (a.name.toLowerCase().endsWith('.csv') ? 'text/csv' : 'application/octet-stream') });
      setPreview(await api<EmployeeImportPreview>('POST', '/admin/employee-import/preview', form));
    } catch (e) {
      setError(errText(e, 'This file could not be read.'));
    } finally {
      setBusy(null);
    }
  };

  const importNow = async () => {
    if (!preview) return;
    const rows = preview.rows.filter((r) => r.status === 'NEW' && r.row).map((r) => r.row!);
    setBusy('import');
    setError(undefined);
    try {
      setDone(await api('POST', '/admin/employee-import', { rows, sendWelcome: welcome }));
      setPreview(null);
      setFile(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const shown = preview ? (showAll ? preview.rows : [...preview.rows.filter((r) => r.status === 'ERROR'), ...preview.rows.filter((r) => r.status !== 'ERROR')].slice(0, 30)) : [];

  return (
    <ManageScreen title="Add employees from a file" sub="Upload a CSV or Excel (.xlsx) file. You see every row first; nothing is added until you tap Import." roles={['ORG_ADMIN', 'HR_ADMIN']}>
      {/* What the file should look like */}
      <Card style={{ gap: 8 }}>
        <Label>Columns (first row)</Label>
        {EMPLOYEE_IMPORT_COLUMNS.map((c) => (
          <View key={c.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[s.strong, { fontSize: 15, width: 110 }]}>{c.label}</Text>
            <Badge tone={c.required ? 'ink' : 'neutral'}>{c.required ? 'required' : 'optional'}</Badge>
          </View>
        ))}
        <Text style={s.small}>Example: Name, Email, Phone, Employee ID, Department, Gender{'\n'}Asha Rao, asha@yourcompany.com, 9845012345, E-101, Finance, F</Text>
        <Text style={s.small}>Use company email addresses. Up to {EMPLOYEE_IMPORT_MAX_ROWS} people per file. New departments are created for you.</Text>
      </Card>

      {done ? (
        <Notice tone="ok">
          {`${done.added} ${done.added === 1 ? 'employee' : 'employees'} added`}
          {done.alreadyEmployees ? ` · ${done.alreadyEmployees} already here` : ''}
          {done.skipped ? ` · ${done.skipped} skipped (errors)` : ''}
          {done.departmentsCreated ? ` · ${done.departmentsCreated} new ${done.departmentsCreated === 1 ? 'department' : 'departments'}` : ''}. They can sign in with their work email now.
        </Notice>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}

      <Button label={file ? 'Choose another file' : 'Choose a CSV or Excel file'} variant={preview ? 'ghost' : 'lime'} loading={busy === 'read'} disabled={!!busy} onPress={choose} />
      {done ? <Button variant="ghost" label="See employees" onPress={() => router.replace('/manage/employees')} /> : null}

      {preview ? (
        <>
          <Text style={s.small}>{file}</Text>
          {preview.missingColumns.length ? (
            <Notice tone="error">{`The first row needs a ${preview.missingColumns.map((k) => LABEL[k]).join(' and ')} column. Rename the column or add it, then choose the file again.`}</Notice>
          ) : (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Badge tone="success">{`${preview.counts.new} to add`}</Badge>
                {preview.counts.member ? <Badge tone="neutral">{`${preview.counts.member} already employees`}</Badge> : null}
                {preview.counts.error ? <Badge tone="danger">{`${preview.counts.error} with errors`}</Badge> : null}
              </View>
              {preview.counts.error ? <Text style={s.small}>Rows with errors are skipped. Fix them in the file and import it again later; people already added are not added twice.</Text> : null}

              <Card style={{ gap: 0, paddingVertical: 4 }}>
                {shown.map((r, i) => (
                  <View key={r.line} style={{ paddingVertical: 10, gap: 4, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={[s.small, { width: 34 }]}>#{r.line}</Text>
                      <Text numberOfLines={1} style={[s.strong, { flex: 1, fontSize: 15 }]}>{r.row?.name ?? r.input.name ?? '—'}</Text>
                      <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                    </View>
                    <Text numberOfLines={1} style={[s.small, { marginLeft: 42 }]}>
                      {r.row?.email ?? r.input.email ?? ''}
                      {r.row?.department ? ` · ${r.row.department}` : ''}
                      {r.row?.employeeId ? ` · ${r.row.employeeId}` : ''}
                    </Text>
                    {r.errors.length ? <Text style={[s.small, { marginLeft: 42, color: colors.danger }]}>{r.errors.join(' · ')}</Text> : null}
                  </View>
                ))}
              </Card>
              {preview.rows.length > 30 ? <Button small variant="ghost" label={showAll ? 'Show fewer' : `Show all ${preview.rows.length} rows`} onPress={() => setShowAll((x) => !x)} /> : null}

              <SwitchRow label="Email each new person a welcome note" value={welcome} onChange={setWelcome} />
              <Button
                label={preview.counts.new ? `Import ${preview.counts.new} ${preview.counts.new === 1 ? 'employee' : 'employees'}` : 'Nobody new to add'}
                variant="lime"
                loading={busy === 'import'}
                disabled={!preview.counts.new || !!busy}
                onPress={importNow}
              />
            </>
          )}
        </>
      ) : null}
    </ManageScreen>
  );
}
