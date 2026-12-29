// CP-N2.1 — Resumo do dia: kcal consumidas / meta DO DIA (a meta gravada
// para aquele dia, de /nutrition/day) e P/C/G com número e barra simples.
// Meta 0 nunca aparece como batida (barra vazia, só o número).

import { StyleSheet, Text, View } from 'react-native';
import { borderRadius, fontSizes, fonts, fontWeights, spacing, type NutrientTotals } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { targetProgress } from '../../features/diary/diaryDay.utils';

export interface DiarySummaryCardProps {
  totals: NutrientTotals;
  targets: NutrientTotals;
}

const MACROS = ['protein', 'carbs', 'fat'] as const;

export function DiarySummaryCard({ totals, targets }: DiarySummaryCardProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatDecimal, formatCount } = useFormatNumbers();

  const kcal = formatCount(Math.round(totals.calories));
  const kcalTarget = formatCount(Math.round(targets.calories));
  const grams = (value: number) => formatDecimal(value, 0);

  const styles = StyleSheet.create({
    card: {
      padding: spacing.xl,
      borderRadius: borderRadius.lg,
      backgroundColor: colors.overlay.plum[6],
      borderWidth: 1,
      borderColor: colors.overlay.plum[8],
      gap: spacing.lg,
    },
    kcal: {
      color: colors.text.primary,
      fontFamily: fonts.mono,
      fontSize: fontSizes.xl,
      fontWeight: fontWeights.medium,
    },
    track: {
      height: 6,
      borderRadius: borderRadius.full,
      backgroundColor: colors.overlay.plum[8],
      overflow: 'hidden',
    },
    fill: { height: '100%', borderRadius: borderRadius.full, backgroundColor: colors.brand.pulse },
    macros: { flexDirection: 'row', gap: spacing.lg },
    macro: { flex: 1, gap: spacing.sm },
    macroLabel: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.xs },
    macroValue: { color: colors.text.primary, fontFamily: fonts.mono, fontSize: fontSizes.sm },
  });

  const a11y = t('diary.summary.a11y', {
    consumed: kcal,
    target: kcalTarget,
    protein: grams(totals.protein),
    proteinTarget: grams(targets.protein),
    carbs: grams(totals.carbs),
    carbsTarget: grams(targets.carbs),
    fat: grams(totals.fat),
    fatTarget: grams(targets.fat),
  });

  return (
    <View testID="diary-summary" style={styles.card} accessible accessibilityLabel={a11y}>
      <Text style={styles.kcal}>
        {targets.calories > 0
          ? t('diary.summary.kcalOf', { consumed: kcal, target: kcalTarget })
          : t('diary.summary.kcalNoTarget', { consumed: kcal })}
      </Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${targetProgress(totals.calories, targets.calories) * 100}%` }]} />
      </View>
      <View style={styles.macros}>
        {MACROS.map(macro => (
          <View key={macro} style={styles.macro}>
            <Text style={styles.macroLabel}>{t(`common.macros.${macro}`)}</Text>
            <Text style={styles.macroValue}>
              {targets[macro] > 0
                ? t('diary.summary.macroOf', { value: grams(totals[macro]), target: grams(targets[macro]) })
                : t('diary.summary.macroNoTarget', { value: grams(totals[macro]) })}
            </Text>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${targetProgress(totals[macro], targets[macro]) * 100}%` }]} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}
