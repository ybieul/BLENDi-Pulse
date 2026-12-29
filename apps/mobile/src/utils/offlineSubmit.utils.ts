// CP-N2.3 — Registrar agora ou guardar na fila (registro rápido e água;
// CP-N4.2: e o check de suplemento).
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
import { checkSupplement, uncheckSupplement } from '../services/supplementStack.service';
import { useNetworkStore } from '../store/network.store';
import type { HydrationSubmissionIds } from './hydrationSubmission.utils';
import { loggedAtField } from './loggedAt.utils';
import {
  addPendingFoodLog,
  addPendingHydrationLog,
  addPendingSupplementCheck,
  getPendingLogs,
  getPendingSupplementChecks,
  type PendingSupplementCheckBody,
} from './pendingBlends.utils';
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
    return { status: 'saved', result: await createFoodLog({ ...input, ...loggedAtField(loggedAt) }) };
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
    return { status: 'saved', result: await logWater(amountMl, { ...ids, ...loggedAtField(loggedAt) }) };
  } catch (error) {
    if (!shouldQueueAfterError(error)) throw error;
    addPendingHydrationLog(body, loggedAt);
    return { status: 'queued' };
  }
}

/**
 * CP-N4.2 — check/uncheck de suplemento agora ou na fila (antes: sem
 * internet, só avisava e não marcava). Vai direto para a fila quando não há
 * internet OU quando já há toque deste suplemento no dia esperando — o toque
 * novo não pode passar na frente do que espera (a ordem decide a contagem).
 */
export async function toggleSupplementOrQueue(
  supplementId: string,
  body: PendingSupplementCheckBody,
  loggedAt: Date = new Date(),
): Promise<SubmitOutcome<void>> {
  const queued = getPendingSupplementChecks(getPendingLogs(), body.localDate).some(item => item.supplementId === supplementId);
  if (queued || isOfflineNow()) {
    addPendingSupplementCheck(supplementId, body, loggedAt);
    return { status: 'queued' };
  }
  const request = { localDate: body.localDate, clientRequestId: body.clientRequestId };
  try {
    if (body.action === 'uncheck') await uncheckSupplement(supplementId, request);
    else await checkSupplement(supplementId, request);
    return { status: 'saved', result: undefined };
  } catch (error) {
    if (!shouldQueueAfterError(error)) throw error;
    addPendingSupplementCheck(supplementId, body, loggedAt);
    return { status: 'queued' };
  }
}
