// CP-N4.2 — Rosca: uma fatia por categoria (a de "Pulei" pode ser listrada),
// com o número grande no meio. A fatia escolhida cresce para fora; o toque na
// rosca escolhe a fatia (a lista ao lado faz o mesmo, e é por ela que o leitor
// de tela anda). Sem animação: nada a reduzir com "Reduzir movimento".
import { memo, useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Svg, { Defs, Path } from 'react-native-svg';
import { dataviz } from '@blendi/shared';

import { ringSector, sliceAt } from './chartGeometry';
import { StripePattern, useSvgId } from './SvgPatterns';

const { donut } = dataviz;

export interface DonutSlice {
  key: string;
  value: number;
  color: string;
  /** Listrado: listras `color` sobre `base`. */
  stripedBase?: string;
}

export interface DonutChartProps {
  slices: readonly DonutSlice[];
  /** Diâmetro (sem o crescimento da fatia escolhida). */
  size: number;
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
  /** O número do meio (texto do app). */
  children?: ReactNode;
  testID?: string;
  accessibilityLabel?: string;
}

export const DonutChart = memo(function DonutChart({
  slices,
  size,
  selectedKey = null,
  onSelect,
  children,
  testID,
  accessibilityLabel,
}: DonutChartProps) {
  const patternId = useSvgId('stripes');
  const box = size + donut.selectedGrow * 2;
  const center = box / 2;
  const outer = size / 2;
  const inner = outer * (1 - donut.thicknessRatio);

  const drawing = useMemo(() => {
    const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0);
    const fractions = slices.map(slice => (total > 0 ? Math.max(0, slice.value) / total : 0));
    const visible = fractions.filter(fraction => fraction > 0).length;
    const gap = visible > 1 ? donut.gapTurn : 0;
    let start = 0;
    const paths = slices.map((slice, index) => {
      const fraction = fractions[index] ?? 0;
      const from = start;
      start += fraction;
      if (fraction <= 0) return { slice, d: '' };
      const grow = slice.key === selectedKey ? donut.selectedGrow : 0;
      // Uma fatia só vira um anel inteiro (duas metades: o arco do SVG não fecha a volta).
      if (visible === 1) {
        const half = (from + start) / 2;
        return {
          slice,
          d: ringSector(center, center, inner, outer + grow, from, half) + ringSector(center, center, inner, outer + grow, half, start),
        };
      }
      return { slice, d: ringSector(center, center, inner, outer + grow, from + gap / 2, start - gap / 2) };
    });
    return { fractions, paths };
  }, [center, inner, outer, selectedKey, slices]);

  const handlePress = (event: GestureResponderEvent) => {
    if (!onSelect) return;
    const { locationX, locationY } = event.nativeEvent;
    const index = sliceAt(locationX, locationY, { cx: center, cy: center, inner, outer, slack: donut.selectedGrow }, drawing.fractions);
    const slice = index === null ? undefined : slices[index];
    if (slice) onSelect(slice.key);
  };

  return (
    <Pressable
      testID={testID}
      onPress={handlePress}
      disabled={!onSelect}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={{ width: box, height: box }}
    >
      <Svg width={box} height={box}>
        <Defs>
          {slices
            .filter(slice => slice.stripedBase !== undefined)
            .map(slice => (
              <StripePattern key={slice.key} id={`${patternId}${slice.key}`} stripe={slice.color} base={slice.stripedBase ?? slice.color} />
            ))}
        </Defs>
        {drawing.paths.map(({ slice, d }) =>
          d === '' ? null : (
            <Path key={slice.key} d={d} fill={slice.stripedBase !== undefined ? `url(#${patternId}${slice.key})` : slice.color} />
          ),
        )}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
        {children}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
