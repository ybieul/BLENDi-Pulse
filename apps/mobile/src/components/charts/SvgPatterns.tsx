// CP-N4.2 — Peças de SVG do kit: listrado (Pulei, blends) e degradê vertical
// (cápsulas de água, barra da refeição). O id é global no SVG: único por
// instância (useSvgId), como no RadialGlow.
import { useId } from 'react';
import { LinearGradient, Pattern, Rect, Stop } from 'react-native-svg';
import { dataviz } from '@blendi/shared';

const { stripes } = dataviz;

export function useSvgId(prefix: string): string {
  return `${prefix}${useId().replace(/\W/g, '')}`;
}

/** Listras inclinadas `stripe` sobre `base` (vai dentro de <Defs>). */
export function StripePattern({ id, stripe, base }: { id: string; stripe: string; base: string }) {
  const size = stripes.width + stripes.gap;
  return (
    <Pattern id={id} patternUnits="userSpaceOnUse" width={size} height={size} patternTransform={`rotate(${stripes.angle})`}>
      <Rect width={size} height={size} fill={base} />
      <Rect width={stripes.width} height={size} fill={stripe} />
    </Pattern>
  );
}

/**
 * Degradê de `from` a `to` (vai dentro de <Defs>). Vertical de baixo (from)
 * para cima (to) na altura `length`, ou horizontal da esquerda para a direita.
 */
export function SvgGradient({
  id,
  colors,
  length,
  direction,
}: {
  id: string;
  colors: readonly [string, string];
  length: number;
  direction: 'up' | 'right';
}) {
  const vertical = direction === 'up';
  return (
    <LinearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={0}
      y1={vertical ? length : 0}
      x2={vertical ? 0 : length}
      y2={0}
    >
      <Stop offset={0} stopColor={colors[0]} />
      <Stop offset={1} stopColor={colors[1]} />
    </LinearGradient>
  );
}
