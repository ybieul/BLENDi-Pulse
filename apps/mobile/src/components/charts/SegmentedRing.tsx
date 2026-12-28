// CP-N4.4 — Anel de N partes com pontas redondas (capa do relatório: um dia
// por parte). Parte cheia = dia registrado. O que fica no meio vem de fora.
import { memo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { dataviz } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { arc, ringSegments } from './chartGeometry';

const { ring } = dataviz.report;

export interface SegmentedRingProps {
  /** true = parte cheia. */
  segments: readonly boolean[];
  size?: number;
  children?: ReactNode;
  accessibilityLabel: string;
  testID?: string;
}

export const SegmentedRing = memo(function SegmentedRing({ segments, size = ring.size, children, accessibilityLabel, testID }: SegmentedRingProps) {
  const { dataviz: palette } = useColors();
  const center = size / 2;
  const radius = center - ring.thickness / 2;
  const parts = ringSegments(segments.length, radius, ring.thickness, ring.gapTurn);
  const pathOf = (filled: boolean) =>
    parts
      .filter((_, index) => Boolean(segments[index]) === filled)
      .map(([start, end]) => arc(center, center, radius, start, end))
      .join('');

  return (
    <View testID={testID} style={{ width: size, height: size }} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Path d={pathOf(false)} stroke={palette.ringEmpty} strokeWidth={ring.thickness} strokeLinecap="round" fill="none" />
        <Path d={pathOf(true)} stroke={palette.ringLogged} strokeWidth={ring.thickness} strokeLinecap="round" fill="none" />
      </Svg>
      <View style={styles.center} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {children}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});
