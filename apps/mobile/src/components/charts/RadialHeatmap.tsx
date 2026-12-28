// CP-N4.1 — Relógio de 24 horas: 7 anéis (segunda dentro, domingo fora) × 24
// horas, 0h no topo. Quanto mais registros na hora, mais longe do fundo.
// Todas as células de um passo são UM <Path>: 168 células, no máximo 9 nós.
import { memo, useMemo, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { DAYS_PER_WEEK, HOURS_PER_DAY, SEQUENTIAL_STEPS, dataviz, fonts, sequentialStep } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { groupPaths, pointOnCircle, ringSector } from './chartGeometry';

const { radial, type } = dataviz;
const EMPTY = -1;
const TOP_STEP = SEQUENTIAL_STEPS - 1;

export interface RadialHeatmapProps {
  /** cells[dia da semana, segunda = 0][hora]. */
  cells: ReadonlyArray<ReadonlyArray<number>>;
  width: number;
  hourLabels: ReadonlyArray<{ hour: number; label: string }>;
  /** Conteúdo do centro (horário de pico). */
  children?: ReactNode;
  accessibilityLabel?: string;
}

export const RadialHeatmap = memo(function RadialHeatmap({ cells, width, hourLabels, children, accessibilityLabel }: RadialHeatmapProps) {
  const colors = useColors();
  const palette = colors.dataviz;
  const size = Math.min(width, radial.maxSize);
  const center = size / 2;
  const outer = Math.max(0, center - radial.labelMargin);
  const inner = outer * radial.innerRatio;

  const { paths, halo } = useMemo(() => {
    const highest = Math.max(0, ...cells.flat());
    const ring = (outer - inner) / DAYS_PER_WEEK;
    const gap = radial.sectorGapTurn;
    const items = cells.flatMap((hours, weekday) =>
      hours.map((count, hour) => ({
        // Uma hora com registro nunca fica igual a uma vazia.
        group: count > 0 ? Math.max(1, sequentialStep(count / highest, SEQUENTIAL_STEPS)) : EMPTY,
        d: ringSector(
          center,
          center,
          inner + ring * weekday,
          inner + ring * (weekday + 1) - radial.ringGap,
          hour / HOURS_PER_DAY + gap / 2,
          (hour + 1) / HOURS_PER_DAY - gap / 2,
        ),
      })),
    );
    return { paths: groupPaths(items), halo: items.filter(item => item.group === TOP_STEP).map(item => item.d).join('') };
  }, [cells, center, inner, outer]);

  if (outer <= 0) return null;
  return (
    <View
      style={[styles.frame, { width: size, height: size }]}
      accessible={accessibilityLabel !== undefined}
      accessibilityRole={accessibilityLabel === undefined ? undefined : 'image'}
      accessibilityLabel={accessibilityLabel}
    >
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Path d={halo} stroke={palette.glow} strokeWidth={radial.haloWidth} fill="none" strokeLinejoin="round" />
        {paths.map(({ group, d }) => (
          <Path key={group} d={d} fill={group === EMPTY ? palette.band : palette.sequential[group]} />
        ))}
      </Svg>
      {hourLabels.map(({ hour, label }) => {
        const point = pointOnCircle(center, center, outer + radial.labelMargin / 2, hour / HOURS_PER_DAY);
        return (
          <Text
            key={hour}
            maxFontSizeMultiplier={1}
            style={[
              styles.hour,
              { color: colors.text.secondary, left: point.x - radial.labelWidth / 2, top: point.y - type.axisLineHeight / 2 },
            ]}
          >
            {label}
          </Text>
        );
      })}
      <View style={[styles.center, { width: inner * 2, height: inner * 2 }]}>{children}</View>
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  hour: {
    position: 'absolute',
    width: radial.labelWidth,
    textAlign: 'center',
    fontFamily: fonts.body,
    fontSize: type.axisSize,
    lineHeight: type.axisLineHeight,
  },
});
