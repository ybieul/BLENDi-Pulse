// CP-N4.4 — Barras de kcal por dia: a altura é a kcal REGISTRADA do dia,
// dividida por macro (proteína embaixo, carboidrato, gordura) e, em cima, o
// bloco neutro "sem macros" (registro rápido só com calorias). Respiro entre
// as partes e só as pontas redondas. As partes chegam prontas (weeklyReportModel). Risco = meta de kcal do dia. Dia sem registro = bloco
// baixo tracejado, nunca uma barra zerada. Sobe em grupos como as outras
// barras (Reduzir movimento: já no lugar).
import { memo, useMemo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { dataviz } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { columnLayout, groupPaths, roundedRect, stackParts, stackedRect } from './chartGeometry';
import { riseGroup, useRise } from './useRise';

const { motion, stroke, bars } = dataviz;
const { stacked } = dataviz.report;

export type StackedMacro = 'protein' | 'carbs' | 'fat';
export type StackedPart = StackedMacro | 'noMacros';
export const STACKED_MACROS: readonly StackedMacro[] = ['protein', 'carbs', 'fat'];
/** De baixo para cima. */
export const STACKED_PARTS: readonly StackedPart[] = [...STACKED_MACROS, 'noMacros'];

export interface StackedDay {
  key: string;
  /** kcal de cada parte (somam a kcal registrada do dia); null = sem registro. */
  kcal: Record<StackedPart, number> | null;
  /** Meta de kcal do dia; null = sem meta. */
  target: number | null;
}

export interface StackedMacroBarsProps {
  days: readonly StackedDay[];
  width: number;
  selectedIndex?: number | null;
  animate?: boolean;
}

export const StackedMacroBars = memo(function StackedMacroBars({ days, width, selectedIndex = null, animate = true }: StackedMacroBarsProps) {
  const { dataviz: palette } = useColors();
  const rise = useRise(days.length, animate);

  const drawing = useMemo(() => {
    const layout = columnLayout(days.length, width, stacked);
    const total = (day: StackedDay) => (day.kcal ? STACKED_PARTS.reduce((sum, part) => sum + (day.kcal?.[part] ?? 0), 0) : 0);
    const highest = days.reduce((max, day) => Math.max(max, total(day), day.target ?? 0), 0);
    const scale = highest > 0 ? (stacked.height * (1 - stacked.headroom)) / highest : 0;
    const groups = Array.from({ length: motion.groups }, (_, group) =>
      groupPaths(
        days.flatMap((day, index) => {
          if (riseGroup(index, days.length) !== group || !day.kcal) return [];
          const parts = stackParts(
            STACKED_PARTS.map(part => ({ key: part, height: (day.kcal?.[part] ?? 0) * scale })),
            stacked.height,
            { gap: stacked.segmentGap, radius: stacked.radius },
          );
          return parts.map(part => ({
            group: part.key,
            d: stackedRect(layout.x(index), part.top, layout.mark, part.height, part.topRadius, part.bottomRadius),
          }));
        }),
      ),
    );
    const ticks = days
      .map((day, index) => {
        if (day.target === null || day.target <= 0) return '';
        const y = stacked.height - day.target * scale;
        return `M${layout.x(index) - stacked.tickOverhang} ${y}H${layout.x(index) + layout.mark + stacked.tickOverhang}`;
      })
      .join('');
    const empty = days
      .map((day, index) =>
        day.kcal ? '' : roundedRect(layout.x(index), stacked.height - stacked.emptyHeight, layout.mark, stacked.emptyHeight - stroke.hairline, stacked.radius),
      )
      .join('');
    return { layout, groups, ticks, empty };
  }, [days, width]);

  if (width <= 0) return <View style={styles.frame} />;
  const { layout } = drawing;
  return (
    <View style={[styles.frame, { width }]} pointerEvents="none">
      <Svg width={width} height={stacked.height} style={StyleSheet.absoluteFill}>
        {selectedIndex !== null && selectedIndex < days.length ? (
          <Path
            d={roundedRect(layout.slot * selectedIndex, 0, layout.slot, stacked.height, bars.bandRadius)}
            fill={palette.band}
            stroke={palette.selection}
            strokeWidth={stroke.hairline}
          />
        ) : null}
        <Path d={drawing.empty} fill="none" stroke={palette.emptyStroke} strokeWidth={stroke.hairline} strokeDasharray={[stacked.dash, stacked.dash]} />
      </Svg>
      {drawing.groups.map((paths, group) =>
        paths.length === 0 ? null : (
          <Animated.View
            key={group}
            style={[
              StyleSheet.absoluteFill,
              { transform: [{ translateY: rise[group]?.interpolate({ inputRange: [0, 1], outputRange: [0, stacked.height] }) ?? 0 }] },
            ]}
          >
            <Svg width={width} height={stacked.height}>
              {paths.map(path => (
                <Path key={path.group} d={path.d} fill={palette[path.group]} />
              ))}
            </Svg>
          </Animated.View>
        ),
      )}
      <Svg width={width} height={stacked.height} style={StyleSheet.absoluteFill}>
        <Path d={drawing.ticks} stroke={palette.goalTick} strokeWidth={stacked.tickWidth} strokeLinecap="round" />
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { height: stacked.height, overflow: 'hidden' },
});
