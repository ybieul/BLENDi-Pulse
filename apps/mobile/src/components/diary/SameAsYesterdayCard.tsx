// CP-N2.3 — "Igual a ontem?" no Dia de hoje (regras em
// features/copy/sameAsYesterday.utils). Grátis: o botão aparece com cadeado
// e abre o paywall (quem chama decide pelo useCopyLogs).
// CP-R1 — redesign (mockup Diário): cartão tracejado com o ícone de copiar,
// "Igual a ontem?" e o resumo; "Copiar o dia" e "Agora não" continuam.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts, fontWeights, opacities, sizes, spacing, surface } from '@blendi/shared';

import type { YesterdaySummary } from '../../features/copy/sameAsYesterday.utils';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { AppIcon } from '../surface/icons';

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

  const palette = colors.surface;
  const styles = StyleSheet.create({
    card: {
      padding: surface.card.paddingSm,
      gap: spacing.md,
      borderRadius: surface.card.radiusSm,
      borderWidth: surface.stroke.dashed,
      borderStyle: 'dashed',
      borderColor: palette.dashed,
    },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    title: { color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
    summary: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body },
    actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
    primary: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: sizes.touchTarget,
      paddingHorizontal: surface.button.compactPaddingX,
      borderRadius: surface.button.compactRadius,
      backgroundColor: palette.accentBg,
    },
    primaryText: { color: palette.accentText, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
    secondary: { minHeight: sizes.touchTarget, justifyContent: 'center', paddingHorizontal: spacing.md },
    secondaryText: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body },
    disabled: { opacity: opacities.disabled },
  });

  const summaryText = t('copy.sameAsYesterday.summary', { count: summary.count, kcal: formatCount(summary.kcal) });
  const actionLabel = [t('copy.sameAsYesterday.action'), isPro ? null : t('copy.proLocked')].filter(Boolean).join('. ');

  return (
    <View style={styles.card} testID="same-as-yesterday">
      <View style={styles.titleRow}>
        <AppIcon name="copy" size={sizes.iconSm} color={colors.text.primary} />
        <Text style={styles.title} accessibilityRole="header">
          {t('copy.sameAsYesterday.title')}
        </Text>
      </View>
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
          {isPro ? null : <AppIcon name="lock" size={sizes.iconXs} color={palette.accentText} testID="same-as-yesterday-lock" />}
          <Text style={styles.primaryText}>{t('copy.sameAsYesterday.action')}</Text>
        </Pressable>
        <Pressable testID="same-as-yesterday-dismiss" accessibilityRole="button" onPress={onDismiss} style={styles.secondary}>
          <Text style={styles.secondaryText}>{t('copy.sameAsYesterday.dismiss')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
