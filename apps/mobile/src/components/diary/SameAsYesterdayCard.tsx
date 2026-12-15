// CP-N2.3 — "Igual a ontem?" no Dia de hoje (regras em
// features/copy/sameAsYesterday.utils). Grátis: o botão aparece com cadeado
// e abre o paywall (quem chama decide pelo useCopyLogs).

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import type { YesterdaySummary } from '../../features/copy/sameAsYesterday.utils';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';

export interface SameAsYesterdayCardProps {
  summary: YesterdaySummary;
  isPro: boolean;
  isCopying: boolean;
  onCopy: () => void;
  onDismiss: () => void;
}

export function SameAsYesterdayCard({ summary, isPro, isCopying, onCopy, onDismiss }: SameAsYesterdayCardProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();

  const styles = StyleSheet.create({
    card: {
      padding: spacing.xl,
      gap: spacing.md,
      borderRadius: borderRadius.lg,
      borderWidth: 1,
      borderColor: colors.overlay.plum[12],
      backgroundColor: colors.overlay.plum[5],
    },
    title: { color: colors.text.primary, fontFamily: fonts.display, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
    summary: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
    primary: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 44,
      paddingHorizontal: spacing.xl,
      borderRadius: borderRadius.full,
      backgroundColor: colors.brand.pulse,
    },
    primaryText: { color: colors.text.inverse, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
    secondary: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md },
    secondaryText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    disabled: { opacity: 0.5 },
  });

  const summaryText = t('copy.sameAsYesterday.summary', { count: summary.count, kcal: formatCount(summary.kcal) });
  const actionLabel = [t('copy.sameAsYesterday.action'), isPro ? null : t('copy.proLocked')].filter(Boolean).join('. ');

  return (
    <View style={styles.card} testID="same-as-yesterday">
      <Text style={styles.title} accessibilityRole="header">
        {t('copy.sameAsYesterday.title')}
      </Text>
      <Text style={styles.summary}>{summaryText}</Text>
      <View style={styles.actions}>
        <Pressable
          testID="same-as-yesterday-copy"
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          accessibilityHint={isPro ? undefined : t('copy.proLockedHint')}
          accessibilityState={{ disabled: isCopying, busy: isCopying }}
          disabled={isCopying}
          onPress={onCopy}
          style={[styles.primary, isCopying && styles.disabled]}
        >
          {isPro ? null : <Ionicons name="lock-closed" size={14} color={colors.text.inverse} testID="same-as-yesterday-lock" />}
          <Text style={styles.primaryText}>{t('copy.sameAsYesterday.action')}</Text>
        </Pressable>
        <Pressable testID="same-as-yesterday-dismiss" accessibilityRole="button" onPress={onDismiss} style={styles.secondary}>
          <Text style={styles.secondaryText}>{t('copy.sameAsYesterday.dismiss')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
