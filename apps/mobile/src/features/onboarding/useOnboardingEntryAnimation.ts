// apps/mobile/src/features/onboarding/useOnboardingEntryAnimation.ts
// CP-N3.4 — Entrada dos passos do onboarding (aparece subindo).
// CP-R3 — a duração e a distância vêm de surface.motion.stepEntry* (mesmos
// valores de antes: 350 ms e 20); quem usa é o OnboardingStepLayout.

import { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';

import { surface } from '@blendi/shared';

export function useOnboardingEntryAnimation() {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(surface.motion.stepEntryDistance)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: surface.motion.stepEntryMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: surface.motion.stepEntryMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacity, translateY]);

  return { opacity, translateY };
}
