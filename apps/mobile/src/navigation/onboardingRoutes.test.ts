// Guarda de fiação do onboarding (CP-N3.4 — ordem: Model, Goal, Plano
// alimentar, Diet, Consentimento, Body, Macros, e depois a tela "Montando seu
// plano", fora do indicador de passos):
// rota registrada no navigator e nos tipos, e instrumentada pelo listener de
// screen_viewed do App.tsx. Lê o código-fonte porque o navigator real exige
// NavigationContainer + native-stack, e a regressão que interessa aqui é
// "esqueci de registrar a rota nova", não o comportamento do React Navigation.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (relativePath: string) => readFileSync(join(__dirname, '..', '..', relativePath), 'utf8');

import { ONBOARDING_STEP_ROUTES, ONBOARDING_TOTAL_STEPS, onboardingStepOf } from './onboardingSteps';

const STEP_ROUTES = [
  'OnboardingModel',
  'OnboardingGoal',
  'OnboardingPlanFollowing',
  'OnboardingDiet',
  'OnboardingHealthConsent',
  'OnboardingBody',
  'OnboardingMacros',
];
const EXPECTED_ORDER = [...STEP_ROUTES, 'OnboardingBuildingPlan'];
describe('rotas do onboarding', () => {
  it('a ordem única dos passos é a esperada (7 passos)', () => {
    expect([...ONBOARDING_STEP_ROUTES]).toEqual(STEP_ROUTES);
    expect(ONBOARDING_TOTAL_STEPS).toBe(STEP_ROUTES.length);
  });

  it('OnboardingNavigator registra as telas na ordem dos passos e depois BuildingPlan', () => {
    const source = read('src/navigation/OnboardingNavigator.tsx');
    const registered = [...source.matchAll(/<Stack\.Screen\s+name="(\w+)"/g)].map((match) => match[1]);
    expect(registered).toEqual(EXPECTED_ORDER);
  });

  it('OnboardingStackParamList tem as 8 rotas (BuildingPlan com parâmetros)', () => {
    const source = read('src/navigation/types.ts');
    const block = /export type OnboardingStackParamList = \{([^}]*)\}/.exec(source)?.[1] ?? '';
    const declared = [...block.matchAll(/^\s*(\w+): (?:undefined|OnboardingBuildingPlanParams)/gm)].map((match) => match[1]);
    expect(declared).toEqual(EXPECTED_ORDER);
  });

  it('BuildingPlan: sem gesto de voltar no iOS', () => {
    const source = read('src/navigation/OnboardingNavigator.tsx');
    expect(source).toMatch(/name="OnboardingBuildingPlan"[\s\S]*?gestureEnabled: false/);
  });

  it('App.tsx: as rotas de onboarding estão em TRACKED_SCREEN_NAMES (screen_viewed)', () => {
    const source = read('App.tsx');
    const block = /const TRACKED_SCREEN_NAMES = new Set\(\[([^\]]*)\]\)/.exec(source)?.[1] ?? '';
    const tracked = [...block.matchAll(/'(\w+)'/g)].map((match) => match[1]);
    // CP-N3.4 (ajuste pós-revisão): TODAS as rotas do onboarding, as duas
    // novas incluídas, estão no catálogo do shared e no screen_viewed.
    expect(tracked.filter((name) => name?.startsWith('Onboarding')).sort()).toEqual([...EXPECTED_ORDER].sort());
  });

  it('cada tela de onboarding usa o próprio passo (onboardingStepOf), sem número solto', () => {
    for (const route of STEP_ROUTES) {
      const source = read(`src/screens/onboarding/${route}Screen.tsx`);
      expect(source).toContain(`step={onboardingStepOf('${route}')}`);
      expect(source).not.toMatch(/step=\{\d/);
    }
    expect(STEP_ROUTES.map((route) => onboardingStepOf(route as (typeof ONBOARDING_STEP_ROUTES)[number]))).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  // CP-R3: o layout dos passos passou a ser o OnboardingStepLayout (o
  // OnboardingLayout saiu); a regra é a mesma — total da ordem única, e o
  // BuildingPlan fora do indicador.
  it('BuildingPlan não entra no indicador de passos (não usa OnboardingStepLayout, cujo total vem da ordem única)', () => {
    expect(read('src/screens/onboarding/OnboardingBuildingPlanScreen.tsx')).not.toContain('OnboardingStepLayout');
    const layout = read('src/features/onboarding/OnboardingStepLayout.tsx');
    expect(layout).toContain('total={ONBOARDING_TOTAL_STEPS}');
    expect(layout).toContain('total: ONBOARDING_TOTAL_STEPS');
  });

  it('goal → plano alimentar → dieta → consentimento → corpo', () => {
    expect(read('src/screens/onboarding/OnboardingGoalScreen.tsx')).toContain("navigation.navigate('OnboardingPlanFollowing')");
    expect(read('src/screens/onboarding/OnboardingPlanFollowingScreen.tsx')).toContain("navigation.navigate('OnboardingDiet')");
    expect(read('src/screens/onboarding/OnboardingDietScreen.tsx')).toContain("navigation.navigate('OnboardingHealthConsent')");
    expect(read('src/screens/onboarding/OnboardingHealthConsentScreen.tsx')).toContain("navigation.navigate('OnboardingBody')");
  });

  it('recusa do consentimento e "Pular por agora" usam o mesmo caminho (skipOnboardingBody)', () => {
    expect(read('src/screens/onboarding/OnboardingHealthConsentScreen.tsx')).toContain('skipOnboardingBody(navigation)');
    expect(read('src/screens/onboarding/OnboardingBodyScreen.tsx')).toContain('skipOnboardingBody(navigation, effectiveUnitSystem)');
  });
});
