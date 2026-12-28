// CP-N4.2 — Água por dia: uma cápsula por dia (toda arredondada, trilho azul
// translúcido) que enche de baixo para cima com o degradê claro → azul. Dia
// que bateu a meta: opacidade cheia; abaixo, um pouco apagada (a diferença não
// é só de cor: a altura e a linha da meta contam também). A linha tracejada é
// a meta (média, quando a meta mudou no período). Com 3 meses as cápsulas
// ficam finas, como as barras de calorias.
import { memo, useMemo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Defs, Path } from 'react-native-svg';
import { dataviz } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { capsule, columnLayout, groupPaths, roundedRect } from './chartGeometry';
import { SvgGradient, useSvgId } from './SvgPatterns';
import { riseGroup, useRise } from './useRise';

const { capsules, motion, stroke } = dataviz;

export interface CapsuleDay {
  key: string;
  value: number;
  hit: boolean;
}

export interface CapsuleColumnsProps {
  days: readonly CapsuleDay[];
  width: number;
  /** Altura da linha tracejada da meta (no valor do dia); null sem meta. */
  goal: number | null;
  selectedIndex?: number | null;
  animate?: boolean;
}

export const CapsuleColumns = memo(function CapsuleColumns({
  days,
  width,
  goal,
  selectedIndex = null,
  animate = true,
}: CapsuleColumnsProps) {
  const { dataviz: palette } = useColors();
  const gradientId = useSvgId('water');
  const rise = useRise(days.length, animate);

  const drawing = useMemo(() => {
    const layout = columnLayout(days.length, width, capsules);
    const highest = days.reduce((max, day) => Math.max(max, day.value), goal ?? 0);
    const scale = highest > 0 ? (capsules.height * (1 - capsules.headroom)) / highest : 0;
    const track = days.map((_, index) => capsule(layout.x(index), capsules.height, layout.mark, capsules.height)).join('');
    const groups = Array.from({ length: motion.groups }, (_, group) =>
      groupPaths(
        days
          .map((day, index) => ({ day, index }))
          .filter(({ day, index }) => riseGroup(index, days.length) === group && day.value > 0)
          .map(({ day, index }) => ({
            group: day.hit ? 'hit' : 'below',
            // Cápsula baixa demais ainda é uma cápsula: no mínimo a largura dela.
            d: capsule(layout.x(index), capsules.height, layout.mark, Math.max(layout.mark, day.value * scale)),
          })),
      ),
    );
    return { layout, track, groups, goalY: goal !== null && goal > 0 ? capsules.height - goal * scale : null };
  }, [days, goal, width]);

  if (width <= 0) return <View style={styles.frame} />;
  const { layout } = drawing;
  return (
    <View style={[styles.frame, { width }]} pointerEvents="none">
      <Svg width={width} height={capsules.height} style={StyleSheet.absoluteFill}>
        {selectedIndex !== null && selectedIndex < days.length ? (
          <Path
            d={roundedRect(layout.slot * selectedIndex, 0, layout.slot, capsules.height, dataviz.bars.bandRadius)}
            fill={palette.band}
            stroke={palette.selection}
            strokeWidth={stroke.hairline}
          />
        ) : null}
        <Path d={drawing.track} fill={palette.waterTrack} />
      </Svg>
      {drawing.groups.map((paths, group) =>
        paths.length === 0 ? null : (
          <Animated.View
            key={group}
            style={[
              StyleSheet.absoluteFill,
              { transform: [{ translateY: rise[group]?.interpolate({ inputRange: [0, 1], outputRange: [0, capsules.height] }) ?? 0 }] },
            ]}
          >
            <Svg width={width} height={capsules.height}>
              <Defs>
                <SvgGradient id={`${gradientId}${group}`} colors={palette.waterGradient} length={capsules.height} direction="up" />
              </Defs>
              {paths.map(path => (
                <Path
                  key={path.group}
                  d={path.d}
                  fill={`url(#${gradientId}${group})`}
                  fillOpacity={path.group === 'hit' ? 1 : capsules.belowGoalOpacity}
                />
              ))}
            </Svg>
          </Animated.View>
        ),
      )}
      {drawing.goalY !== null ? (
        <Svg width={width} height={capsules.height} style={StyleSheet.absoluteFill}>
          <Path
            d={`M0 ${drawing.goalY}H${width}`}
            stroke={palette.waterGoalLine}
            strokeWidth={stroke.hairline}
            strokeDasharray={[capsules.goalDash, capsules.goalDash]}
          />
        </Svg>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { height: capsules.height, overflow: 'hidden' },
});
