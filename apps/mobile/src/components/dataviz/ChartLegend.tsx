// CP-N4.1 — Legenda dos gráficos: a mesma marca do desenho (cor, tamanho e
// forma), nunca só a cor. CP-N4.2: + listrado (Pulei, blends).
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs } from 'react-native-svg';
import { dataviz, fonts, sizes, spacing } from '@blendi/shared';

import { StripePattern, useSvgId } from '../charts/SvgPatterns';
import { useColors } from '../../hooks/useColors';

const { legend, type } = dataviz;

export interface ChartLegendItem {
  key: string;
  label?: string;
  color: string;
  /** cheio (padrão), só contorno, tracejado (sem registro) ou listrado (listras `color` sobre `base`). */
  shape?: 'filled' | 'ring' | 'dashed' | 'striped';
  size?: number;
  base?: string;
}

/** A marca de um item (também usada fora da legenda, como na lista da rosca). */
export function LegendMark({ color, shape = 'filled', size = legend.mark, base }: Omit<ChartLegendItem, 'key' | 'label'>) {
  const id = useSvgId('legendStripes');
  if (shape === 'striped') {
    return (
      <Svg width={size} height={size}>
        <Defs>
          <StripePattern id={id} stripe={color} base={base ?? color} />
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
      </Svg>
    );
  }
  return (
    <View
      style={[
        { width: size, height: size, borderRadius: size / 2 },
        shape === 'filled'
          ? { backgroundColor: color }
          : [styles.outline, shape === 'dashed' && styles.dashed, { borderColor: color }],
      ]}
    />
  );
}

export function ChartLegend({ items, testID }: { items: readonly ChartLegendItem[]; testID?: string }) {
  const colors = useColors();
  return (
    <View style={styles.row} testID={testID}>
      {items.map(({ key, label, color, shape = 'filled', size = legend.mark, base }) => (
        <View key={key} style={styles.item}>
          <LegendMark color={color} shape={shape} size={size} base={base} />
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
