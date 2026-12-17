// apps/mobile/src/features/diet/marking/dietMarkActions.ts
// CP-N3.3 — Marcar, desmarcar e desfazer uma refeição da dieta (fora do
// React; a tela usa pelo useDietMealMarker). Regras:
//
// • markDietMealOrQueue (Tarefas 3, 4 e 7):
//   – sem internet: vai para a fila SÓ se a dieta guardada cobre o dia e os
//     valores foram calculados no aparelho (`canQueue` — M7); senão
//     DietMarkOfflineError ("Precisa de internet");
//   – já existe marcação desta refeição/dia na fila: a nova SUBSTITUI a que
//     espera (decisão 1, M4) e o envio sai já — nunca duas marcações na
//     fila nem uma marcação direta correndo com a da fila;
//   – com internet: POST; falha de rede/5xx/429/sessão → fila (o MESMO
//     clientRequestId: se o POST chegou, o reenvio volta 'unchanged');
//     recusa definitiva (403 B/C no grátis, 404 refeição, 400 item sem
//     conta) → o erro sobe e a tela explica.
//   Corpo SEMPRE com optionId explícito (resolvido no toque) e clientMarkedAt
//   (instante do toque: a ordem das marcações que chegam fora de ordem).
// • unmarkDietMeal: tira da fila as marcações que esperam (com lápide: se uma
//   estiver no ar, o envio a apaga ao voltar) e, se o servidor tem marcação,
//   DELETE /food-logs/:id (precisa de internet — nada de DELETE enquanto
//   houver pendente: a fila sai primeiro).
// • undoDietMark (G3): 1ª marcação → DELETE (ou tira da fila); substituição
//   → reenvia o estado ANTERIOR (o `previous` da resposta: opção, porção,
//   status e, no "comi diferente", os itens por loggedItemsToDeviationItems)
//   com clientRequestId novo; marcação que só substituiu outra da fila → a
//   anterior volta para a fila.
// • Eventos (T8): meal_marked { option, on_time } / meal_skipped saem UMA vez
//   por ação da pessoa (trackDietMarkAction, chamado pela tela) — nunca no
//   reenvio da fila nem no Desfazer.

import type { QueryClient } from '@tanstack/react-query';
import {
  DIET_PORTION_FULL,
  isDietPortionFraction,
  isMealMarkedOnTime,
  localHour,
  resolveDietMealSlot,
  loggedItemsToDeviationItems,
  type DietDayMark,
  type DietDayResponse,
  type DietDeviationItemInput,
  type DietMealLogResponse,
  type DietOptionLabel,
  type DietPortionFraction,
  type FoodLogResponse,
  type LocalDate,
  type MealSlot,
  type NutrientTotals,
} from '@blendi/shared';

import { trackEvent } from '../../../services/analytics.service';
import { deleteFoodLog, getNutritionDay } from '../../../services/nutrition.service';
import { getDeviceTimezone } from '../../../services/timezone.service';
import { generateClientRequestId } from '../../../utils/clientRequestId.utils';
import { invalidateAfterDiaryChange } from '../../../utils/diaryInvalidation.utils';
import { deleteLateDietMarkIfCurrent } from '../../../utils/diaryServerDelete.utils';
import { isOfflineNow } from '../../../utils/offlineSubmit.utils';
import {
  getPendingDietMeals,
  holdPendingLog,
  isPendingLogQueued,
  releasePendingLog,
  removePendingLog,
  removePendingLogByClientRequestId,
  requeuePendingLog,
  upsertPendingDietMeal,
  type PendingDietMealBody,
  type PendingDietMealLog,
  type PendingDietMealPreview,
} from '../../../utils/pendingBlends.utils';
import { shouldQueueAfterError } from '../../../utils/queueErrors.utils';
import { requestQueueSync } from '../../../utils/queueSyncRequest.utils';
import { onSessionEnd } from '../../../utils/sessionEnd.utils';
import { postDietMealLog } from '../api/dietMealLog.service';
import { isDietServiceError } from '../api/dietServiceError';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { dietMarkKey } from './dietDayView';
import { getSendingDietMarks } from './dietMarkStore';

// ─── Tipos ────────────────────────────────────────────────────────────────────

/** A refeição que está sendo marcada, num dia. */
export interface DietMarkTarget {
  localDate: LocalDate;
  mealId: string;
  mealName: string;
  /** Refeição do Diário onde a marcação aparece (resolvida pelo servidor no GET /day). */
  mealSlot: MealSlot;
  /**
   * Rodada 2 da API — refeição SEM horário e SEM slot na dieta: o slot sai da
   * hora local do TOQUE (resolveDietMealSlot com a hora). Só vale para a fila
   * (o servidor resolve sozinho); substituição mantém o slot da 1ª marcação.
   */
  slotFromTapHour?: boolean;
  /** Slot da marcação que já está no servidor (a substituição o mantém). */
  markedSlot?: MealSlot | null;
  /** 'HH:MM' da refeição (on_time do evento). */
  mealTime: string | null;
}

export type DietMarkAction =
  /** "Comi" (toque, porção, trocar opção). optionId ausente só no Desfazer de registro antigo sem opção. */
  | { status: 'eaten'; optionId?: string; optionLabel?: DietOptionLabel | null; portionFraction: DietPortionFraction }
  /** "Pulei". */
  | { status: 'skipped' }
  /** "Comi algo diferente": itens (alimento e/ou só total — G4) e a opção de base. */
  | { status: 'deviated'; optionId: string | null; items: DietDeviationItemInput[] };

export interface DietMarkRequest {
  target: DietMarkTarget;
  action: DietMarkAction;
  /** Valores calculados no aparelho (otimista e "Aguardando envio"). */
  totals: NutrientTotals;
  /** M7 — pode ir para a fila (a dieta guardada cobre o dia e os valores foram calculados). */
  canQueue: boolean;
  /** Instante do toque (padrão: agora). */
  markedAt?: Date;
  /**
   * Indo para a fila, SEGURA o item (não é enviado) até a tela soltar — a
   * janela do "Desfazer" (padrão do diaryUndo: desfazer não fala com o
   * servidor). Segurado já na hora de entrar na fila, sem brecha para o envio.
   */
  holdForUndo?: boolean;
  /**
   * A marcação do servidor desta refeição na hora do toque (view.serverMark).
   * Revisão: o Desfazer de um POST que estourou o tempo (pode ter chegado)
   * confere o servidor contra ela.
   */
  previousServerMark?: DietDayMark | null;
}

export type DietMarkOutcome =
  | { status: 'saved'; response: DietMealLogResponse }
  | {
      status: 'queued';
      item: PendingDietMealLog;
      replaced: PendingDietMealLog[];
      /** Foi para a fila porque o POST estourou o tempo: pode ter chegado ao servidor. */
      timedOut?: boolean;
    };

/** Sem internet e sem como guardar na fila (dieta do dia não está no aparelho). */
export class DietMarkOfflineError extends Error {
  constructor() {
    super('Diet mark needs internet.');
    this.name = 'DietMarkOfflineError';
  }
}

export function isDietMarkOfflineError(error: unknown): error is DietMarkOfflineError {
  return error instanceof DietMarkOfflineError;
}

// ─── Corpo e preview ──────────────────────────────────────────────────────────

/** Corpo do POST /diet-plan/meals/:mealId/log (markDietMealSchema). */
export function buildDietMarkBody(
  target: DietMarkTarget,
  action: DietMarkAction,
  clientRequestId: string,
  markedAt: Date,
): PendingDietMealBody {
  const base = { localDate: target.localDate, clientRequestId, clientMarkedAt: markedAt.toISOString() };
  switch (action.status) {
    case 'eaten':
      return {
        ...base,
        status: 'eaten',
        ...(action.optionId ? { optionId: action.optionId } : {}),
        portionFraction: action.portionFraction,
      };
    case 'skipped':
      return { ...base, status: 'skipped' };
    case 'deviated':
      return { ...base, status: 'deviated', ...(action.optionId ? { optionId: action.optionId } : {}), items: action.items };
  }
}

function buildPreview(request: DietMarkRequest): PendingDietMealPreview {
  const { action } = request;
  return {
    name: request.target.mealName,
    totals: request.totals,
    status: action.status,
    optionId: action.status === 'skipped' ? null : (action.optionId ?? null),
    portionFraction: action.status === 'eaten' ? action.portionFraction : null,
  };
}

// ─── Cache do dia ─────────────────────────────────────────────────────────────

/** FoodLog da marcação → a marcação do dia (como o GET /day devolve). */
export function dayMarkFromLoggedMark(foodLog: FoodLogResponse): DietDayMark | null {
  if (foodLog.status !== 'eaten' && foodLog.status !== 'skipped' && foodLog.status !== 'deviated') return null;
  return {
    foodLogId: foodLog.id,
    status: foodLog.status,
    optionId: foodLog.dietOptionId ?? null,
    portionFraction: foodLog.portionFraction ?? null,
    totals: foodLog.totals,
    mealSlot: foodLog.mealSlot,
    clientRequestId: foodLog.clientRequestId,
    updatedAt: foodLog.updatedAt,
  };
}

/** Põe (ou tira, com null) a marcação de uma refeição no dia guardado — antes do refetch. */
export function applyMarkToDayCache(
  queryClient: QueryClient,
  localDate: LocalDate,
  mealId: string,
  foodLog: FoodLogResponse | null,
): void {
  queryClient.setQueryData<DietDayResponse | null>(dietQueryKeys.dietDay(localDate), day => {
    if (!day) return day;
    const mark = foodLog ? dayMarkFromLoggedMark(foodLog) : null;
    return {
      ...day,
      meals: day.meals.map(meal => {
        if (meal.id !== mealId) return meal;
        const eatenOption = mark?.status === 'eaten' ? mark.optionId : null;
        return {
          ...meal,
          mark,
          ...(eatenOption && meal.options.some(option => option.id === eatenOption) ? { lastEatenOptionId: eatenOption } : {}),
        };
      }),
    };
  });
}

function refreshDay(queryClient: QueryClient, localDate: LocalDate): void {
  void invalidateAfterDiaryChange(queryClient, [localDate], 'food').catch(() => undefined);
}

// ─── Marcar ───────────────────────────────────────────────────────────────────

/** Hora local do toque no fuso do aparelho (fuso ilegível → sem hora: 'other'). */
function tapLocalHour(markedAt: Date): number | null {
  try {
    return localHour(markedAt, getDeviceTimezone());
  } catch {
    return null;
  }
}

/**
 * Slot da marcação na fila, com a regra do servidor (Rodada 2): substituição
 * mantém o slot da 1ª marcação (a pendente anterior ou a do servidor);
 * refeição sem horário e sem slot → hora local do toque.
 */
export function pendingMarkSlot(target: DietMarkTarget, markedAt: Date): MealSlot {
  const pendingSlot = getPendingDietMeals(target.localDate, target.mealId)[0]?.mealSlot;
  if (pendingSlot) return pendingSlot;
  if (target.markedSlot) return target.markedSlot;
  if (target.slotFromTapHour) return resolveDietMealSlot({ mealSlot: null, time: null }, tapLocalHour(markedAt));
  return target.mealSlot;
}

export async function markDietMealOrQueue(
  request: DietMarkRequest,
  deps: { queryClient: QueryClient },
): Promise<DietMarkOutcome> {
  const { target } = request;
  const markedAt = request.markedAt ?? new Date();
  const body = buildDietMarkBody(target, request.action, generateClientRequestId(), markedAt);
  const queue = (timedOut = false): DietMarkOutcome => {
    const { item, replaced } = upsertPendingDietMeal(
      { mealId: target.mealId, mealSlot: pendingMarkSlot(target, markedAt), body, preview: buildPreview(request) },
      markedAt,
    );
    if (request.holdForUndo) holdPendingLog(item.clientRequestId);
    return { status: 'queued', item, replaced, ...(timedOut ? { timedOut } : {}) };
  };

  if (isOfflineNow()) {
    if (!request.canQueue) throw new DietMarkOfflineError();
    return queue();
  }
  // Decisão 1 na fila: já há marcação desta refeição esperando — a nova a
  // substitui ali e o envio sai agora (a ordem fica a da fila). Revisão: sem
  // `canQueue` (valores sem conta no aparelho) NÃO vai para a fila — vai
  // direto, para a recusa (errors[] com reason) chegar à tela como no caminho
  // normal; gravada, as que esperavam saem (o clientMarkedAt mais novo já
  // venceu no servidor; se uma estiver no ar, volta 'unchanged').
  const waiting = getPendingDietMeals(target.localDate, target.mealId);
  if (waiting.length > 0 && request.canQueue) {
    const outcome = queue();
    requestQueueSync();
    return outcome;
  }
  try {
    const response = await postDietMealLog(target.mealId, body);
    for (const item of waiting) removePendingLogByClientRequestId(item.clientRequestId);
    applyMarkToDayCache(deps.queryClient, target.localDate, target.mealId, response.foodLog);
    refreshDay(deps.queryClient, target.localDate);
    return { status: 'saved', response };
  } catch (error) {
    if (!request.canQueue || !shouldQueueAfterError(error)) throw error;
    return queue(isDietServiceError(error) && error.timedOut);
  }
}

// ─── Desmarcar ────────────────────────────────────────────────────────────────

export async function unmarkDietMeal(
  input: { localDate: LocalDate; mealId: string; serverFoodLogId: string | null },
  deps: { queryClient: QueryClient },
): Promise<void> {
  // A marcação do servidor só sai com internet: sem ela, nada muda (nem a fila).
  if (input.serverFoodLogId && isOfflineNow()) throw new DietMarkOfflineError();
  for (const item of getPendingDietMeals(input.localDate, input.mealId)) {
    removePendingLogByClientRequestId(item.clientRequestId);
  }
  if (input.serverFoodLogId) {
    await deleteFoodLog(input.serverFoodLogId);
    applyMarkToDayCache(deps.queryClient, input.localDate, input.mealId, null);
  }
  refreshDay(deps.queryClient, input.localDate);
}

// ─── Desfazer (G3) ────────────────────────────────────────────────────────────

/** Registro anterior (resposta 'replaced') → a ação que o recria. */
export function actionFromPreviousLog(previous: FoodLogResponse): DietMarkAction | null {
  switch (previous.status) {
    case 'eaten':
      return {
        status: 'eaten',
        ...(previous.dietOptionId ? { optionId: previous.dietOptionId } : {}),
        portionFraction: isDietPortionFraction(previous.portionFraction) ? previous.portionFraction : DIET_PORTION_FULL,
      };
    case 'skipped':
      return { status: 'skipped' };
    case 'deviated':
      return {
        status: 'deviated',
        optionId: previous.dietOptionId ?? null,
        items: loggedItemsToDeviationItems(previous.items),
      };
    default:
      return null;
  }
}

export async function undoDietMark(
  input: { request: DietMarkRequest; outcome: DietMarkOutcome },
  deps: { queryClient: QueryClient },
): Promise<void> {
  const { request, outcome } = input;
  const { target } = request;

  if (outcome.status === 'queued') {
    const id = outcome.item.clientRequestId;
    if (outcome.timedOut) {
      // O POST estourou o tempo e pode ter chegado: lápide (se o envio da
      // fila estiver no ar, o que chegar é resolvido por settleLateDietMark,
      // com o anterior de volta — G3) e confere o servidor agora.
      restoreOnLateArrival.add(id);
      removePendingLogByClientRequestId(id);
      releasePendingLog(id);
      for (const previous of outcome.replaced) requeuePendingLog(previous);
      if (outcome.replaced.length > 0) requestQueueSync();
      await undoTimedOutMark(request, id, deps);
      return;
    }
    // Segurada durante a janela do Desfazer: nunca saiu — basta tirar (sem lápide).
    if (isPendingLogQueued(id)) removePendingLog(outcome.item.localId);
    else {
      // Já no ar: lápide; se chegar, settleLateDietMark desfaz no servidor.
      restoreOnLateArrival.add(id);
      removePendingLogByClientRequestId(id);
    }
    releasePendingLog(id);
    // Substituiu outra que esperava: ela volta.
    for (const previous of outcome.replaced) requeuePendingLog(previous);
    if (outcome.replaced.length > 0) requestQueueSync();
    return;
  }

  const { response } = outcome;
  switch (response.outcome) {
    case 'created':
      await unmarkDietMeal({ localDate: target.localDate, mealId: target.mealId, serverFoodLogId: response.foodLog.id }, deps);
      return;
    case 'replaced': {
      const previous = response.previous;
      const action = previous ? actionFromPreviousLog(previous) : null;
      if (!previous || !action) return;
      await markDietMealOrQueue(
        { target: { ...target, mealSlot: previous.mealSlot }, action, totals: previous.totals, canQueue: true },
        deps,
      );
      return;
    }
    case 'unchanged':
      // Reenvio de um toque já visto: nada foi aplicado, nada a desfazer.
      return;
  }
}

// ─── Marcação que chega depois da lápide / do Desfazer (revisão) ─────────────

/** Ids desfeitos pelo Desfazer: se chegarem ao servidor, o estado ANTERIOR volta (G3). */
const restoreOnLateArrival = new Set<string>();
onSessionEnd(() => restoreOnLateArrival.clear());

/** Há marcação local mais nova da mesma (dia, refeição)? (na fila ou no ar) */
export function hasNewerLocalDietMark(localDate: LocalDate, mealId: string): boolean {
  return getPendingDietMeals(localDate, mealId).length > 0 || getSendingDietMarks().has(dietMarkKey(localDate, mealId));
}

/** Reenvia a marcação anterior (G3) com id novo e o toque de agora. */
async function resendPrevious(localDate: LocalDate, mealId: string, previous: FoodLogResponse): Promise<void> {
  const action = actionFromPreviousLog(previous);
  if (!action) return;
  const body = buildDietMarkBody(
    { localDate, mealId, mealName: '', mealSlot: previous.mealSlot, mealTime: null },
    action,
    generateClientRequestId(),
    new Date(),
  );
  await postDietMealLog(mealId, body);
}

/**
 * Uma marcação desmarcada/desfeita enquanto o envio estava no ar CHEGOU
 * (a fila chama — setLateDietMarkHandler). 'unchanged' ou marcação local
 * mais nova → nada. Do Desfazer de uma substituição → o anterior volta (G3).
 * Senão → apaga, só se o registro do servidor ainda é o desta resposta.
 */
export async function settleLateDietMark(
  item: { localDate: LocalDate; mealId: string; clientRequestId: string },
  response: DietMealLogResponse,
): Promise<void> {
  const restore = restoreOnLateArrival.delete(item.clientRequestId.toLowerCase());
  if (response.outcome === 'unchanged' || hasNewerLocalDietMark(item.localDate, item.mealId)) return;
  if (restore && response.outcome === 'replaced' && response.previous) {
    await resendPrevious(item.localDate, item.mealId, response.previous);
    return;
  }
  await deleteLateDietMarkIfCurrent(item.localDate, response, () => hasNewerLocalDietMark(item.localDate, item.mealId));
}

/**
 * Desfazer de um POST que estourou o tempo: confere o servidor (sem internet,
 * fica só a lápide). Registro criado por ESTE toque (mesmo clientRequestId)
 * → DELETE; registro que mudou desde a marcação anterior do servidor → a
 * anterior volta (G3; "comi diferente" anterior sem os itens não dá para
 * refazer daqui — fica a nova). Marcação local mais nova → nada.
 */
async function undoTimedOutMark(request: DietMarkRequest, clientRequestId: string, deps: { queryClient: QueryClient }): Promise<void> {
  const { target } = request;
  if (isOfflineNow() || hasNewerLocalDietMark(target.localDate, target.mealId)) return;
  const day = await getNutritionDay(target.localDate);
  const log = day.logs.find(entry => entry.source === 'diet_plan' && entry.dietMealId === target.mealId);
  if (!log) return;
  const previous = request.previousServerMark ?? null;
  if (!previous) {
    if (log.clientRequestId.toLowerCase() !== clientRequestId.toLowerCase()) return;
    await deleteFoodLog(log.id);
    applyMarkToDayCache(deps.queryClient, target.localDate, target.mealId, null);
  } else if (log.id === previous.foodLogId && log.updatedAt !== previous.updatedAt) {
    const action = previousMarkAction(previous);
    if (!action) return;
    await postDietMealLog(target.mealId, buildDietMarkBody(target, action, generateClientRequestId(), new Date()));
  } else {
    return;
  }
  refreshDay(deps.queryClient, target.localDate);
}

/** Marcação do dia (sem os itens) → a ação que a recria; "comi diferente" não dá (precisa dos itens). */
function previousMarkAction(mark: DietDayMark): DietMarkAction | null {
  if (mark.status === 'skipped') return { status: 'skipped' };
  if (mark.status !== 'eaten') return null;
  return {
    status: 'eaten',
    ...(mark.optionId ? { optionId: mark.optionId } : {}),
    portionFraction: isDietPortionFraction(mark.portionFraction) ? mark.portionFraction : DIET_PORTION_FULL,
  };
}

// ─── Eventos (T8) ─────────────────────────────────────────────────────────────

/** on_time (decisão 7) no fuso do aparelho; fuso ilegível → false (não inventa pontualidade). */
export function markedOnTime(target: DietMarkTarget, markedAt: Date): boolean {
  try {
    return isMealMarkedOnTime({ localDate: target.localDate, mealTime: target.mealTime, markedAt, timeZone: getDeviceTimezone() });
  } catch {
    return false;
  }
}

/** UMA vez por ação da pessoa (nunca no reenvio da fila nem no Desfazer). Sem nome, valor nem id. */
export function trackDietMarkAction(request: DietMarkRequest, markedAt: Date): void {
  const { action, target } = request;
  if (action.status === 'skipped') {
    trackEvent('meal_skipped', {});
    return;
  }
  // Opção sem letra conhecida (órfã, fora da versão do dia): 'other' — a
  // ação não some da métrica.
  const option = action.status === 'deviated' ? 'other' : (action.optionLabel ?? 'other');
  trackEvent('meal_marked', { option, on_time: markedOnTime(target, markedAt) });
}
