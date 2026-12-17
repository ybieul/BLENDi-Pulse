// apps/mobile/src/features/diet/hooks/useSaveDietPlan.ts
// CP-N3.2 — Salvar a Minha dieta (PUT /diet-plan inteiro com baseRevision).
// Liga o fluxo puro (model/dietSaveFlow.ts) a rede, cache e rascunho:
//   • valida o rascunho (schema + itens sem conta) com os alimentos carregados;
//   • 'saved' → setQueryData com a RESPOSTA (C3), invalida as dietas por data,
//     esquece a revision do DELETE (D11). Se o rascunho NÃO mudou desde que o
//     corpo saiu, reabre a partir da resposta (isDirty volta a false). Se mudou
//     durante o salvar (M1), REBASEIA: mantém o plan atual e troca só
//     serverPlan, baseRevision e initial — nada do que a pessoa fez some;
//   • 'conflict' → a ativa no cache vira a do servidor; a tela pergunta e, se a
//     pessoa confirmar, chama loadServerVersion(serverPlan) (descarta o rascunho);
//   • 'conflictWithoutServerPlan' → a tela pergunta "Salvar a sua por cima?" e
//     chama save({ overwrite: true }) (PUT sem baseRevision — D11). CP-N3.3:
//     rascunho sem dieta de origem + 404 com data.revision → o fluxo refaz o
//     PUT com ela em silêncio (a revision fica guardada por conta);
//   • 'offline'/'timedOut' → o rascunho fica; o corpo que ficou sem resposta é
//     guardado (lastNetworkFailedBody): num 409 seguinte com esse conteúdo no
//     servidor, o fluxo rebaseia em silêncio (M5);
//   • 'busy' → já há um salvar em andamento (toque duplo — B1): a tela ignora.
// Nenhum dado da dieta vai para log/analytics.

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { DietFoodLookup, DietPlanResponse, PutDietPlanInput } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useAuthStore } from '../../../store/auth.store';
import { getDietPlan, putDietPlan } from '../api/dietPlan.service';
import { toDietServiceError } from '../api/dietServiceError';
import { draftToPutInput } from '../model/dietDraft';
import { useDietDraftStore } from '../model/dietDraftStore';
import { computeDietDraftTotals } from '../model/dietDraftTotals';
import { issuesFromFieldErrors, validateDietDraft } from '../model/dietDraftValidation';
import { clearKnownDietRevision, getKnownRevisionAfterDelete, rememberServerDietRevision } from '../model/dietRevision';
import { runDietPlanSave, type DietSaveOutcome } from '../model/dietSaveFlow';
import { applySavedDietPlan } from './dietInvalidation';
import { dietQueryKeys } from './dietQueryKeys';
import { isDietOffline } from './useRequireOnline';

export interface SaveDietPlanOptions {
  /** D11 — a pessoa confirmou "Salvar a sua por cima?" (PUT sem baseRevision). */
  overwrite?: boolean;
}

export interface UseSaveDietPlanParams {
  /** Alimentos carregados (useUserFoodsByIds(...).lookup + os do FoodPicker). */
  loadedFoods: DietFoodLookup;
  /** Alimentos ainda em busca (useUserFoodsByIds(...).loadingIds). */
  loadingFoodIds?: ReadonlySet<string>;
}

export interface UseSaveDietPlan {
  save: (options?: SaveDietPlanOptions) => Promise<DietSaveOutcome>;
  isSaving: boolean;
  /** "Carregar a versão nova" (depois de confirmar): o rascunho passa a ser o do servidor. */
  loadServerVersion: (serverPlan: DietPlanResponse | null) => void;
}

export function useSaveDietPlan({ loadedFoods, loadingFoodIds }: UseSaveDietPlanParams): UseSaveDietPlan {
  const queryClient = useQueryClient();
  const { t } = useAppTranslation();
  const [isSaving, setIsSaving] = useState(false);
  const inFlight = useRef(false);
  const userId = useAuthStore(state => state.user?.id ?? null);
  const allDaysName = t('diet.dayTypes.allDays');

  const loadServerVersion = useCallback(
    (serverPlan: DietPlanResponse | null) => {
      queryClient.setQueryData(dietQueryKeys.dietPlanActive, serverPlan);
      useDietDraftStore.getState().start(serverPlan, {
        allDaysName,
        knownRevisionAfterDelete: getKnownRevisionAfterDelete(userId),
      });
    },
    [allDaysName, queryClient, userId],
  );

  const save = useCallback(
    async (options: SaveDietPlanOptions = {}): Promise<DietSaveOutcome> => {
      const store = useDietDraftStore.getState();
      const draft = store.draft;
      // B1: toque duplo (ou rascunho fechado) — nada a fazer, a tela ignora.
      if (!draft || inFlight.current) return { status: 'busy' };
      inFlight.current = true;
      setIsSaving(true);
      // M1: o conteúdo que saiu neste salvar (comparado por referência — o
      // reducer devolve um plan novo a cada mudança).
      const sentPlan = draft.plan;
      const noResponse: { body: PutDietPlanInput | null } = { body: null };
      // CP-N3.3 — revision do último 404 do GET dentro deste salvar.
      const notFound: { revision: number | null } = { revision: null };
      try {
        const totals = computeDietDraftTotals(draft, loadedFoods, { loadingFoodIds });
        const outcome = await runDietPlanSave(
          {
            isOffline: isDietOffline,
            put: async body => {
              try {
                const saved = await putDietPlan(body);
                noResponse.body = null;
                return saved;
              } catch (error) {
                // C1/M5: sem resposta, o PUT pode ter chegado — guarda o corpo.
                noResponse.body = toDietServiceError(error).noResponse ? body : null;
                throw error;
              }
            },
            get: () => {
              notFound.revision = null;
              return getDietPlan(undefined, {
                onNotFoundRevision: revision => {
                  notFound.revision = revision;
                  rememberServerDietRevision(userId, revision);
                },
              });
            },
            notFoundRevision: () => notFound.revision,
            onBaseRevision: revision => useDietDraftStore.getState().setBaseRevision(revision),
            validationFromServer: error => {
              const validation = issuesFromFieldErrors(draft, error.errors);
              // CP-N3.3: o motivo de cada item sem conta fica para o editor da refeição.
              useDietDraftStore.getState().setServerItemIssues(validation.issues, sentPlan);
              return validation;
            },
            onRebase: serverPlan => useDietDraftStore.getState().rebase(serverPlan),
          },
          {
            body: draftToPutInput(draft, options),
            validation: validateDietDraft(draft, totals),
            lastNetworkFailedBody: store.lastNetworkFailedBody,
            startedWithoutServerPlan: draft.serverPlan === null,
          },
        );

        if (outcome.status === 'saved') {
          await applySavedDietPlan(queryClient, outcome.plan);
          clearKnownDietRevision();
          const current = useDietDraftStore.getState();
          if (current.draft && current.draft.plan !== sentPlan) {
            // M1: a pessoa mexeu durante o salvar — mantém o que ela fez.
            current.rebase(outcome.plan);
          } else {
            current.start(outcome.plan, { allDaysName });
          }
        } else if (outcome.status === 'conflict') {
          queryClient.setQueryData(dietQueryKeys.dietPlanActive, outcome.serverPlan);
        } else if (outcome.status === 'conflictWithoutServerPlan') {
          queryClient.setQueryData(dietQueryKeys.dietPlanActive, null);
        }
        if (outcome.status !== 'saved' && noResponse.body) {
          useDietDraftStore.getState().setLastNetworkFailedBody(noResponse.body);
        }
        return outcome;
      } finally {
        inFlight.current = false;
        setIsSaving(false);
      }
    },
    [allDaysName, loadedFoods, loadingFoodIds, queryClient, userId],
  );

  return { save, isSaving, loadServerVersion };
}
