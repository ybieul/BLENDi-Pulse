// apps/mobile/src/features/diet/components/NutrientTotalsRow.tsx
// CP-N3.2 — kcal + P/C/G numa linha, formatados no idioma (vírgula no pt-BR),
// lidos pelo leitor de tela COM os valores ("520 quilocalorias, 30 gramas de
// proteína…"). Total de item, de opção, de refeição e do dia.
// CP-R1 — redesign: números em DM Sans (kit) e `tone="hero"` para o texto
// claro sobre o card de destaque (nos dois temas).

import { StyleSheet, Text, View } from 'react-native';
import { fonts, fontWeights, spacing, surface, type NutrientTotals } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useDietFormat } from '../hooks/useDietFormat';

export interface NutrientTotalsRowProps {
  /** null = sem total ("Ainda sem total"). */
  totals: NutrientTotals | null;
  /** Prefixo lido pelo leitor de tela (ex.: "Opção A", "Total do dia"). */
  label?: string;
  /** 'compact' = item de lista; 'emphasis' = total do dia. */
  variant?: 'default' | 'compact' | 'emphasis';
  /** CP-R1 — 'hero' = sobre o card de destaque. */
  tone?: 'default' | 'hero';
  testID?: string;
}

export function NutrientTotalsRow({
  totals,
  label,
  variant = 'default',
  tone = 'default',
  testID = 'nutrient-totals',
}: NutrientTotalsRowProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatKcal, formatMacro, totalsA11y } = useDietFormat();

  const palette = colors.surface;
  const onHero = tone === 'hero';
  const kcalSize = variant === 'emphasis' ? surface.type.stat : surface.type.body;
  const macroSize = variant === 'compact' ? surface.type.caption : surface.type.body;
  const styles = StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.md, rowGap: spacing.xs },
    kcal: {
      color: onHero ? palette.heroText : colors.text.primary,
      fontFamily: fonts.body,
      fontSize: kcalSize,
      fontWeight: fontWeights.bold,
    },
    macro: { color: onHero ? palette.heroTextSecondary : palette.textMuted, fontFamily: fonts.body, fontSize: macroSize },
    empty: { color: onHero ? palette.heroTextSecondary : palette.textMuted, fontFamily: fonts.body, fontSize: macroSize },
  });

  if (!totals) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityLabel={label ? t('diet.a11y.labelValue', { label, value: t('diet.totals.empty') }) : t('diet.totals.empty')}
      >
        <Text style={styles.empty}>{t('diet.totals.empty')}</Text>
      </View>
    );
  }

  const values = {
    kcal: formatKcal(totals.calories),
    protein: formatMacro(totals.protein),
    carbs: formatMacro(totals.carbs),
    fat: formatMacro(totals.fat),
  };
  const spoken = totalsA11y(totals);
  const a11yLabel = label ? t('diet.totals.a11yWithLabel', { label, totals: spoken }) : spoken;

  return (
    <View testID={testID} style={styles.row} accessible accessibilityRole="text" accessibilityLabel={a11yLabel}>
      <Text style={styles.kcal} testID={`${testID}-kcal`}>
        {t('diet.totals.kcal', { value: values.kcal })}
      </Text>
      <Text style={styles.macro}>{t('diet.totals.protein', { value: values.protein })}</Text>
      <Text style={styles.macro}>{t('diet.totals.carbs', { value: values.carbs })}</Text>
      <Text style={styles.macro}>{t('diet.totals.fat', { value: values.fat })}</Text>
    </View>
  );
}
