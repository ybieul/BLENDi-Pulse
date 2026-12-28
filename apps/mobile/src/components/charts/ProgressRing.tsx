// CP-N4.4 — Anel pequeno de progresso (suplementos do relatório: tomou ÷ dias
// no stack). A fração vem pronta; o meio vem de fora.
import { memo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { dataviz } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { arc } from './chartGeometry';

const { smallRing } = dataviz.report;

export interface ProgressRingProps {
  /** 0 a 1 (acima de 1 fica cheio). */
  ratio: number;
  size?: number;
  children?: ReactNode;
  testID?: string;
}

export const ProgressRing = memo(function ProgressRing({ ratio, size = smallRing.size, children, testID }: ProgressRingProps) {
  const { dataviz: palette } = useColors();
  const center = size / 2;
  const radius = center - smallRing.thickness / 2;
  const fill = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  return (
    <View testID={testID} style={{ width: size, height: size }} pointerEvents="none">
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Path d={arc(center, center, radius, 0, 1)} stroke={palette.progressTrack} strokeWidth={smallRing.thickness} fill="none" />
        {fill > 0 ? (
          <Path d={arc(center, center, radius, 0, fill)} stroke={palette.doseTaken} strokeWidth={smallRing.thickness} strokeLinecap="round" fill="none" />
        ) : null}
      </Svg>
      <View style={styles.center}>{children}</View>
    </View>
  );
});

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});
