// CP-R3 — Link em texto do kit ("Esqueci minha senha", "Entrar", "Reenviar
// código", "Restaurar compra · Termos · Privacidade") com 44 pt de toque, e a
// divisória com texto no meio ("ou"). Recebem o texto pronto.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fontSizes, fontWeights, fonts, opacities, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

export interface LinkButtonProps {
  label: string;
  onPress: () => void;
  /** 'accent' (rosa do tema, negrito) ou 'muted' (texto secundário: rodapé legal). */
  tone?: 'accent' | 'muted' | 'danger';
  /** Texto antes do link, na mesma linha ("Não tem conta?"). Fica fora do toque. */
  lead?: string;
  accessibilityRole?: 'button' | 'link';
  accessibilityHint?: string;
  disabled?: boolean;
  /** Esperando a resposta desta ação (o leitor de tela anuncia "ocupado"). */
  busy?: boolean;
  testID?: string;
}

export function LinkButton({ label, onPress, tone = 'accent', lead, accessibilityRole = 'button', accessibilityHint, disabled, busy, testID }: LinkButtonProps) {
  const colors = useColors();
  const color =
    tone === 'accent' ? colors.surface.accentText : tone === 'danger' ? colors.surface.tones.red.fg : colors.text.secondary;
  const link = (
    <Pressable
      testID={testID}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.link, (pressed || disabled) && { opacity: disabled ? opacities.disabled : opacities.pressed }]}
    >
      <Text style={[styles.label, tone !== 'muted' && styles.accent, { color }]}>{label}</Text>
    </Pressable>
  );
  if (!lead) return link;
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: colors.text.secondary }]}>{lead}</Text>
      {link}
    </View>
  );
}

/** Linha fina com um texto no meio ("ou"). */
export function DividerLabel({ label }: { label: string }) {
  const colors = useColors();
  const line = <View style={[styles.line, { backgroundColor: colors.surface.divider }]} />;
  return (
    <View style={styles.divider}>
      {line}
      <Text style={[styles.dividerLabel, { color: colors.surface.textMuted }]}>{label}</Text>
      {line}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: spacing.sm },
  link: { minHeight: sizes.touchTarget, justifyContent: 'center' },
  label: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.regular },
  accent: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  line: { flex: 1, height: sizes.hairline },
  dividerLabel: { fontFamily: fonts.body, fontSize: fontSizes.sm },
});
