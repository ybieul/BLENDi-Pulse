// CP-R3 — As telas da rodada 3 (entrada, onboarding, paywall, conta e
// consentimento, Tutoriais) não fazem parte do tour: o roteiro só passa pelas
// abas e pelas telas da dieta. Este teste falha se:
//   1. alguma tela da rodada 3 passar a marcar uma âncora (o tour não roda
//      nessas telas; uma âncora aqui ficaria sem etapa);
//   2. alguma etapa do roteiro apontar para uma rota da rodada 3;
//   3. alguma âncora do roteiro deixar de ser marcada em algum arquivo do app
//      (a troca de AuthInput por TextField e as remoções de arquivos desta
//      rodada não podem levar uma âncora junto).
// Os ids são lidos pela árvore do TypeScript (testUtils/tutorialAnchorIds.ts).
import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

import { TUTORIAL_CONTENT, parseTutorialContent } from '@blendi/shared';

import { tutorialAnchorIdsInFile } from '../../testUtils/tutorialAnchorIds';

const SRC = join(__dirname, '..', '..');

/** Arquivos (a partir de src/) redesenhados na rodada 3. */
const ROUND_3_FILES = [
  'screens/auth/LoginScreen.tsx',
  'screens/auth/RegisterScreen.tsx',
  'screens/auth/VerifyOtpScreen.tsx',
  'screens/auth/ForgotPasswordScreen.tsx',
  'screens/auth/ResetPasswordScreen.tsx',
  'features/onboarding/OnboardingStepLayout.tsx',
  'screens/onboarding/OnboardingModelScreen.tsx',
  'screens/onboarding/OnboardingGoalScreen.tsx',
  'screens/onboarding/OnboardingPlanFollowingScreen.tsx',
  'screens/onboarding/OnboardingDietScreen.tsx',
  'screens/onboarding/OnboardingHealthConsentScreen.tsx',
  'screens/onboarding/OnboardingBodyScreen.tsx',
  'screens/onboarding/OnboardingMacrosScreen.tsx',
  'screens/onboarding/OnboardingBuildingPlanScreen.tsx',
  'screens/UpgradeScreen.tsx',
  'screens/CompleteProfileScreen.tsx',
  'features/consent/HealthDataConsentContent.tsx',
  'features/consent/HealthDataConsentGateScreen.tsx',
  'features/consent/HealthDataPrivacyScreen.tsx',
  'features/tutorial/TutorialsScreen.tsx',
];

/** Rotas da rodada 3 (navigation/types.ts). */
const ROUND_3_ROUTES = new Set([
  'Login',
  'Register',
  'VerifyOtp',
  'ForgotPassword',
  'ResetPassword',
  'OnboardingFlow',
  'OnboardingModel',
  'OnboardingGoal',
  'OnboardingPlanFollowing',
  'OnboardingDiet',
  'OnboardingHealthConsent',
  'OnboardingBody',
  'OnboardingMacros',
  'OnboardingBuildingPlan',
  'Upgrade',
  'CompleteProfile',
  'HealthDataConsentGate',
  'HealthDataPrivacy',
  'Tutorials',
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__mocks__' ? [] : sourceFiles(full);
    return name.endsWith('.tsx') && !name.includes('.test.') ? [relative(SRC, full)] : [];
  });
}

function scriptSteps() {
  const content = parseTutorialContent(TUTORIAL_CONTENT);
  if (!content) throw new Error('roteiro inválido');
  return content.steps;
}

describe('CP-R3 — âncoras do tutorial e as telas da rodada 3', () => {
  it.each(ROUND_3_FILES)('%s não marca âncora do tutorial', (file) => {
    expect([...tutorialAnchorIdsInFile(SRC, file)]).toEqual([]);
  });

  it('nenhuma etapa do roteiro aponta para uma rota da rodada 3', () => {
    const wrong = scriptSteps()
      .filter(step => ROUND_3_ROUTES.has(step.screen))
      .map(step => `${step.id} → ${step.screen}`);
    expect(wrong).toEqual([]);
  });

  it('toda âncora do roteiro continua marcada em algum arquivo do app', () => {
    const marked = new Set(sourceFiles(SRC).flatMap(file => [...tutorialAnchorIdsInFile(SRC, file)]));
    const anchored = scriptSteps().filter(step => step.anchor);
    // Sem isso o teste passaria vazio se a leitura dos arquivos quebrasse.
    expect(anchored.length).toBeGreaterThan(0);
    expect(marked.size).toBeGreaterThan(0);
    const missing = anchored
      .filter(step => step.anchor && !marked.has(step.anchor))
      .map(step => `${step.id} → ${step.anchor}`);
    expect(missing).toEqual([]);
  });
});
