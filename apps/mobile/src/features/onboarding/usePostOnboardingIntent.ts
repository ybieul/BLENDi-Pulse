// apps/mobile/src/features/onboarding/usePostOnboardingIntent.ts
// CP-N3.4 — A Home consome a intenção deixada pelo fim do onboarding
// ("Cadastrar minha dieta agora"): abre a Minha dieta (rota DietPlan do
// Diário) com o Diário embaixo (initial: false), como o card "Hoje" faz.

import { useEffect } from 'react';

import type { AppTabNavigationProp } from '../../navigation/types';
import { useAuthStore } from '../../store/auth.store';
import { takePostOnboardingIntent } from './postOnboardingIntent';

export function usePostOnboardingIntent(navigation: Pick<AppTabNavigationProp<'Home'>, 'navigate'>): void {
  const userId = useAuthStore((state) => state.user?.id ?? null);

  useEffect(() => {
    if (takePostOnboardingIntent(userId) === 'dietPlan') {
      navigation.navigate('Track', { screen: 'DietPlan', initial: false });
    }
    // Uma vez por montagem da Home (a intenção é apagada ao ler).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
