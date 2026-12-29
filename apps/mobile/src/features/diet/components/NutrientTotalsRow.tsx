// apps/mobile/src/features/diet/components/NutrientTotalsRow.tsx
// CP-N3.2 — kcal + P/C/G numa linha, formatados no idioma (vírgula no pt-BR),
// lidos pelo leitor de tela COM os valores ("520 quilocalorias, 30 gramas de
// proteína…"). Total de item, de opção, de refeição e do dia.

import { StyleSheet, Text, View } from 'react-native';
import { fontSizes, fonts, fontWeights, spacing, type NutrientTotals } from '@blendi/shared';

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
  testID?: string;
}

export function NutrientTotalsRow({ totals, label, variant = 'default', testID = 'nutrient-totals' }: NutrientTotalsRowProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatKcal, formatMacro, totalsA11y } = useDietFormat();

  const kcalSize = variant === 'emphasis' ? fontSizes.xl : variant === 'compact' ? fontSizes.sm : fontSizes.md;
  const macroSize = variant === 'compact' ? fontSizes.xs : fontSizes.sm;
  const styles = StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.md, rowGap: spacing.xs },
    kcal: { color: colors.text.primary, fontFamily: fonts.mono, fontSize: kcalSize, fontWeight: fontWeights.medium },
    macro: { color: colors.text.secondary, fontFamily: fonts.mono, fontSize: macroSize },
    empty: { color: colors.text.tertiary, fontFamily: fonts.body, fontSize: macroSize },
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
