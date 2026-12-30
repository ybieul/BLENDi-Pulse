// apps/mobile/src/features/diet/marking/useDietMealMarker.ts
// CP-N3.3 — O que um toque faz (card "Hoje", Diário, "+" e "Comi algo
// diferente"), com o que a pessoa vê:
//   1. otimista: a linha já aparece marcada (dietMarkStore) e o toast
//      "Registrado · Desfazer" abre na hora (UNDO_WINDOW_MS, como o Diário);
//   2. a marcação roda na cadeia serial da refeição/dia (M5) — o Desfazer
//      tocado antes do POST voltar espera o POST e então desfaz (G3);
//   3. toque duplo na linha: a trava síncrona ignora o 2º (M5);
//   4. indo para a fila, o item fica SEGURADO durante a janela do Desfazer;
//      depois é solto e o envio é pedido;
//   5. evento meal_marked/meal_skipped UMA vez por ação que deu certo (ou
//      foi para a fila) — T8;
//   6. erro: "Precisa de internet" (offline sem a dieta do dia no aparelho),
//      paywall pro_feature (B/C no grátis — 403), "use Comi algo diferente"
//      (item sem conta / opção vazia), "a refeição não existe mais".
// Nenhum nome, valor ou id em log/PostHog.

import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  DIET_PLAN_ERROR_CODES,
  DIET_PORTION_FULL,
  readDietFieldIssues,
  type DietDayResponse,
  type DietDeviationItemInput,
  type DietPlanResponse,
  type DietPortionFraction,
  type LocalDate,
  type NutrientTotals,
} from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { invalidateProStatus } from '../../../hooks/useIsPro';
import type { TranslationKey } from '../../../locales/i18n';
import { trackEvent } from '../../../services/analytics.service';
import { releasePendingLog } from '../../../utils/pendingBlends.utils';
import { requestQueueSync } from '../../../utils/queueSyncRequest.utils';
import { dismissToastByKey, showToast } from '../../../utils/toast.events';
import { UNDO_WINDOW_MS } from '../../diary/diaryUndo';
import { isDietServiceError } from '../api/dietServiceError';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { useDietPaywall } from '../hooks/useDietPaywall';
import { useDietPlan } from '../hooks/useDietPlan';
import { activePlanCoversDate, dietMarkKey, findDayOption, type DietDayMealView } from './dietDayView';
import {
  isDietMarkOfflineError,
  markDietMealOrQueue,
  trackDietMarkAction,
  undoDietMark,
  unmarkDietMeal,
  type DietMarkAction,
  type DietMarkOutcome,
  type DietMarkRequest,
  type DietMarkTarget,
} from './dietMarkActions';
import { buildEatenPreview, ZERO_TOTALS } from './dietMarkPreview';
import {
  acquireDietTapLock,
  clearSendingDietMark,
  releaseDietTapLock,
  runDietMarkSerial,
  setSendingDietMark,
} from './dietMarkStore';
// Revisão: liga a fila à marcação (marcação que chega depois da lápide).
import './lateDietMark';

export const DIET_MARK_UNDO_TOAST_KEY = 'diet-mark-undo';

export interface DietMealMarker {
  /** Toque na linha pendente: marca a opção do toque, inteira. Toque duplo é ignorado. */
  tap: (view: DietDayMealView, localDate: LocalDate) => void;
  /** Porção ou troca de opção (folha). */
  markEaten: (view: DietDayMealView, localDate: LocalDate, optionId: string, fraction: DietPortionFraction) => void;
  markSkipped: (view: DietDayMealView, localDate: LocalDate) => void;
  /** "Comi algo diferente": itens + valores calculados na tela; `computed` = todos os itens deram conta. */
  markDeviated: (
    view: DietDayMealView,
    localDate: LocalDate,
    input: { optionId: string | null; items: DietDeviationItemInput[]; totals: NutrientTotals; computed: boolean },
  ) => void;
  unmark: (view: DietDayMealView, localDate: LocalDate) => void;
}

function targetOf(view: DietDayMealView, localDate: LocalDate, plan: DietPlanResponse | null | undefined): DietMarkTarget {
  // Rodada 2: refeição sem horário e sem slot na dieta guardada → o slot do
  // pendente sai da hora do toque (o GET /day resolveu pela hora da leitura).
  const planMeal = activePlanCoversDate(plan, localDate) ? plan?.meals.find(meal => meal.id === view.meal.id) : undefined;
  return {
    localDate,
    mealId: view.meal.id,
    mealName: view.meal.name,
    mealSlot: view.meal.mealSlot,
    mealTime: view.meal.time,
    slotFromTapHour: !view.meal.time && planMeal !== undefined && !planMeal.mealSlot,
    markedSlot: view.serverMark?.mealSlot ?? null,
  };
}

/** Mensagem do erro de marcar (sem dado do registro). O pro-required não chega aqui (abre o paywall). */
function markErrorKey(error: unknown): TranslationKey {
  if (isDietMarkOfflineError(error)) return 'dietMark.errors.needsInternet';
  if (isDietServiceError(error)) {
    if (error.hasCode(DIET_PLAN_ERROR_CODES.mealNotFound)) return 'dietMark.errors.mealNotFound';
    if (error.hasCode(DIET_PLAN_ERROR_CODES.optionNotFound)) return 'dietMark.errors.optionNotFound';
    if (error.hasCode(DIET_PLAN_ERROR_CODES.optionEmpty)) return 'dietMark.errors.optionEmpty';
    if (readDietFieldIssues(error.errors).some(issue => issue.reason !== undefined)) return 'dietMark.errors.unresolved';
    if (error.isNetwork) return 'dietMark.errors.needsInternet';
    return error.translationKey;
  }
  return 'dietMark.errors.generic';
}

export function useDietMealMarker(): DietMealMarker {
  const queryClient = useQueryClient();
  const { t } = useAppTranslation();
  const { data: plan } = useDietPlan();
  const paywall = useDietPaywall();

  const handleError = useCallback(
    (error: unknown, localDate: LocalDate) => {
      dismissToastByKey(DIET_MARK_UNDO_TOAST_KEY);
      if (isDietServiceError(error) && error.isProRequired) {
        // 403 B/C no grátis (a assinatura venceu): relê o plano e abre o paywall pro_feature.
        void invalidateProStatus(queryClient);
        paywall.openProFeaturePaywall();
        void queryClient.invalidateQueries({ queryKey: dietQueryKeys.dietDay(localDate) });
        return;
      }
      if (isDietServiceError(error) && error.hasCode(DIET_PLAN_ERROR_CODES.mealNotFound)) {
        void queryClient.invalidateQueries({ queryKey: dietQueryKeys.dietDay(localDate) });
      }
      showToast({ message: t(markErrorKey(error)), forceCustom: true, tone: 'error' });
    },
    [paywall, queryClient, t],
  );

  const perform = useCallback(
    (view: DietDayMealView, localDate: LocalDate, action: DietMarkAction, totals: NutrientTotals, canQueue: boolean, isTap: boolean) => {
      const key = dietMarkKey(localDate, view.meal.id);
      if (isTap && !acquireDietTapLock(key)) return;
      const markedAt = new Date();
      const request: DietMarkRequest = {
        target: targetOf(view, localDate, plan),
        action,
        totals,
        canQueue,
        markedAt,
        holdForUndo: true,
        previousServerMark: view.serverMark,
      };
      const token = setSendingDietMark(key, {
        status: action.status,
        optionId: action.status === 'skipped' ? null : (action.optionId ?? null),
        portionFraction: action.status === 'eaten' ? action.portionFraction : null,
        totals,
      });

      const result: Promise<DietMarkOutcome> = runDietMarkSerial(key, () => markDietMealOrQueue(request, { queryClient }));

      let undone = false;
      showToast({
        key: DIET_MARK_UNDO_TOAST_KEY,
        message: t(action.status === 'skipped' ? 'dietMark.toast.skipped' : 'dietMark.toast.marked'),
        duration: UNDO_WINDOW_MS,
        forceCustom: true,
        action: {
          label: t('dietMark.toast.undo'),
          onPress: () => {
            if (undone) return;
            undone = true;
            dismissToastByKey(DIET_MARK_UNDO_TOAST_KEY);
            void runDietMarkSerial(key, async () => {
              const outcome = await result.catch(() => null);
              if (!outcome) return;
              await undoDietMark({ request, outcome }, { queryClient });
              trackEvent('log_undone', {});
            }).catch(error => handleError(error, localDate));
          },
        },
      });

      result
        .then(outcome => {
          trackDietMarkAction(request, markedAt);
          if (outcome.status === 'queued') {
            const id = outcome.item.clientRequestId;
            // Fim da janela do Desfazer: solta o item e pede o envio.
            setTimeout(() => {
              releasePendingLog(id);
              requestQueueSync();
            }, UNDO_WINDOW_MS);
          }
        })
        .catch(error => handleError(error, localDate))
        .finally(() => {
          clearSendingDietMark(key, token);
          if (isTap) releaseDietTapLock(key);
        });
    },
    [handleError, plan, queryClient, t],
  );

  const markEaten = useCallback(
    (view: DietDayMealView, localDate: LocalDate, optionId: string, fraction: DietPortionFraction, isTap = false) => {
      const option = findDayOption(view.meal, optionId);
      if (option && !option.markable) {
        paywall.openProFeaturePaywall();
        return;
      }
      const preview = buildEatenPreview({ plan, localDate, view, optionId, fraction });
      const covers = activePlanCoversDate(plan, localDate);
      perform(
        view,
        localDate,
        { status: 'eaten', optionId, optionLabel: option?.label ?? null, portionFraction: fraction },
        preview.ok ? preview.totals : ZERO_TOTALS,
        // M7: na fila só com a dieta do dia no aparelho e os valores calculados.
        covers && preview.ok,
        isTap,
      );
    },
    [paywall, perform, plan],
  );

  return useMemo<DietMealMarker>(
    () => ({
      tap: (view, localDate) => {
        if (!view.tapOption) return;
        markEaten(view, localDate, view.tapOption.id, DIET_PORTION_FULL, true);
      },
      markEaten: (view, localDate, optionId, fraction) => markEaten(view, localDate, optionId, fraction),
      markSkipped: (view, localDate) =>
        perform(view, localDate, { status: 'skipped' }, ZERO_TOTALS, activePlanCoversDate(plan, localDate), false),
      markDeviated: (view, localDate, input) =>
        perform(
          view,
          localDate,
          { status: 'deviated', optionId: input.optionId, items: input.items },
          input.totals,
          input.computed && activePlanCoversDate(plan, localDate),
          false,
        ),
      unmark: (view, localDate) => {
        const key = dietMarkKey(localDate, view.meal.id);
        dismissToastByKey(DIET_MARK_UNDO_TOAST_KEY);
        void runDietMarkSerial(key, async () => {
          // Lido NA HORA (um toque anterior pode ter acabado de gravar a marcação).
          const cached = queryClient.getQueryData<DietDayResponse | null>(dietQueryKeys.dietDay(localDate));
          const serverFoodLogId =
            cached?.meals.find(meal => meal.id === view.meal.id)?.mark?.foodLogId ?? view.serverMark?.foodLogId ?? null;
          await unmarkDietMeal({ localDate, mealId: view.meal.id, serverFoodLogId }, { queryClient });
        })
          .then(() => showToast({ message: t('dietMark.toast.unmarked'), forceCustom: true }))
          .catch(error => handleError(error, localDate));
      },
    }),
    [handleError, markEaten, perform, plan, queryClient, t],
  );
}
