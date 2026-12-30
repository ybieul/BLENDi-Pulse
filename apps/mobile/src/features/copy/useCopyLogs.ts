// CP-N2.3 — Copiar registros ("Igual a ontem?", "Copiar para hoje", "Copiar
// para outro dia…", "Copiar dia para…"). Só Pro (decisão 4):
//   • grátis: abre o paywall com o gatilho 'pro_feature' — nada vai à API;
//   • sem internet: "Precisa de internet" (decisão 7: copiar não entra na fila);
//   • Pro: POST /food-logs/copy com um clientRequestId por AÇÃO (um toque);
//     toast "Copiado · N", invalida o dia de destino, meal_logged {source:'copy'}
//     uma vez por cópia (sem valores);
//   • 403 plan/pro-required (assinatura venceu): relê o perfil e abre o paywall.

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { LocalDate, MealCopyEntry, MealSlot } from '@blendi/shared';

import i18n from '../../locales/i18n';
import { invalidateProStatus, useIsPro } from '../../hooks/useIsPro';
import { trackEvent } from '../../services/analytics.service';
import { copyFoodLogs } from '../../services/nutrition.service';
import { invalidateAfterDiaryChange } from '../../utils/diaryInvalidation.utils';
import { generateClientRequestId } from '../../utils/clientRequestId.utils';
import { isOfflineNow } from '../../utils/offlineSubmit.utils';
import { isProRequiredError } from '../../utils/paywall.utils';
import { showToast } from '../../utils/toast.events';

export interface CopyRequest {
  fromDate: LocalDate;
  toDate: LocalDate;
  mealSlot?: MealSlot;
  logIds?: string[];
}

export type CopyResult = 'copied' | 'nothing' | 'paywall' | 'offline' | 'failed' | 'busy';

/** Função pura (testável sem React) — o hook só junta as peças. */
export async function runCopy(
  request: CopyRequest,
  deps: {
    /** CP-R1 — de onde a pessoa copiou (meal_logged {source:'copy', entry}). */
    entry: MealCopyEntry;
    isPro: boolean;
    openPaywall: () => void;
    onProRevoked: () => Promise<void>;
    invalidate: (toDate: LocalDate) => Promise<void>;
    clientRequestId: string;
  },
): Promise<CopyResult> {
  if (!deps.isPro) {
    deps.openPaywall();
    return 'paywall';
  }
  if (isOfflineNow()) {
    showToast({ message: String(i18n.t('copy.needsInternet')), forceCustom: true });
    return 'offline';
  }
  try {
    const result = await copyFoodLogs({
      fromDate: request.fromDate,
      toDate: request.toDate,
      clientRequestId: deps.clientRequestId,
      ...(request.mealSlot ? { mealSlot: request.mealSlot } : {}),
      ...(request.logIds ? { logIds: request.logIds } : {}),
    });
    if (result.count === 0) {
      showToast({ message: String(i18n.t('copy.nothing')), forceCustom: true });
      return 'nothing';
    }
    for (let index = 0; index < result.count; index += 1) trackEvent('meal_logged', { source: 'copy', entry: deps.entry });
    showToast({ message: String(i18n.t('copy.done', { count: result.count })), forceCustom: true });
    await deps.invalidate(request.toDate);
    return 'copied';
  } catch (error) {
    if (isProRequiredError(error)) {
      await deps.onProRevoked();
      deps.openPaywall();
      return 'paywall';
    }
    const offline = (error as { status?: unknown } | null)?.status === undefined;
    showToast({ message: String(i18n.t(offline ? 'copy.needsInternet' : 'copy.failed')), forceCustom: true, tone: 'error' });
    return 'failed';
  }
}

/**
 * `openPaywall`: quem tem a navegação abre o paywall com o gatilho 'pro_feature' (utils/paywall.utils).
 * `entry` (CP-R1): o ponto de origem da cópia, para o meal_logged.
 */
export function useCopyLogs(openPaywall: () => void, entry: MealCopyEntry): { copy: (request: CopyRequest) => Promise<CopyResult>; isCopying: boolean; isPro: boolean } {
  const isPro = useIsPro();
  const queryClient = useQueryClient();
  const [isCopying, setIsCopying] = useState(false);
  // Trava síncrona: dois toques no mesmo instante não copiam duas vezes.
  const busyRef = useRef(false);

  const copy = useCallback(
    async (request: CopyRequest): Promise<CopyResult> => {
      if (busyRef.current) return 'busy';
      busyRef.current = true;
      setIsCopying(true);
      try {
        return await runCopy(request, {
          entry,
          isPro,
          openPaywall,
          onProRevoked: () => invalidateProStatus(queryClient),
          invalidate: toDate => invalidateAfterDiaryChange(queryClient, [toDate], 'food'),
          clientRequestId: generateClientRequestId(),
        });
      } finally {
        busyRef.current = false;
        setIsCopying(false);
      }
    },
    [entry, isPro, openPaywall, queryClient],
  );

  return { copy, isCopying, isPro };
}
