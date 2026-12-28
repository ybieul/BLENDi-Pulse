// CP-N4.2 — Barras horizontais finas: o quanto de uma refeição foi seguida
// (degradê) e a divisão refeições × blends (cheio × listrado).
import { memo } from 'react';
import { View } from 'react-native';
import Svg, { ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { dataviz } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { roundedRect } from './chartGeometry';
import { StripePattern, SvgGradient, useSvgId } from './SvgPatterns';

const { meter } = dataviz;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Trilho com a parte `ratio` (0–1) preenchida pelo degradê. */
export const GradientMeter = memo(function GradientMeter({ ratio, width }: { ratio: number; width: number }) {
  const { dataviz: palette } = useColors();
  const id = useSvgId('meter');
  if (width <= 0) return <View style={{ height: meter.height }} />;
  const filled = width * clamp01(ratio);
  return (
    <Svg width={width} height={meter.height}>
      <Defs>
        <SvgGradient id={id} colors={palette.progressGradient} length={width} direction="right" />
      </Defs>
      <Path d={roundedRect(0, 0, width, meter.height, meter.radius)} fill={palette.progressTrack} />
      {filled > 0 ? <Path d={roundedRect(0, 0, filled, meter.height, meter.radius)} fill={`url(#${id})`} /> : null}
    </Svg>
  );
});

/** Duas partes numa barra só: `share` (0–1) listrada à direita, o resto cheio à esquerda. */
export const SplitMeter = memo(function SplitMeter({ share, width }: { share: number; width: number }) {
  const { dataviz: palette } = useColors();
  const clipId = useSvgId('split');
  const stripeId = useSvgId('splitStripes');
  if (width <= 0) return <View style={{ height: meter.shareHeight }} />;
  const right = width * clamp01(share);
  const left = width - right;
  return (
    <Svg width={width} height={meter.shareHeight}>
      <Defs>
        <ClipPath id={clipId}>
          <Path d={roundedRect(0, 0, width, meter.shareHeight, meter.shareHeight / 2)} />
        </ClipPath>
        <StripePattern id={stripeId} stripe={palette.shareBlendStripe} base={palette.progressTrack} />
      </Defs>
      <G clipPath={`url(#${clipId})`}>
        <Rect x={0} y={0} width={left} height={meter.shareHeight} fill={palette.shareMeals} />
        <Rect x={left} y={0} width={right} height={meter.shareHeight} fill={`url(#${stripeId})`} />
      </G>
    </Svg>
  );
});
