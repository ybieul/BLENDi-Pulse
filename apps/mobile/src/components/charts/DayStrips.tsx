// CP-N4.1 — Faixa de traços, um por dia, na escala sequencial do tema.
// null = sem registro (traço vazado). Os passos mais altos ganham um halo.
import { memo, useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SEQUENTIAL_STEPS, dataviz } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { columnLayout, groupPaths, roundedRect } from './chartGeometry';

const { strips, stroke } = dataviz;
const EMPTY = -1;
const TOP_STEP = SEQUENTIAL_STEPS - 1;

export interface DayStripsProps {
  /** Passo 0…SEQUENTIAL_STEPS − 1 de cada dia. */
  steps: ReadonlyArray<number | null>;
  width: number;
}

export const DayStrips = memo(function DayStrips({ steps, width }: DayStripsProps) {
  const { dataviz: palette } = useColors();
  const height = strips.height + strips.halo * 2;

  const { paths, halo } = useMemo(() => {
    const layout = columnLayout(steps.length, width, {
      gapRatio: strips.gapRatio,
      minWidth: strips.minCellWidth,
      maxWidth: strips.maxCellWidth,
    });
    const cell = (index: number, grow = 0) =>
      roundedRect(layout.x(index) - grow, strips.halo - grow, layout.mark + grow * 2, strips.height + grow * 2, strips.radius);
    return {
      paths: groupPaths(steps.map((step, index) => ({ group: step ?? EMPTY, d: cell(index) }))),
      halo: steps.map((step, index) => (step === TOP_STEP ? cell(index, strips.halo) : '')).join(''),
    };
  }, [steps, width]);

  if (width <= 0) return <View style={{ height }} />;
  return (
    <Svg width={width} height={height}>
      <Path d={halo} fill={palette.glow} />
      {paths.map(({ group, d }) =>
        group === EMPTY ? (
          <Path key={group} d={d} fill={palette.empty} stroke={palette.emptyStroke} strokeWidth={stroke.hairline / 2} />
        ) : (
          <Path key={group} d={d} fill={palette.sequential[group]} />
        ),
      )}
    </Svg>
  );
});
