// CP-N2.2 — O lugar dos anéis enquanto o dia carrega, ou quando ele não veio
// (sem rede e sem cache). Só os anéis esperam: o resto da Home já aparece.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { borderRadius, fontSizes, fonts, fontWeights, sizes, spacing } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { SkeletonLoader } from '../ui';

/** Perto da altura da seção pronta: a tela não pula quando o dia chega. */
const PLACEHOLDER_HEIGHT = 340;

export interface GoalRingsPlaceholderProps {
  isError: boolean;
  onRetry: () => void;
}

export function GoalRingsPlaceholder({ isError, onRetry }: GoalRingsPlaceholderProps) {
  const colors = useColors();
  const { t } = useAppTranslation();

  if (!isError) {
    return (
      <View accessible accessibilityLabel={t('common.states.loading')} testID="home-rings-loading">
        <SkeletonLoader variant="card" style={{ height: PLACEHOLDER_HEIGHT }} />
      </View>
    );
  }

  const styles = StyleSheet.create({
    box: {
      alignItems: 'center',
      gap: spacing.lg,
      paddingVertical: spacing['4xl'],
      paddingHorizontal: spacing.xl,
      borderRadius: borderRadius.lg,
      backgroundColor: colors.overlay.plum[6],
    },
    text: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.md, textAlign: 'center' },
    retry: {
      minHeight: sizes.touchTarget,
      justifyContent: 'center',
      paddingHorizontal: spacing['2xl'],
      borderRadius: borderRadius.full,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[15],
    },
    retryText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
    },
  });

  return (
    <View style={styles.box} testID="home-rings-error">
      <Text style={styles.text}>{t('home.dayLoadError')}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}>
        <Text style={styles.retryText}>{t('common.actions.retry')}</Text>
      </Pressable>
    </View>
  );
}
