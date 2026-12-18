// apps/mobile/src/features/onboarding/useOnboardingEntryAnimation.ts
// CP-N3.4 — Entrada das telas novas do onboarding (aparece subindo), igual às
// telas que já existiam, sem número solto em cada tela.

import { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';

import { spacing } from '@blendi/shared';

/** Mesma duração da entrada das outras telas do onboarding. */
export const ONBOARDING_ENTRY_DURATION_MS = 350;
const ENTRY_OFFSET = spacing['2xl'];

export function useOnboardingEntryAnimation() {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(ENTRY_OFFSET)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: ONBOARDING_ENTRY_DURATION_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: ONBOARDING_ENTRY_DURATION_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacity, translateY]);

  return { opacity, translateY };
}
