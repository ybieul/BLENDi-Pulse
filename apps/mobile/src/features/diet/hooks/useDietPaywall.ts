// apps/mobile/src/features/diet/hooks/useDietPaywall.ts
// CP-N3.2 — Paywall das telas da dieta, com o gatilho certo do catálogo
// (paywall_viewed { trigger } sai da tela Upgrade):
//   • cota do grátis (403 plan/pro-required com data.limit 'user_foods' ou
//     'saved_meals', ou "criar" no limite) → 'quota_exhausted';
//   • cadeado de recurso Pro (opção B/C, tipos de dia) → 'pro_feature'.
// Literais nas chamadas de propósito: o teste paywallTriggers.cpN23 confere.
// iOS: feche a folha (Modal) ANTES de abrir o paywall.

import { useCallback } from 'react';
import { useNavigation, type NavigationProp, type ParamListBase } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';

import { invalidateProStatus } from '../../../hooks/useIsPro';
import { openPaywall } from '../../../utils/paywall.utils';
import { isDietServiceError } from '../api/dietServiceError';

export interface DietPaywall {
  openQuotaPaywall: () => void;
  openProFeaturePaywall: () => void;
  /**
   * Trata o 403 plan/pro-required: relê o "é Pro?" e abre o paywall com o
   * gatilho pelo `data.limit` (B6): cota reconhecida ('user_foods' /
   * 'saved_meals') → 'quota_exhausted'; sem cota reconhecida → 'pro_feature'.
   * Devolve true se tratou (a tela mantém o formulário preenchido — E2).
   */
  handleProRequiredError: (error: unknown) => boolean;
}

export function useDietPaywall(): DietPaywall {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const queryClient = useQueryClient();

  const openQuotaPaywall = useCallback(() => openPaywall(navigation, 'quota_exhausted'), [navigation]);
  const openProFeaturePaywall = useCallback(() => openPaywall(navigation, 'pro_feature'), [navigation]);

  const handleProRequiredError = useCallback(
    (error: unknown) => {
      if (!isDietServiceError(error) || !error.isProRequired) return false;
      void invalidateProStatus(queryClient);
      if (error.quota) openPaywall(navigation, 'quota_exhausted');
      else openPaywall(navigation, 'pro_feature');
      return true;
    },
    [navigation, queryClient],
  );

  return { openQuotaPaywall, openProFeaturePaywall, handleProRequiredError };
}
