import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { colors } from '@/lib/theme';
import { Button, Notice, s } from './ui';

export type CancelReason = { code: string; label: string };
export type CancelBody = { reasonCode: string; reason?: string };

/**
 * "Why are you cancelling?" sheet, like ride apps: pick a reason, or "Something else" and type it.
 * `onConfirm` gets the API body ({ reasonCode, reason }); it should throw to show an error and keep the sheet open.
 */
export function CancelSheet({ visible, title, reasons, note, confirmLabel, onConfirm, onClose }: {
  visible: boolean;
  title: string;
  reasons: readonly CancelReason[];
  /** E.g. the late-cancel warning. */
  note?: string;
  confirmLabel: string;
  onConfirm: (body: CancelBody) => Promise<void>;
  onClose: () => void;
}) {
  const [code, setCode] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const other = code === 'OTHER';
  const ready = !!code && (!other || text.trim().length >= 3);

  const close = () => {
    if (busy) return;
    setCode(null);
    setText('');
    setError(undefined);
    onClose();
  };
  const confirm = async () => {
    if (!code) return;
    setBusy(true);
    setError(undefined);
    try {
      await onConfirm(other ? { reasonCode: code, reason: text.trim() } : { reasonCode: code });
      setCode(null);
      setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessibilityLabel="Close" onPress={close} style={{ flex: 1, backgroundColor: 'rgba(11,20,38,0.45)' }} />
        <View style={{ maxHeight: '85%', backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28 }}>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 32, gap: 12 }} keyboardShouldPersistTaps="handled">
            <View>
              <Text style={s.h2}>{title}</Text>
              <Text style={s.small}>Tell us why. It helps your colleague, and it helps us improve RYDO.</Text>
            </View>
            <View accessibilityRole="radiogroup" style={{ gap: 2 }}>
              {reasons.map((r) => {
                const on = code === r.code;
                return (
                  <Pressable key={r.code} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setCode(r.code)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: colors.line, opacity: pressed ? 0.7 : 1 })}>
                    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? colors.ink : colors.lineStrong, alignItems: 'center', justifyContent: 'center' }}>
                      {on ? <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: colors.ink }} /> : null}
                    </View>
                    <Text style={{ flex: 1, fontSize: 16, fontWeight: on ? '800' : '600', color: colors.ink }}>{r.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {other ? (
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Type the reason"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Type the reason"
                maxLength={200}
                multiline
                autoFocus
                style={{ minHeight: 80, borderRadius: 14, borderWidth: 1.5, borderColor: colors.lineStrong, padding: 12, fontSize: 16, color: colors.ink, textAlignVertical: 'top' }}
              />
            ) : null}
            {note ? <Notice tone="info">{note}</Notice> : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
            <Button label={confirmLabel} variant="danger" loading={busy} disabled={!ready} onPress={confirm} />
            <Button label="Keep it" variant="ghost" disabled={busy} onPress={close} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
