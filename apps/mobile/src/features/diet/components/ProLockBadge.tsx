// apps/mobile/src/features/diet/components/ProLockBadge.tsx
// CP-N3.2 — Cadeado "Recurso Pro" (opção B/C, tipos de dia no grátis).
// Com onPress vira botão (abre o paywall 'pro_feature' — useDietPaywall);
// sem, é só o selo. Leitor de tela: "Recurso Pro" (+ dica "Abre o Pulse Pro").
// CP-R2: cores e ícone do kit (as mesmas do cadeado dos chips do Editor).

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { borderRadius, fontSizes, fonts, fontWeights, sizes, spacing } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { AppIcon } from '../../../components/surface/icons';

export interface ProLockBadgeProps {
  /** Texto do selo; padrão "Recurso Pro". */
  label?: string;
  /** Só o ícone (o rótulo continua no leitor de tela). */
  iconOnly?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function ProLockBadge({ label, iconOnly = false, onPress, testID = 'pro-lock-badge' }: ProLockBadgeProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const text = label ?? t('diet.common.proFeature');

  const styles = StyleSheet.create({
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: spacing.sm,
      paddingHorizontal: iconOnly ? spacing.sm : spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: borderRadius.full,
      backgroundColor: colors.surface.accentBg,
    },
    pressable: {
      minHeight: sizes.touchTarget,
      minWidth: sizes.touchTarget,
      justifyContent: 'center',
    },
    text: { color: colors.surface.accentText, fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
  });

  const badge = (
    <View style={styles.badge}>
      <AppIcon name="lock" size={sizes.iconXs} color={colors.surface.accentText} />
      {iconOnly ? null : <Text style={styles.text}>{text}</Text>}
    </View>
  );

  if (!onPress) {
    return (
      <View testID={testID} accessible accessibilityRole="text" accessibilityLabel={text}>
        {badge}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint={t('diet.common.proFeatureHint')}
      style={styles.pressable}
    >
      {badge}
    </Pressable>
  );
}
