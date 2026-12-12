import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { colors, space } from '@/lib/theme';

export function Screen({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ flex: 1, backgroundColor: colors.bg, padding: space(4) }, style]}>{children}</View>;
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function H1({ children }: { children: ReactNode }) { return <Text accessibilityRole="header" style={s.h1}>{children}</Text>; }

/** VoiceOver users can't easily press and hold, so long-press deletes also get a Delete action in the rotor. */
export function deleteAction(run: () => void) {
  return { accessibilityActions: [{ name: 'delete', label: 'Delete' }], onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => { if (e.nativeEvent.actionName === 'delete') run(); } };
}
export function Label({ children }: { children: ReactNode }) { return <Text style={s.label}>{children}</Text>; }
export function Muted({ children, style, numberOfLines }: { children: ReactNode; style?: TextStyle; numberOfLines?: number }) { return <Text style={[s.muted, style]} numberOfLines={numberOfLines}>{children}</Text>; }

export function Button({ title, onPress, kind = 'primary', disabled, busy, accessibilityHint }: { title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger'; disabled?: boolean; busy?: boolean; accessibilityHint?: string }) {
  const bg = kind === 'primary' ? colors.red : kind === 'danger' ? colors.ink : colors.white;
  const fg = kind === 'secondary' ? colors.ink : colors.white;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={accessibilityHint} accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      onPress={onPress} disabled={disabled || busy}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1, borderWidth: kind === 'secondary' ? 1 : 0 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ marginBottom: space(3) }}>
      <Label>{label}</Label>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} style={[s.input, style]} {...rest} />
    </View>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <View style={{ flex: 1 }} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={s.statLabel} maxFontSizeMultiplier={1.8}>{label}</Text>
      <Text style={[s.statValue, tone === 'bad' && { color: colors.red }, tone === 'good' && { color: colors.green }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.6}>{value}</Text>
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text accessibilityRole="alert" style={{ color: colors.red, marginVertical: space(2) }}>{children}</Text> : null;
}

/** Shown when a refresh fails but earlier data is still on screen. */
export function StaleBanner({ error }: { error: string }) {
  if (!error) return null;
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: '#FFF4E5', borderRadius: 10, padding: space(3), marginBottom: space(3) }}>
      <Text style={{ color: colors.amber, fontWeight: '700' }}>Could not refresh. Showing what was loaded earlier. Pull down to try again.</Text>
      <Text style={{ color: colors.amber, fontSize: 12, marginTop: 2 }}>{error}</Text>
    </View>
  );
}

export function Loading() {
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.red} /></View>;
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, padding: space(4), marginBottom: space(3), borderWidth: 1, borderColor: colors.line },
  h1: { fontSize: 24, fontWeight: '800', color: colors.ink, marginBottom: space(3) },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginBottom: space(1) },
  muted: { fontSize: 14, color: colors.muted },
  btn: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(4), marginVertical: space(1.5), borderColor: colors.line },
  btnText: { fontSize: 17, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: space(3), fontSize: 16, backgroundColor: colors.white, color: colors.ink },
  statLabel: { fontSize: 12, color: colors.muted },
  statValue: { fontSize: 20, fontWeight: '800', color: colors.ink },
});
