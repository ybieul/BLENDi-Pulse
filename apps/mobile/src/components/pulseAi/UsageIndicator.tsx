// Contador das mensagens grátis do dia no Pulse AI (pontos + "N restantes").
// CP-R2: cores e medidas do kit; a animação do ponto gasto é a de antes, com
// os valores em surface.motion. Some com o limite batido (o campo avisa).
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { FREE_PULSE_AI_MESSAGES_PER_DAY, fontWeights, fonts, sizes, spacing, surface } from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

const DOT_SIZE = surface.usage.dot;
const ANIMATION_FADE_START = surface.motion.usageDotFadeStart;
const ANIMATION_SCALE_START = surface.motion.usageDotScaleStart;
const ANIMATION_DURATION_MS = surface.motion.usageDotMs;

interface DotAnimation {
  opacity: Animated.Value;
  scale: Animated.Value;
}

export interface UsageIndicatorProps {
  usageRemaining: number | null;
}

function clampUsageRemaining(usageRemaining: number): number {
  return Math.max(0, Math.min(FREE_PULSE_AI_MESSAGES_PER_DAY, usageRemaining));
}

function buildDotAnimations(): DotAnimation[] {
  return Array.from({ length: FREE_PULSE_AI_MESSAGES_PER_DAY }, () => ({
    opacity: new Animated.Value(1),
    scale: new Animated.Value(1),
  }));
}

export function UsageIndicator({ usageRemaining }: UsageIndicatorProps) {
  const palette = useColors().surface;

  const { t } = useAppTranslation();
  const dotAnimations = useRef(buildDotAnimations()).current;
  const previousUsedCount = useRef<number | null>(null);
  const clampedRemaining = usageRemaining == null ? FREE_PULSE_AI_MESSAGES_PER_DAY : clampUsageRemaining(usageRemaining);
  const usedCount = FREE_PULSE_AI_MESSAGES_PER_DAY - clampedRemaining;
  const shouldRender = usageRemaining != null && clampedRemaining > 0;

  useEffect(() => {
    if (usageRemaining == null) {
      previousUsedCount.current = null;
      return;
    }

    if (previousUsedCount.current == null) {
      previousUsedCount.current = usedCount;
      return;
    }

    if (previousUsedCount.current === usedCount) {
      return;
    }

    const startIndex = Math.min(previousUsedCount.current, usedCount);
    const endIndex = Math.max(previousUsedCount.current, usedCount);

    for (let index = startIndex; index < endIndex; index += 1) {
      const animation = dotAnimations[index];

      animation.opacity.stopAnimation();
      animation.scale.stopAnimation();
      animation.opacity.setValue(ANIMATION_FADE_START);
      animation.scale.setValue(ANIMATION_SCALE_START);

      Animated.parallel([
        Animated.timing(animation.opacity, {
          toValue: 1,
          duration: ANIMATION_DURATION_MS,
          useNativeDriver: true,
        }),
        Animated.spring(animation.scale, { toValue: 1, ...surface.motion.usageDotSpring, useNativeDriver: true }),
      ]).start();
    }

    previousUsedCount.current = usedCount;
  }, [dotAnimations, usageRemaining, usedCount]);

  if (!shouldRender) {
    return null;
  }

  return (
    <View style={styles.container} testID="pulse-ai-usage">
      <View style={styles.dotsRow}>
        {dotAnimations.map((animation, index) => {
          const isUsed = index < usedCount;

          return (
            <Animated.View
              key={`usage-dot-${index}`}
              style={{
                opacity: animation.opacity,
                transform: [{ scale: animation.scale }],
              }}
            >
              <View
                style={[
                  styles.dot,
                  isUsed
                    ? { backgroundColor: palette.accentText, borderColor: palette.accentText }
                    : { borderColor: palette.radioOff },
                ]}
              />
            </Animated.View>
          );
        })}
      </View>

      <Text style={[styles.label, { color: palette.textMuted }]}>{t('pulseAi.queriesRemaining', { count: clampedRemaining })}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: surface.screen.paddingX,
    paddingBottom: spacing.sm,
  },
  dotsRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: DOT_SIZE, height: DOT_SIZE, borderRadius: DOT_SIZE / 2, borderWidth: sizes.hairline },
  label: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.medium },
});
