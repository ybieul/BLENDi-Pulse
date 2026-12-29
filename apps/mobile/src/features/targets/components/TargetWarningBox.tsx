// apps/mobile/src/features/targets/components/TargetWarningBox.tsx
// CP-N3.4 — Caixa de aviso da tela Metas: âmbar (piso, 1%/semana, dieta
// incompleta/teto, consentimento) ou informativa (vale a partir de hoje, sem
// internet). O leitor de tela ouve o aviso como alerta (âmbar) ou texto.
// Só tokens do tema (o teste-guarda cobre features/targets/**).
// CP-R1 — Cores do aviso do redesign (surface.warning*) e ícone do kit.

import { StyleSheet, Text, View } from 'react-native';
import { fontSizes, fonts, lineHeights, sizes, spacing, surface } from '@blendi/shared';

import { AppIcon } from '../../../components/surface';
import { useColors } from '../../../hooks/useColors';

export interface TargetWarningBoxProps {
  message: string;
  tone?: 'warning' | 'info';
  testID?: string;
}

export function TargetWarningBox({ message, tone = 'warning', testID }: TargetWarningBoxProps) {
  const colors = useColors();
  const palette = colors.surface;
  const isWarning = tone === 'warning';

  return (
    <View
      accessible
      accessibilityRole={isWarning ? 'alert' : 'text'}
      accessibilityLabel={message}
      style={[
        styles.box,
        isWarning
          ? { borderColor: palette.warningBorder, backgroundColor: palette.warningBg }
          : { borderColor: palette.divider, backgroundColor: palette.inner },
      ]}
      testID={testID}
    >
      <AppIcon
        color={isWarning ? palette.warningIcon : palette.textMuted}
        name={isWarning ? 'alert' : 'info'}
        size={sizes.iconMd}
      />
      <Text style={[styles.text, { color: colors.text.secondary }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: surface.inner.radius,
    borderWidth: sizes.hairline,
  },
  text: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.snug },
});
