// CP-N4.1 — Barras por dia com a FAIXA da meta de cada dia atrás. A faixa é em
// degraus: a meta muda de um dia para o outro (dieta por tipo de dia, troca de
// modo). Dia sem registro = traço vertical tracejado, nunca uma barra zerada.
//
// Desempenho: as barras de cada cor viram um <Path>, repartidas em poucos
// grupos que sobem em sequência só com `transform` (driver nativo).
import { memo, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { dataviz, type CalorieBand, type CalorieBandStatus } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { columnLayout, groupPaths, roundedRect } from './chartGeometry';

const { bars, motion, stroke } = dataviz;

export interface DailyBar {
  key: string;
  /** null = sem registro. */
  value: number | null;
  band: CalorieBand | null;
  status: CalorieBandStatus | null;
}

export interface DailyBarsWithBandProps {
  days: readonly DailyBar[];
  width: number;
  selectedIndex?: number | null;
  /** false = já no lugar (exemplo bloqueado). */
  animate?: boolean;
}

/** 1 = embaixo, 0 = no lugar. Com "Reduzir movimento" (ou sem resposta) vai direto ao lugar. */
function useRise(count: number, enabled: boolean): Animated.Value[] {
  const [values] = useState(() => Array.from({ length: motion.groups }, () => new Animated.Value(enabled ? 1 : 0)));
  useEffect(() => {
    if (!enabled || count === 0) return undefined;
    let active = true;
    let running: Animated.CompositeAnimation | null = null;
    const settle = () => values.forEach(value => value.setValue(0));
    values.forEach(value => value.setValue(1));
    AccessibilityInfo.isReduceMotionEnabled()
      .then(reduced => {
        if (!active) return;
        if (reduced) {
          settle();
          return;
        }
        running = Animated.stagger(
          motion.staggerMs,
          values.map(value =>
            Animated.timing(value, { toValue: 0, duration: motion.riseMs, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          ),
        );
        running.start();
      })
      .catch(() => {
        if (active) settle();
      });
    return () => {
      active = false;
      running?.stop();
      settle();
    };
  }, [count, enabled, values]);
  return values;
}

export const DailyBarsWithBand = memo(function DailyBarsWithBand({
  days,
  width,
  selectedIndex = null,
  animate = true,
}: DailyBarsWithBandProps) {
  const { dataviz: palette } = useColors();
  const rise = useRise(days.length, animate);

  const drawing = useMemo(() => {
    const layout = columnLayout(days.length, width, bars);
    const highest = days.reduce((max, day) => Math.max(max, day.value ?? 0, day.band?.max ?? 0), 0);
    const scale = highest > 0 ? (bars.height * (1 - bars.headroom)) / highest : 0;
    const y = (value: number) => bars.height - value * scale;
    const items = days.map((day, index) => ({
      index,
      group: Math.floor((index * motion.groups) / Math.max(1, days.length)),
      day,
    }));
    return {
      layout,
      band: items
        .map(({ day, index }) =>
          day.band ? roundedRect(layout.slot * index, y(day.band.max), layout.slot, y(day.band.min) - y(day.band.max), 0) : '',
        )
        .join(''),
      empty: items
        .filter(({ day }) => day.value === null)
        .map(({ index }) => `M${layout.center(index)} ${bars.height}V${bars.height - bars.emptyHeight}`)
        .join(''),
      groups: Array.from({ length: motion.groups }, (_, group) =>
        groupPaths(
          items
            .filter(item => item.group === group && item.day.value !== null)
            .map(({ day, index }) => {
              const top = y(day.value ?? 0);
              return {
                group: day.status ?? 'below',
                d: roundedRect(layout.x(index), top, layout.mark, bars.height - top, bars.radius, true),
              };
            }),
        ),
      ),
    };
  }, [days, width]);

  if (width <= 0) return <View style={styles.frame} />;
  const { layout } = drawing;
  return (
    <View style={[styles.frame, { width }]} pointerEvents="none">
      <Svg width={width} height={bars.height} style={StyleSheet.absoluteFill}>
        <Path d={drawing.band} fill={palette.band} />
        {selectedIndex !== null && selectedIndex < days.length ? (
          <Path
            d={roundedRect(layout.slot * selectedIndex, 0, layout.slot, bars.height, bars.bandRadius)}
            fill={palette.band}
            stroke={palette.selection}
            strokeWidth={stroke.hairline}
          />
        ) : null}
        <Path d={drawing.empty} stroke={palette.emptyStroke} strokeWidth={stroke.selection} strokeDasharray={[bars.dash, bars.dash]} />
      </Svg>
      {drawing.groups.map((paths, group) =>
        paths.length === 0 ? null : (
          <Animated.View
            key={group}
            style={[
              StyleSheet.absoluteFill,
              { transform: [{ translateY: rise[group]?.interpolate({ inputRange: [0, 1], outputRange: [0, bars.height] }) ?? 0 }] },
            ]}
          >
            <Svg width={width} height={bars.height}>
              {paths.map(path => (
                <Path key={path.group} d={path.d} fill={palette[path.group]} />
              ))}
            </Svg>
          </Animated.View>
        ),
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { height: bars.height, overflow: 'hidden' },
});
