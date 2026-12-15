// CP-N2.3 — Registrar agora ou guardar na fila (registro rápido e água).
//
// • Sem internet (NetInfo diz desconectado OU internet inalcançável): vai
//   direto para a fila, sem tentar.
// • Com internet: tenta. Falha de rede/timeout, 5xx, 429 ou sessão pendente
//   → fila (o MESMO clientRequestId: se a primeira tentativa chegou ao
//   servidor sem a resposta voltar, o reenvio não duplica). Recusa
//   definitiva (validação, fora da janela, 100 no dia) → o erro sobe e a
//   tela mostra a mensagem com os campos preenchidos.
// O registro na fila NÃO soma nos anéis (decisão 2): aparece no Diário com
// "Aguardando envio" e entra na soma quando o servidor receber.

import type { CreateFoodLogInput, FoodLogResponse } from '@blendi/shared';

import { createFoodLog } from '../services/nutrition.service';
import { logWater, type LogWaterResponse } from '../services/hydration.service';
import { useNetworkStore } from '../store/network.store';
import type { HydrationSubmissionIds } from './hydrationSubmission.utils';
import { addPendingFoodLog, addPendingHydrationLog } from './pendingBlends.utils';
import { shouldQueueAfterError } from './queueErrors.utils';

export type SubmitOutcome<T> = { status: 'saved'; result: T } | { status: 'queued' };

/** Sem internet agora (o mesmo critério do aviso de offline). */
export function isOfflineNow(): boolean {
  const { isConnected, isInternetReachable } = useNetworkStore.getState();
  return !isConnected || !isInternetReachable;
}

export async function createFoodLogOrQueue(
  input: CreateFoodLogInput,
  loggedAt: Date = new Date(),
): Promise<SubmitOutcome<FoodLogResponse>> {
  if (isOfflineNow()) {
    addPendingFoodLog(input, loggedAt);
    return { status: 'queued' };
  }
  try {
    return { status: 'saved', result: await createFoodLog(input) };
  } catch (error) {
    if (!shouldQueueAfterError(error)) throw error;
    addPendingFoodLog(input, loggedAt);
    return { status: 'queued' };
  }
}

export async function logWaterOrQueue(
  amountMl: number,
  ids: HydrationSubmissionIds,
  loggedAt: Date = new Date(),
): Promise<SubmitOutcome<LogWaterResponse>> {
  const body = { amountMl, clientRequestId: ids.clientRequestId, localDate: ids.localDate };
  if (isOfflineNow()) {
    addPendingHydrationLog(body, loggedAt);
    return { status: 'queued' };
  }
  try {
    return { status: 'saved', result: await logWater(amountMl, ids) };
  } catch (error) {
    if (!shouldQueueAfterError(error)) throw error;
    addPendingHydrationLog(body, loggedAt);
    return { status: 'queued' };
  }
}
