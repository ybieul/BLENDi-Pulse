// CP-N4.2 — A linha de pontos de um suplemento: um ponto por dia.
//   tomou tudo  → ponto cheio rosa com brilho;
//   em parte    → meio ponto (metade cheia, contorno);
//   esqueceu    → só o contorno;
//   hoje, falta → contorno tracejado (ainda não conta);
//   fora do stack → pontinho bem pequeno e apagado (não conta).
// A diferença nunca é só a cor: cheio, meio, contorno e tamanho. Cabe numa
// linha até o ponto ficar pequeno demais; aí quebra em mais linhas.
import { memo, useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { dataviz, type SupplementDayState } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { circle, halfCircle, wrapCells } from './chartGeometry';

const { doses, bars } = dataviz;

export interface DoseDotsProps {
  days: readonly SupplementDayState[];
  width: number;
}

export function doseDotsHeight(count: number, width: number): number {
  const { cell, rows } = wrapCells(count, width, doses);
  return rows === 0 ? 0 : cell * rows + doses.rowGap * (rows - 1);
}

export const DoseDots = memo(function DoseDots({ days, width }: DoseDotsProps) {
  const { dataviz: palette } = useColors();
  const drawing = useMemo(() => {
    const { cell, perRow } = wrapCells(days.length, width, doses);
    const parts = { glow: [] as string[], full: [] as string[], half: [] as string[], ring: [] as string[], pending: [] as string[], off: [] as string[] };
    const radius = (cell * doses.dotRatio) / 2;
    days.forEach((state, index) => {
      const column = perRow > 0 ? index % perRow : 0;
      const row = perRow > 0 ? Math.floor(index / perRow) : 0;
      const cx = cell * column + cell / 2;
      const cy = (cell + doses.rowGap) * row + cell / 2;
      switch (state) {
        case 'taken':
          parts.glow.push(circle(cx, cy, Math.min(cell / 2, radius * doses.glowRatio)));
          parts.full.push(circle(cx, cy, radius));
          break;
        case 'partial':
          parts.half.push(halfCircle(cx, cy, radius));
          parts.ring.push(circle(cx, cy, radius - doses.ringWidth / 2));
          break;
        case 'missed':
          parts.ring.push(circle(cx, cy, radius - doses.ringWidth / 2));
          break;
        case 'pending':
          parts.pending.push(circle(cx, cy, radius - doses.ringWidth / 2));
          break;
        case 'notInStack':
          parts.off.push(circle(cx, cy, (cell * doses.offRatio) / 2));
          break;
      }
    });
    const join = (list: string[]) => list.join('');
    return {
      height: doseDotsHeight(days.length, width),
      glow: join(parts.glow),
      full: join(parts.full),
      half: join(parts.half),
      ring: join(parts.ring),
      pending: join(parts.pending),
      off: join(parts.off),
    };
  }, [days, width]);

  if (width <= 0 || days.length === 0) return <View />;
  return (
    <Svg width={width} height={drawing.height} pointerEvents="none">
      <Path d={drawing.glow} fill={palette.doseGlow} />
      <Path d={drawing.off} fill={palette.doseOff} />
      <Path d={drawing.ring} fill="none" stroke={palette.doseMissed} strokeWidth={doses.ringWidth} />
      <Path
        d={drawing.pending}
        fill="none"
        stroke={palette.doseMissed}
        strokeWidth={doses.ringWidth}
        strokeDasharray={[bars.dash / 2, bars.dash / 2]}
      />
      <Path d={drawing.half} fill={palette.doseTaken} />
      <Path d={drawing.full} fill={palette.doseTaken} />
    </Svg>
  );
});
