// CP-R2 — Anel do timer do Blend e os pontos de passo:
// • TimerRing: trilho + arco que ANDA até a fração nova (animação curta de
//   surface.motion.timerRingMs), brilho suave atrás e o conteúdo no centro.
//   tone 'running' = degradê do tema; 'done' = verde; 'idle' = arco cheio no
//   tom apagado (pronto ou parado). Não conta tempo: a fração vem pronta.
// • StepDots: um traço por passo, os feitos e o atual cheios.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import { borderRadius, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { RadialGlow } from '../dataviz/RadialGlow';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const GLOW_CENTER = 1 / 2;

export type TimerRingTone = 'running' | 'done' | 'idle';

export interface TimerRingProps {
  /** Parte cheia do arco (0..1). */
  fraction: number;
  tone: TimerRingTone;
  size?: number;
  children?: ReactNode;
  testID?: string;
}

function clamp(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

export function TimerRing({ fraction, tone, size = surface.timer.size, children, testID }: TimerRingProps) {
  const palette = useColors().surface;
  const id = `timer${useId().replace(/\W/g, '')}`;
  const stroke = surface.timer.stroke;
  const radius = Math.max(0, (size - stroke) / 2);
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  const target = circumference * (1 - clamp(fraction));
  const offset = useRef(new Animated.Value(target)).current;

  useEffect(() => {
    const animation = Animated.timing(offset, {
      toValue: target,
      duration: surface.motion.timerRingMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [offset, target]);

  const solid = tone === 'done' ? palette.tones.green.fg : palette.radioOff;
  const glowSize = size * surface.timer.glowScale;

  return (
    <View testID={testID} style={[styles.box, { width: size, height: size }]}>
      <View pointerEvents="none" style={[styles.glow, { width: glowSize, height: glowSize, borderRadius: glowSize }]}>
        <RadialGlow glow={palette.timerGlow} originX={GLOW_CENTER} originY={GLOW_CENTER} radius={GLOW_CENTER} />
      </View>
      <Svg width={size} height={size}>
        <Defs>
          <SvgGradient id={id} x1={0} y1={0} x2={1} y2={1}>
            {palette.timerRing.colors.map((stopColor, index) => (
              <Stop key={stopColor} offset={index / Math.max(1, palette.timerRing.colors.length - 1)} stopColor={stopColor} />
            ))}
          </SvgGradient>
        </Defs>
        <Circle cx={center} cy={center} r={radius} fill="none" stroke={palette.track} strokeWidth={stroke} />
        <AnimatedCircle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={tone === 'running' ? `url(#${id})` : solid}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(${surface.ring.startRotation} ${center} ${center})`}
        />
      </Svg>
      {children ? (
        <View pointerEvents="none" style={styles.center}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

export interface StepDotsProps {
  total: number;
  /** Índice do passo atual (0..total-1): ele e os anteriores ficam cheios. */
  current: number;
  testID?: string;
}

export function StepDots({ total, current, testID }: StepDotsProps) {
  const palette = useColors().surface;
  return (
    <View testID={testID} style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: total }, (_, index) => (
        <View
          key={index}
          testID={testID ? `${testID}-${index}` : undefined}
          style={[styles.dot, { backgroundColor: index <= current ? palette.carouselDotOn : palette.track }]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  glow: { position: 'absolute', overflow: 'hidden' },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm },
  dot: { width: surface.timer.dotWidth, height: surface.timer.dotHeight, borderRadius: borderRadius.full },
});
