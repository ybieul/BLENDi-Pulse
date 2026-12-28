// CP-N4.4 — Uma gota por dia, cheia até a fração da meta (cheia = meta
// batida). Dia sem meta e sem água = só o contorno. Tudo num <Svg>; o
// enchimento é o contorno cortado no nível (sem ClipPath).
import { memo, useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Defs, Path } from 'react-native-svg';
import { dataviz } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { clipBelow, columnLayout, dropOutline, polygon } from './chartGeometry';
import { SvgGradient, useSvgId } from './SvgPatterns';

const { drop } = dataviz.report;

export interface WaterDropsProps {
  /** Água ÷ meta de cada dia; null = sem nada. */
  ratios: ReadonlyArray<number | null>;
  width: number;
}

export function waterDropsHeight(count: number, width: number): number {
  const layout = columnLayout(count, width, { gapRatio: drop.gapRatio, minWidth: 0, maxWidth: drop.maxWidth });
  return layout.mark * drop.ratio;
}

export const WaterDrops = memo(function WaterDrops({ ratios, width }: WaterDropsProps) {
  const { dataviz: palette } = useColors();
  const gradientId = useSvgId('drops');
  const drawing = useMemo(() => {
    const layout = columnLayout(ratios.length, width, { gapRatio: drop.gapRatio, minWidth: 0, maxWidth: drop.maxWidth });
    const height = layout.mark * drop.ratio;
    const outlines = ratios.map((_, index) => dropOutline(layout.x(index), 0, layout.mark, height, drop.shoulder, drop.samples));
    return {
      height,
      track: outlines.map(polygon).join(''),
      fill: outlines
        .map((outline, index) => {
          const ratio = Math.min(1, Math.max(0, ratios[index] ?? 0));
          return ratio > 0 ? polygon(clipBelow(outline, height * (1 - ratio))) : '';
        })
        .join(''),
    };
  }, [ratios, width]);

  if (width <= 0) return null;
  return (
    <View pointerEvents="none" style={{ width, height: drawing.height }}>
      <Svg width={width} height={drawing.height}>
        <Defs>
          <SvgGradient id={gradientId} colors={palette.waterGradient} length={drawing.height} direction="up" />
        </Defs>
        <Path d={drawing.track} fill={palette.waterTrack} />
        <Path d={drawing.fill} fill={`url(#${gradientId})`} />
      </Svg>
    </View>
  );
});
