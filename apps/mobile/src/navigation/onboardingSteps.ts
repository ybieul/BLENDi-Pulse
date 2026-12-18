// apps/mobile/src/navigation/onboardingSteps.ts
// CP-N3.4 — Ordem dos passos do onboarding (indicador de progresso): fonte
// única do total e do número de cada tela. Antes cada tela tinha o seu
// `step={n}` solto e o OnboardingLayout um TOTAL_STEPS = 5 fixo (risco C11).
//
// Plano alimentar logo depois do objetivo (é uma pergunta de "para que você
// vai usar o app", como o objetivo, e decide o card do fim); consentimento de
// dados de saúde entre a dieta e o corpo — antes de pedir qualquer dado do
// corpo, e a recusa pula o corpo. "Montando seu plano" fica fora do indicador.

import type { OnboardingStackParamList } from './types';

export const ONBOARDING_STEP_ROUTES = [
  'OnboardingModel',
  'OnboardingGoal',
  'OnboardingPlanFollowing',
  'OnboardingDiet',
  'OnboardingHealthConsent',
  'OnboardingBody',
  'OnboardingMacros',
] as const satisfies ReadonlyArray<keyof OnboardingStackParamList>;

export type OnboardingStepRoute = (typeof ONBOARDING_STEP_ROUTES)[number];

export const ONBOARDING_TOTAL_STEPS = ONBOARDING_STEP_ROUTES.length;

/** Número do passo (1…total) da tela no indicador. */
export function onboardingStepOf(route: OnboardingStepRoute): number {
  return ONBOARDING_STEP_ROUTES.indexOf(route) + 1;
}

/** Primeiro passo: o voltar dele sai do onboarding (volta para o login). */
export const ONBOARDING_FIRST_STEP = onboardingStepOf(ONBOARDING_STEP_ROUTES[0]);
