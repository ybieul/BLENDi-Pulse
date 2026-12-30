// CP-R1 — Barra e anel de progresso do redesign (macros no hero, nível,
// missões, calorias restantes). Só desenham: a fração vem pronta (0..1) e o
// texto falado é de quem usa.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import { borderRadius, layoutFractions, surface, type GradientToken } from '@blendi/shared';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END_X = { x: 1, y: 0 };

function clamp(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0;
  return Math.max(0, Math.min(1, fraction));
}

export interface ProgressBarProps {
  fraction: number;
  color?: string;
  gradient?: GradientToken;
  track: string;
  height?: number;
  width?: number;
  /**
   * CP-R2: com uma duração (token de surface.motion), a parte cheia cresce de
   * 0 até a fração ao montar e acompanha quando a fração muda. Sem ela, a
   * barra é estática, como no R1.
   */
  animationMs?: number;
  testID?: string;
}

export function ProgressBar(props: ProgressBarProps) {
  return props.animationMs === undefined ? <StaticProgressBar {...props} /> : <AnimatedProgressBar {...props} animationMs={props.animationMs} />;
}

function StaticProgressBar({ fraction, color, gradient, track, height = surface.bar.macro, width, testID }: ProgressBarProps) {
  const value = clamp(fraction);
  // Largura por flex (sem porcentagem escrita): a parte cheia e a vazia dividem o trilho.
  const fill = { flex: value, height, borderRadius: borderRadius.full };
  return (
    <View
      testID={testID}
      style={[styles.track, { height, backgroundColor: track }, width === undefined ? styles.fullWidth : { width }]}
    >
      {value > 0 ? (
        gradient ? (
          <LinearGradient colors={gradient.colors} start={GRADIENT_START} end={GRADIENT_END_X} style={fill} />
        ) : (
          <View style={[fill, { backgroundColor: color }]} />
        )
      ) : null}
      <View style={{ flex: 1 - value }} />
    </View>
  );
}

// A parte cheia e a vazia dividem o trilho por flex, como na estática; o valor
// animado é a própria fração (0..1), sem escala por cima.
function AnimatedProgressBar({
  fraction,
  color,
  gradient,
  track,
  height = surface.bar.macro,
  width,
  animationMs,
  testID,
}: ProgressBarProps & { animationMs: number }) {
  const value = clamp(fraction);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: value,
      duration: animationMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [animationMs, progress, value]);

  const rest = Animated.subtract(1, progress);
  return (
    <View
      testID={testID}
      style={[styles.track, { height, backgroundColor: track }, width === undefined ? styles.fullWidth : { width }]}
    >
      <Animated.View
        style={[styles.animatedFill, { flex: progress, height, backgroundColor: gradient ? undefined : color }]}
      >
        {gradient ? (
          <LinearGradient colors={gradient.colors} start={GRADIENT_START} end={GRADIENT_END_X} style={StyleSheet.absoluteFill} />
        ) : null}
      </Animated.View>
      <Animated.View style={{ flex: rest }} />
    </View>
  );
}

export interface ProgressRingProps {
  fraction: number;
  size: number;
  stroke: number;
  track: string;
  color?: string;
  gradient?: GradientToken;
  /** No centro do anel (número e rótulo). */
  children?: ReactNode;
  testID?: string;
}

export function ProgressRing({ fraction, size, stroke, track, color, gradient, children, testID }: ProgressRingProps) {
  const id = `ring${useId().replace(/\W/g, '')}`;
  const value = clamp(fraction);
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  return (
    <View testID={testID} style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        {gradient ? (
          <Defs>
            <SvgGradient id={id} x1={0} y1={0} x2={1} y2={1}>
              {gradient.colors.map((stopColor, index) => (
                <Stop key={stopColor} offset={index / Math.max(1, gradient.colors.length - 1)} stopColor={stopColor} />
              ))}
            </SvgGradient>
          </Defs>
        ) : null}
        <Circle cx={center} cy={center} r={radius} fill="none" stroke={track} strokeWidth={stroke} />
        {value > 0 ? (
          <Circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={gradient ? `url(#${id})` : color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${value * circumference} ${circumference}`}
            transform={`rotate(${surface.ring.startRotation} ${center} ${center})`}
          />
        ) : null}
      </Svg>
      {children ? <View style={styles.center}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: borderRadius.full, overflow: 'hidden' },
  fullWidth: { width: layoutFractions.full },
  animatedFill: { borderRadius: borderRadius.full, overflow: 'hidden' },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});
