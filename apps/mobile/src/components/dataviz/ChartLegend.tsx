// CP-N4.1 — Legenda dos gráficos: a mesma marca do desenho (cor, tamanho e
// forma), nunca só a cor.
import { StyleSheet, Text, View } from 'react-native';
import { dataviz, fonts, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

const { legend, type } = dataviz;

export interface ChartLegendItem {
  key: string;
  label?: string;
  color: string;
  /** cheio (padrão), só contorno, ou tracejado (sem registro). */
  shape?: 'filled' | 'ring' | 'dashed';
  size?: number;
}

export function ChartLegend({ items, testID }: { items: readonly ChartLegendItem[]; testID?: string }) {
  const colors = useColors();
  return (
    <View style={styles.row} testID={testID}>
      {items.map(({ key, label, color, shape = 'filled', size = legend.mark }) => (
        <View key={key} style={styles.item}>
          <View
            style={[
              { width: size, height: size, borderRadius: size / 2 },
              shape === 'filled'
                ? { backgroundColor: color }
                : [styles.outline, shape === 'dashed' && styles.dashed, { borderColor: color }],
            ]}
          />
          {label ? <Text style={[styles.label, { color: colors.text.secondary }]}>{label}</Text> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg, rowGap: spacing.sm },
  outline: { borderWidth: sizes.hairline },
  dashed: { borderStyle: 'dashed' },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { fontFamily: fonts.body, fontSize: type.legendSize },
});
