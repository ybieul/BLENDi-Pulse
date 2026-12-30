// CP-R2 — Timer do Blend sobre o TimerRing do kit. A contagem é a mesma de
// antes (este componente conta; o anel só desenha a fração): degradê
// enquanto bate, verde com ✓ no fim, arco apagado pronto ou parado. Dígitos
// em DM Mono como no mockup.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text } from 'react-native';
import { fontWeights, fonts, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { AppIcon, TimerRing, type TimerRingTone } from '../surface';

const MS_PER_SECOND = 1000;

export type TimerCircleStatus = 'ready' | 'running' | 'completed' | 'stopped';

export interface TimerCircleProps {
  duration: number;
  status: TimerCircleStatus;
  onComplete: () => void;
  size?: number;
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function TimerCircle({
  duration,
  status,
  onComplete,
  size = surface.timer.size,
}: TimerCircleProps) {
  const colors = useColors();
  const palette = colors.surface;

  const { t } = useAppTranslation();

  const [remainingSeconds, setRemainingSeconds] = useState(duration);

  const totalDurationRef = useRef(duration);
  const remainingSecondsRef = useRef(duration);
  const previousStatusRef = useRef<TimerCircleStatus>(status);
  const completionTriggeredRef = useRef(false);
  const onCompleteRef = useRef(onComplete);

  const pulseScale = useRef(new Animated.Value(1)).current;
  const completionScale = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (status === 'running') {
      if (previousStatusRef.current !== 'running') {
        totalDurationRef.current = duration;
        remainingSecondsRef.current = duration;
        setRemainingSeconds(duration);
        completionTriggeredRef.current = false;
      }
    } else {
      remainingSecondsRef.current = duration;
      setRemainingSeconds(duration);

      if (status === 'ready') {
        totalDurationRef.current = duration;
        completionTriggeredRef.current = false;
      }
    }

    if (status !== 'completed') {
      completionScale.setValue(0);
    }

    previousStatusRef.current = status;
  }, [completionScale, duration, status]);

  useEffect(() => {
    if (status !== 'running') {
      return undefined;
    }

    const intervalId = setInterval(() => {
      Animated.sequence([
        Animated.timing(pulseScale, {
          toValue: surface.motion.timerPulseScale,
          duration: surface.motion.timerPulseMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulseScale, {
          toValue: 1,
          duration: surface.motion.timerPulseMs,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start();

      const nextRemainingSeconds = Math.max(remainingSecondsRef.current - 1, 0);
      remainingSecondsRef.current = nextRemainingSeconds;
      setRemainingSeconds(nextRemainingSeconds);

      if (nextRemainingSeconds === 0 && !completionTriggeredRef.current) {
        completionTriggeredRef.current = true;
        clearInterval(intervalId);
        onCompleteRef.current();
      }
    }, MS_PER_SECOND);

    return () => {
      clearInterval(intervalId);
    };
  }, [pulseScale, status]);

  const progress = (() => {
    if (status === 'completed') {
      return 0;
    }

    if (status === 'running') {
      if (totalDurationRef.current <= 0) {
        return 0;
      }

      return Math.max(0, Math.min(remainingSeconds / totalDurationRef.current, 1));
    }

    return 1;
  })();

  useEffect(() => {
    if (status !== 'completed') {
      return undefined;
    }

    completionScale.setValue(0);

    const animation = Animated.sequence([
      Animated.spring(completionScale, {
        toValue: surface.motion.timerDoneScale,
        ...surface.motion.timerDoneSpringUp,
        useNativeDriver: true,
      }),
      Animated.spring(completionScale, {
        toValue: 1,
        ...surface.motion.timerDoneSpringDown,
        useNativeDriver: true,
      }),
    ]);

    animation.start();

    return () => {
      animation.stop();
    };
  }, [completionScale, status]);

  // Concluído: anel cheio em verde (antes o arco sumia e só o ✓ ficava).
  const tone: TimerRingTone = status === 'running' ? 'running' : status === 'completed' ? 'done' : 'idle';
  const fraction = status === 'completed' ? 1 : progress;

  const statusLabel = status === 'completed'
    ? t('blend.done')
    : status === 'running'
      ? t('blend.blending')
      : t('blend.ready');

  const statusLabelColor = status === 'completed'
    ? palette.tones.green.fg
    : status === 'running'
      ? palette.accentText
      : colors.text.secondary;

  const iconSize = Math.round(size * surface.timer.doneIconRatio);

  return (
    <TimerRing fraction={fraction} tone={tone} size={size} testID="blend-timer-ring">
      {status === 'completed' ? (
        <Animated.View style={{ transform: [{ scale: completionScale }] }}>
          <AppIcon name="check" size={iconSize} color={palette.tones.green.fg} />
        </Animated.View>
      ) : (
        <Animated.View style={{ transform: [{ scale: pulseScale }] }}>
          <Text style={[styles.timerValue, { color: colors.text.primary }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
            {formatDuration(remainingSeconds)}
          </Text>
        </Animated.View>
      )}

      <Text style={[styles.statusLabel, { color: statusLabelColor }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
        {statusLabel}
      </Text>
    </TimerRing>
  );
}

const styles = StyleSheet.create({
  timerValue: {
    fontFamily: fonts.mono,
    fontSize: surface.timer.digits,
    lineHeight: surface.timer.digitsLineHeight,
    fontWeight: fontWeights.medium,
    fontVariant: ['tabular-nums'],
  },
  statusLabel: {
    marginTop: spacing.md,
    fontFamily: fonts.body,
    fontSize: surface.timer.label,
    fontWeight: fontWeights.medium,
  },
});
