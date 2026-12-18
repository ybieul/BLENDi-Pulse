// apps/mobile/src/features/targets/components/TargetWarningBox.tsx
// CP-N3.4 — Caixa de aviso da tela Metas: âmbar (piso, 1%/semana, dieta
// incompleta/teto, consentimento) ou informativa (vale a partir de hoje, sem
// internet). O leitor de tela ouve o aviso como alerta (âmbar) ou texto.
// Só tokens do tema (o teste-guarda cobre features/targets/**).

import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../../hooks/useColors';

export interface TargetWarningBoxProps {
  message: string;
  tone?: 'warning' | 'info';
  testID?: string;
}

export function TargetWarningBox({ message, tone = 'warning', testID }: TargetWarningBoxProps) {
  const colors = useColors();
  const isWarning = tone === 'warning';
  const styles = StyleSheet.create({
    box: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: isWarning ? colors.overlay.warning[34] : colors.overlay.plum[12],
      backgroundColor: isWarning ? colors.overlay.warning[12] : colors.overlay.plum[6],
    },
    text: {
      flex: 1,
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
    },
  });

  return (
    <View
      accessible
      accessibilityRole={isWarning ? 'alert' : 'text'}
      accessibilityLabel={message}
      style={styles.box}
      testID={testID}
    >
      <Ionicons
        color={isWarning ? colors.feedback.warning : colors.text.tertiary}
        name={isWarning ? 'alert-circle-outline' : 'information-circle-outline'}
        size={sizes.iconMd}
      />
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}
