// CP-N2.1 — Resumo do dia: kcal consumidas / meta DO DIA (a meta gravada
// para aquele dia, de /nutrition/day) e P/C/G com número e barra simples.
// Meta 0 nunca aparece como batida (barra vazia, só o número).
// CP-R1 — redesign (mockup Diário): card de destaque (hero) com o número
// grande, "de X kcal", a pílula "faltam N" / "N acima" e P/C/G em três
// colunas com barra. Mesmos dados e mesmo rótulo falado (o card é um
// elemento só para o leitor de tela).

import { StyleSheet, Text, View } from 'react-native';
import { fonts, fontWeights, spacing, surface, type NutrientTotals } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { targetProgress } from '../../features/diary/diaryDay.utils';
import { ProgressBar } from '../surface/Progress';
import { Overline, SurfaceHero } from '../surface/SurfaceHero';

export interface DiarySummaryCardProps {
  totals: NutrientTotals;
  targets: NutrientTotals;
}

const MACROS = ['protein', 'carbs', 'fat'] as const;

export function DiarySummaryCard({ totals, targets }: DiarySummaryCardProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const { formatDecimal, formatCount } = useFormatNumbers();

  const kcal = formatCount(Math.round(totals.calories));
  const kcalTarget = formatCount(Math.round(targets.calories));
  const grams = (value: number) => formatDecimal(value, 0);
  const macroColor = { protein: palette.heroProtein, carbs: palette.heroCarbs, fat: palette.heroFat } as const;

  // Uma conta só, arredondada no fim (0,4 kcal a mais não é "acima").
  const difference = Math.round(targets.calories) - Math.round(totals.calories);
  const chip =
    targets.calories > 0
      ? difference >= 0
        ? t('diary.hero.remaining', { value: formatCount(difference) })
        : t('diary.hero.over', { value: formatCount(-difference) })
      : null;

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
    <View testID="diary-summary" accessible accessibilityLabel={a11y}>
      <SurfaceHero size="md">
        <Overline>{t('diary.hero.overline')}</Overline>
        <View style={styles.kcalRow}>
          <Text style={[styles.kcal, { color: palette.heroText }]} numberOfLines={1} maxFontSizeMultiplier={surface.type.maxFontScale}>
            {kcal}
          </Text>
          <Text style={[styles.kcalTarget, { color: palette.heroTextSecondary }]} numberOfLines={2}>
            {targets.calories > 0 ? t('diary.hero.ofTarget', { target: kcalTarget }) : t('common.units.kilocalories')}
          </Text>
          {chip ? (
            <View style={[styles.chip, { backgroundColor: palette.heroChip }]} testID="diary-summary-chip">
              <Text
                style={[styles.chipText, { color: difference >= 0 ? palette.heroText : palette.heroOver }]}
                numberOfLines={2}
              >
                {chip}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.macros}>
          {MACROS.map(macro => (
            <View key={macro} style={styles.macro}>
              <Text style={[styles.macroLabel, { color: palette.heroTextSecondary }]} numberOfLines={1}>
                {t(`common.macros.${macro}`)}
              </Text>
              <Text style={[styles.macroValue, { color: palette.heroText }]} numberOfLines={1}>
                {targets[macro] > 0
                  ? t('diary.hero.macroOf', { value: grams(totals[macro]), target: grams(targets[macro]) })
                  : t('diary.summary.macroNoTarget', { value: grams(totals[macro]) })}
              </Text>
              <ProgressBar
                fraction={targetProgress(totals[macro], targets[macro])}
                color={macroColor[macro]}
                track={palette.heroTrack}
                height={surface.bar.macroSm}
              />
            </View>
          ))}
        </View>
      </SurfaceHero>
    </View>
  );
}

const styles = StyleSheet.create({
  kcalRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md },
  kcal: {
    fontFamily: fonts.display,
    fontSize: surface.type.heroNumber,
    lineHeight: surface.type.heroNumberLineHeight,
    letterSpacing: surface.type.heroNumberLetterSpacing,
    fontWeight: fontWeights.extrabold,
  },
  kcalTarget: { flex: 1, minWidth: 0, fontFamily: fonts.body, fontSize: surface.type.body },
  chip: {
    alignSelf: 'center',
    paddingHorizontal: surface.pill.chipPaddingX,
    paddingVertical: surface.pill.chipPaddingY,
    borderRadius: surface.inner.radiusSm,
  },
  chipText: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.bold },
  macros: { flexDirection: 'row', gap: spacing.lg },
  macro: { flex: 1, minWidth: 0, gap: spacing.xs },
  macroLabel: { fontFamily: fonts.body, fontSize: surface.type.caption },
  macroValue: { fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
});
