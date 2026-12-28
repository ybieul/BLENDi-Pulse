// CP-N4.1 — Brilho radial ESTÁTICO (fundo da tela e card de destaque). Fica no
// lugar da aurora animada: três degradês em laço por trás de gráficos gastam
// quadro à toa.
import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { dataviz, layoutFractions, type RadialGlowToken } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

export interface RadialGlowProps {
  glow: RadialGlowToken;
  originX: number;
  originY: number;
  radius: number;
}

export function RadialGlow({ glow, originX, originY, radius }: RadialGlowProps) {
  // O id do degradê é global no SVG: único por instância.
  const id = `glow${useId().replace(/\W/g, '')}`;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width={layoutFractions.full} height={layoutFractions.full}>
        <Defs>
          <RadialGradient id={id} cx={originX} cy={originY} r={radius}>
            <Stop offset={0} stopColor={glow.color} stopOpacity={glow.opacity} />
            <Stop offset={1} stopColor={glow.color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={layoutFractions.full} height={layoutFractions.full} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** Brilho do topo da tela. */
export function ScreenGlow() {
  const { dataviz: palette } = useColors();
  return (
    <View style={styles.screen} pointerEvents="none">
      <RadialGlow
        glow={palette.screenGlow}
        originX={dataviz.glow.screenOriginX}
        originY={0}
        radius={dataviz.glow.screenRadius}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { position: 'absolute', top: 0, left: 0, right: 0, height: dataviz.glow.screenHeight },
});
