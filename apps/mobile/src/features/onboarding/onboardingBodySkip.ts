// apps/mobile/src/features/onboarding/onboardingBodySkip.ts
// CP-N3.4 (C11) — Caminho ÚNICO de "seguir sem corpo": o "Pular por agora" da
// tela de corpo e a recusa do consentimento de dados de saúde (que pula a
// tela de corpo). Grava só o sistema de unidades e abre as metas
// (OnboardingMacros), que concluem o onboarding sem dados do corpo.

import { getLocales } from 'expo-localization';

import { useOnboardingStore } from '../../store/onboarding.store';

export type OnboardingUnitSystem = 'metric' | 'imperial';

/** Unidade padrão do aparelho (en-US = imperial; o resto, métrico). */
export function getDefaultOnboardingUnitSystem(): OnboardingUnitSystem {
  return getLocales()[0]?.languageTag === 'en-US' ? 'imperial' : 'metric';
}

export function skipOnboardingBody(
  navigation: { navigate: (screen: 'OnboardingMacros') => void },
  unitSystem?: OnboardingUnitSystem,
): void {
  const store = useOnboardingStore.getState();
  store.setUnitSystem(unitSystem ?? store.unitSystem ?? getDefaultOnboardingUnitSystem());
  navigation.navigate('OnboardingMacros');
}
