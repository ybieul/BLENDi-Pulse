import {
  DATE_RULES,
  DIET_PLAN_ERROR_CODES,
  PLAN_PRO_REQUIRED_CODE,
  SAVED_MEAL_ERROR_CODES,
  USER_FOOD_ERROR_CODES,
  type CreateBlendLogInput,
  type DietMealLogResponse,
  type LocalDate,
} from '@blendi/shared';
import type { ShoppingListDetail } from '@blendi/shared';
import type { QueryClient } from '@tanstack/react-query';

import i18n, { type TranslationKey } from '../locales/i18n';
import { QUERY_KEYS } from '../config/cache.config';
import { postDietMealLog, postSavedMealLog, postUserFoodLog } from '../features/diet/api/dietMealLog.service';
import { createBlendLog } from '../services/blendLog.service';
import { logWater } from '../services/hydration.service';
import { createFoodLog } from '../services/nutrition.service';
import { checkSupplement, uncheckSupplement } from '../services/supplementStack.service';
import { updateItems } from '../services/shoppingList.service';
import { useAuthStore } from '../store/auth.store';
import { useNetworkStore } from '../store/network.store';
import { assertNever } from './assertNever';
import { invalidateAfterDiaryChange, type DiaryChangeKind } from './diaryInvalidation.utils';
import { deleteLateDietMarkIfCurrent, deleteServerLogByClientRequestId } from './diaryServerDelete.utils';
import { getLateDietMarkHandler, type LateDietMarkHandler } from './lateDietMarkHandler.utils';
import { RETRY_AFTER_MAX_MS } from './error.utils';
import {
  getPendingDietMeals,
  getPendingLogs,
  isPendingLogHeld,
  isPendingLogOwnedBy,
  isPendingLogQueued,
  isPendingLogTombstoned,
  pendingLogType,
  removePendingLog,
  requeuePendingLog,
  setPendingLogAttemptCount,
  type PendingBlendLog,
  type PendingLog,
  type PendingLogType,
} from './pendingBlends.utils';
import { loggedAtField } from './loggedAt.utils';
import { classifyQueueError } from './queueErrors.utils';
import { formatQueueDay } from './queueDay.utils';

export { formatQueueDay };
import { registerQueueSyncHandler } from './queueSyncRequest.utils';
import { onSessionEnd } from './sessionEnd.utils';
import { getDirtyLists, markListClean, markListDirty } from './shoppingListSync.utils';
import { showPersistentToast, showToast } from './toast.events';

const SHOPPING_LIST_SYNC_MAX_ATTEMPTS = 3;
/** CP-N1.2 — aviso de recusa definitiva (mais longo que o toast curto). */
const PERMANENT_FAILURE_TOAST_DURATION_MS = 6000;
/** Tentativas de um item com erro do servidor (5xx) antes do aviso com "Tentar de novo". */
const QUEUE_MAX_SERVER_ATTEMPTS = 3;

/**
 * CP-N2.3 — Ritmo do envio. Um item por vez, em ordem de queuedAt, com
 * QUEUE_SEND_SPACING_MS entre um e outro. Por que 400 ms: o limite da API é
 * 120 requisições/min POR CONTA, e cada item gasta 1 POST + as leituras que
 * a invalidação dispara depois do envio. A 400 ms a fila usa no máximo
 * 150 POST/min se cada resposta fosse instantânea — na prática a resposta
 * leva 150–400 ms, o que dá ~75–110 POST/min, abaixo do limite e deixando
 * folga para as telas. 150 itens sobem em ~1–2 min; se o 429 vier mesmo
 * assim, o envio espera o Retry-After em vez de gastar tentativa.
 */
export const QUEUE_SEND_TIMING = {
  spacingMs: 400,
  /** Backoff do 429 sem Retry-After: 2 s, 4 s, 8 s. */
  rateLimitBackoffMs: 2_000,
  /** Quantos 429 seguidos um envio aguenta antes de parar (tenta no próximo gatilho). */
  maxRateLimitWaits: 3,
};

/** Só para testes: muda o ritmo (ex.: 0 ms) e devolve o anterior. */
export function setQueueSendTimingForTests(next: Partial<typeof QUEUE_SEND_TIMING>): typeof QUEUE_SEND_TIMING {
  const previous = { ...QUEUE_SEND_TIMING };
  Object.assign(QUEUE_SEND_TIMING, next);
  return previous;
}

let sleepImpl = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Só para testes: troca a espera (para contar/simular sem relógio real). */
export function setQueueSleepForTests(next: ((ms: number) => Promise<void>) | null): void {
  sleepImpl = next ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
}

// Contagem de tentativas de sync por lista — só de sessão (não persistida).
// A flag "dirty" em si já é persistida no MMKV via shoppingListSync.utils;
// este Map só limita quantos reconnects seguidos tentam a mesma lista antes
// de avisar o usuário.
const shoppingListSyncAttempts = new Map<string, number>();

function toCreateBlendLogInput(pendingBlend: PendingBlendLog): CreateBlendLogInput {
  return {
    recipeName: pendingBlend.recipeName,
    protein: pendingBlend.protein,
    carbs: pendingBlend.carbs,
    fat: pendingBlend.fat,
    calories: pendingBlend.calories,
    blendiModel: pendingBlend.blendiModel,
    durationSeconds: pendingBlend.durationSeconds,
    ...(pendingBlend.rating !== undefined ? { rating: pendingBlend.rating } : {}),
    // CP-N1.2: o MESMO id e o dia do fim do blend em todo reenvio (o
    // servidor devolve 200 com o blend já gravado, sem duplicar).
    clientRequestId: pendingBlend.clientRequestId,
    localDate: pendingBlend.localDate,
    portionFraction: pendingBlend.portionFraction ?? 1,
    // CP-N1.2a: a refeição da hora em que o blend terminou e o favorito de origem.
    mealSlot: pendingBlend.mealSlot,
    // CP-N1.4b: a hora em que o blend terminou (item antigo: queuedAt).
    completedAt: pendingBlend.completedAt,
    ...(pendingBlend.fromFavoriteId ? { fromFavoriteId: pendingBlend.fromFavoriteId } : {}),
  };
}

/**
 * Envia UM item pelo serviço do tipo dele (201 e 200 de reenvio são sucesso).
 * CP-N3.3: marcação da dieta, Meus alimentos e refeição salva. Os eventos
 * (meal_marked/meal_skipped/meal_logged) saíram no TOQUE — o reenvio nunca
 * manda evento (T8).
 */
/** Envia; devolve a resposta da marcação da dieta (o resto não precisa). */
async function sendPendingLog(item: PendingLog, signal: AbortSignal): Promise<DietMealLogResponse | null> {
  const type = pendingLogType(item);
  switch (type) {
    // CP-N4.5 — a hora do toque guardada na fila vai como loggedAt (item de
    // build antigo sem a hora: não inventa, o servidor usa a do envio).
    case 'food': {
      const food = item as Extract<PendingLog, { type: 'food' }>;
      await createFoodLog({ ...food.body, ...loggedAtField(food.loggedAt) }, { signal });
      return null;
    }
    case 'hydration': {
      const water = item as Extract<PendingLog, { type: 'hydration' }>;
      await logWater(
        water.body.amountMl,
        { clientRequestId: water.body.clientRequestId, localDate: water.body.localDate, ...loggedAtField(water.loggedAt) },
        { signal },
      );
      return null;
    }
    case 'diet_meal': {
      const mark = item as Extract<PendingLog, { type: 'diet_meal' }>;
      return postDietMealLog(mark.mealId, mark.body, { signal });
    }
    case 'user_food_log': {
      const food = item as Extract<PendingLog, { type: 'user_food_log' }>;
      await postUserFoodLog({ ...food.body, ...loggedAtField(food.loggedAt) }, { signal });
      return null;
    }
    case 'saved_meal_log': {
      const meal = item as Extract<PendingLog, { type: 'saved_meal_log' }>;
      await postSavedMealLog(meal.savedMealId, { ...meal.body, ...loggedAtField(meal.loggedAt) }, { signal });
      return null;
    }
    case 'blend':
      await createBlendLog(toCreateBlendLogInput(item as PendingBlendLog), { signal });
      return null;
    case 'supplement_check': {
      // CP-N4.2 — o toque no suplemento, com o dia e o id do toque (idempotente no servidor).
      const tap = item as Extract<PendingLog, { type: 'supplement_check' }>;
      const body = { localDate: tap.body.localDate, clientRequestId: tap.body.clientRequestId };
      if (tap.body.action === 'uncheck') await uncheckSupplement(tap.supplementId, body, { signal });
      else await checkSupplement(tap.supplementId, body, { signal });
      return null;
    }
    default:
      return assertNever(type, 'tipo da fila');
  }
}

// ─── CP-N2.3 (achado #11) — cancelar a rodada no logout ──────────────────────
//
// Antes: a rodada só percebia o logout DEPOIS do envio em andamento, e esse
// envio (e a sincronização de listas logo depois) saía com o token que estava
// indo embora → 401 → interceptor → um segundo logout / "sessão expirada".
// Agora o logout (sessionEnd) sobe a geração e aborta o pedido no ar; a
// rodada para antes do próximo passo, sem mexer na fila (os itens seguem
// guardados no nome da conta).
let runGeneration = 0;
let activeAbort: AbortController | null = null;

/** Para a rodada em andamento (e o pedido no ar). A fila não muda. */
export function cancelQueueRun(): void {
  runGeneration += 1;
  isReconnectSyncRequestedAgain = false;
  const abort = activeAbort;
  activeAbort = null;
  try {
    abort?.abort();
  } catch {
    // Melhor esforço.
  }
}
onSessionEnd(cancelQueueRun);

interface RunGuard {
  ownerId: string;
  signal: AbortSignal;
  /** A rodada ainda vale (mesma geração e mesma conta)? */
  isValid: () => boolean;
}

function startRunGuard(ownerId: string): RunGuard {
  const generation = runGeneration;
  const abort = new AbortController();
  activeAbort = abort;
  return {
    ownerId,
    signal: abort.signal,
    isValid: () => generation === runGeneration && currentUserId() === ownerId && !abort.signal.aborted,
  };
}

function recipeLabel(item: PendingLog): string | null {
  return pendingLogType(item) === 'blend' ? (item as PendingBlendLog).recipeName?.trim() || null : null;
}

function getSyncFailureMessage(item: PendingLog): string {
  const baseMessage = String(i18n.t('blend.syncFailed'));
  const name = recipeLabel(item);
  if (name) return `${name} · ${baseMessage}`;
  if (pendingLogType(item) === 'blend') return baseMessage;
  return String(i18n.t('queue.syncFailed', { date: formatQueueDay(item.localDate, i18n.language) }));
}

/**
 * Recusa definitiva: uma mensagem por item. Blend: o nome da receita + o
 * motivo (como antes). Registro rápido e água: "Um registro de dd/mm não foi
 * salvo: <motivo>" (sem nome de alimento — o toast é só na tela).
 */
function getPermanentFailureMessage(item: PendingLog, translationKey: TranslationKey, apiCode: string): string {
  const reason = String(i18n.t(translationKey));
  if (pendingLogType(item) === 'blend') {
    const name = recipeLabel(item);
    return name ? `${name} · ${reason}` : reason;
  }
  const date = formatQueueDay(item.localDate, i18n.language);
  if (apiCode === 'foodlog/date-out-of-window') {
    return String(i18n.t('queue.refusedOutOfWindow', { date, days: DATE_RULES.backdateMaxDays }));
  }
  // CP-N3.3 (Tarefa 7) — recusa da dieta com aviso claro (sem nome de refeição/alimento).
  const dietReason = dietRefusalReasonKey(apiCode);
  if (dietReason) return String(i18n.t('queue.refused', { date, reason: String(i18n.t(dietReason)) }));
  return String(i18n.t('queue.refused', { date, reason }));
}

/** CP-N3.3 — motivo próprio das recusas da dieta (o genérico do axios não diz o que houve). */
function dietRefusalReasonKey(apiCode: string): TranslationKey | null {
  switch (apiCode) {
    case DIET_PLAN_ERROR_CODES.mealNotFound.toLowerCase():
      return 'queue.reasons.mealNotFound';
    case DIET_PLAN_ERROR_CODES.optionNotFound.toLowerCase():
      return 'queue.reasons.optionNotFound';
    case DIET_PLAN_ERROR_CODES.optionEmpty.toLowerCase():
      return 'queue.reasons.optionEmpty';
    case DIET_PLAN_ERROR_CODES.notFound.toLowerCase():
      return 'queue.reasons.noDiet';
    case PLAN_PRO_REQUIRED_CODE.toLowerCase():
      return 'queue.reasons.proRequired';
    case USER_FOOD_ERROR_CODES.notFound.toLowerCase():
    case USER_FOOD_ERROR_CODES.invalidId.toLowerCase():
      return 'queue.reasons.userFoodNotFound';
    case SAVED_MEAL_ERROR_CODES.notFound.toLowerCase():
    case SAVED_MEAL_ERROR_CODES.invalidId.toLowerCase():
      return 'queue.reasons.savedMealNotFound';
    default:
      return null;
  }
}

function currentUserId(): string | undefined {
  return useAuthStore.getState().user?.id;
}

/**
 * "Tentar de novo" de um item que saiu da fila. Só volta se a MESMA conta
 * ainda estiver logada (achado da auditoria: o aviso fixo sobrevivia ao
 * logout e o toque punha o item de A na fila de B) e se não foi apagado.
 */
function buildRetryAction(item: PendingLog, ownerId: string): Parameters<typeof showPersistentToast>[1] {
  return {
    label: String(i18n.t('common.actions.retry')),
    onPress: () => {
      if (currentUserId() !== ownerId) return;
      if (isPendingLogTombstoned(item.clientRequestId)) return;
      requeuePendingLog(item);
      requestQueueSync();
    },
  };
}

/** O que mudou num envio: dias por tipo, para invalidar uma vez no fim. */
interface SentChanges {
  byKind: Map<DiaryChangeKind, Set<LocalDate>>;
}

function invalidationKind(type: PendingLogType): DiaryChangeKind {
  switch (type) {
    case 'hydration':
      return 'water';
    case 'supplement_check':
      return 'supplement';
    case 'blend':
    case 'food':
    case 'diet_meal':
    case 'user_food_log':
    case 'saved_meal_log':
      return 'food';
    default:
      return assertNever(type, 'tipo da fila');
  }
}

function recordSent(changes: SentChanges, item: PendingLog): void {
  const kind = invalidationKind(pendingLogType(item));
  const dates = changes.byKind.get(kind) ?? new Set<LocalDate>();
  dates.add(item.localDate);
  changes.byKind.set(kind, dates);
}

function byQueuedAt(a: PendingLog, b: PendingLog): number {
  return a.queuedAt.localeCompare(b.queuedAt);
}

async function processPendingLogQueue(changes: SentChanges): Promise<void> {
  // CP-N0.3a: a fila é da conta logada agora. Se a conta mudar (logout) no
  // meio do envio, para sem mexer na fila. CP-N2.3: item de OUTRA conta
  // (ownerId) nunca é enviado — fica para quando o dono entrar.
  const ownerId = currentUserId();
  if (!ownerId) return;
  const guard = startRunGuard(ownerId);

  const queue = getPendingLogs()
    .filter(item => isPendingLogOwnedBy(item, ownerId))
    .sort(byQueuedAt);

  let sentAny = false;
  for (const item of queue) {
    if (!guard.isValid()) return;

    // CP-N2.1: a lista acima é uma cópia. Confere o item AGORA: apagado no
    // Diário (fora da fila ou com lápide) não é enviado; segurado pelo
    // "Desfazer" fica na fila para o próximo envio.
    const requestId = item.clientRequestId;
    if (isPendingLogTombstoned(requestId)) {
      removePendingLog(item.localId);
      continue;
    }
    if (!isPendingLogQueued(requestId) || isPendingLogHeld(requestId)) continue;

    // Nunca rajada: pausa antes de cada envio depois do primeiro.
    if (sentAny && QUEUE_SEND_TIMING.spacingMs > 0) {
      await sleepImpl(QUEUE_SEND_TIMING.spacingMs);
      if (!guard.isValid()) return;
    }
    sentAny = true;

    const sink: { response: DietMealLogResponse | null } = { response: null };
    const outcome = await sendWithRateLimit(item, guard, sink);
    if (outcome === 'stop') return;
    if (outcome === 'sent') {
      removePendingLog(item.localId);
      recordSent(changes, item);
      // Apagado enquanto o envio estava no ar: o registro chegou ao servidor
      // depois do apagar — remove de lá também (best-effort; a lápide segue).
      if (isPendingLogTombstoned(requestId)) {
        if (item.type === 'diet_meal') {
          // CP-N3.3 (revisão): só a marcação QUE ESTE envio gravou, e só se
          // nada mais novo da mesma refeição/dia existe (lateDietMarkHandler).
          if (sink.response) await lateDietMarkHandler(item, sink.response).catch(() => undefined);
        } else if (item.type !== 'supplement_check') {
          await deleteServerLogByClientRequestId(pendingLogType(item), requestId, item.localDate).catch(() => undefined);
        }
      }
    }
  }
}

type SendOutcome = 'sent' | 'dropped' | 'kept' | 'stop';

// ─── CP-N3.3 (revisão) — marcação da dieta que chegou depois da lápide ───────

/**
 * Padrão: apaga só se ainda é ela e não há marcação mais nova na fila. A
 * marcação (features/diet/marking/lateDietMark) registra a sua versão, que
 * considera também o toque no ar e, no Desfazer de substituição (G3), reenvia
 * o anterior.
 */
const lateDietMarkHandler: LateDietMarkHandler = async (item, response) => {
  const registered = getLateDietMarkHandler();
  if (registered) return registered(item, response);
  await deleteLateDietMarkIfCurrent(item.localDate, response, () => getPendingDietMeals(item.localDate, item.mealId).length > 0);
};

/**
 * Envia um item, esperando o 429 (Retry-After ou backoff) sem gastar
 * tentativa. 'stop' = parar o envio inteiro (sem rede, sessão, servidor
 * mal ou 429 que não passa).
 */
async function sendWithRateLimit(
  item: PendingLog,
  guard: RunGuard,
  sink: { response: DietMealLogResponse | null },
): Promise<SendOutcome> {
  const { ownerId } = guard;
  for (let waits = 0; ; waits += 1) {
    try {
      sink.response = await sendPendingLog(item, guard.signal);
      if (!guard.isValid()) return 'stop';
      return 'sent';
    } catch (error) {
      // Cancelada (logout) ou outra conta: para sem mexer no item.
      if (!guard.isValid()) return 'stop';

      // CP-N2.1: apagado no meio do envio — a falha não o devolve à fila.
      if (isPendingLogTombstoned(item.clientRequestId)) {
        removePendingLog(item.localId);
        return 'dropped';
      }

      const classified = classifyQueueError(error);
      switch (classified.kind) {
        case 'network':
        case 'session':
          // Sem rede ou sem sessão: os próximos falhariam igual. Não gasta tentativa.
          return 'stop';
        case 'rateLimited': {
          if (waits >= QUEUE_SEND_TIMING.maxRateLimitWaits) return 'stop';
          const wait = classified.retryAfterMs ?? QUEUE_SEND_TIMING.rateLimitBackoffMs * 2 ** waits;
          if (wait > RETRY_AFTER_MAX_MS) return 'stop';
          await sleepImpl(wait);
          if (!guard.isValid()) return 'stop';
          continue;
        }
        case 'permanent':
          // CP-N1.2: o servidor recusou de vez — sai com um aviso, e o resto segue.
          removePendingLog(item.localId);
          showToast({
            tone: 'error',
            message: getPermanentFailureMessage(item, classified.translationKey, classified.apiCode),
            duration: PERMANENT_FAILURE_TOAST_DURATION_MS,
          });
          return 'dropped';
        case 'server':
        case 'unknown': {
          // Gasta UMA tentativa (na mesma posição da fila) e para o envio: com o
          // servidor mal, os próximos só gastariam tentativa também.
          const nextAttemptCount = item.attemptCount + 1;
          if (nextAttemptCount >= QUEUE_MAX_SERVER_ATTEMPTS) {
            removePendingLog(item.localId);
            showPersistentToast(getSyncFailureMessage(item), buildRetryAction(item, ownerId), { tone: 'error' });
            return 'dropped';
          }
          setPendingLogAttemptCount(item.localId, nextAttemptCount);
          return 'stop';
        }
      }
    }
  }
}

async function invalidateAfterQueue(queryClient: QueryClient, changes: SentChanges): Promise<void> {
  const jobs: Array<Promise<unknown>> = [];
  for (const [kind, dates] of changes.byKind) {
    // diaryInvalidation: o dia de cada item, período, perfil, missões,
    // relatório e o histórico do tipo (blends ou água).
    jobs.push(invalidateAfterDiaryChange(queryClient, [...dates], kind));
  }
  // Como antes: o que a fila de blends sempre atualizava (blends do período,
  // perfil, missões, suplementos) — barato e cobre o arranque.
  jobs.push(invalidateCriticalQueries(queryClient));
  await Promise.allSettled(jobs);
}

async function invalidateCriticalQueries(queryClient: QueryClient): Promise<void> {
  await Promise.allSettled([
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.blendHistory }),
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile }),
    // CP-N2.2: o blend enviado também conta nas missões do dia.
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dailyMissions }),
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.supplementStack }),
    // CP-N2.1: o registro enviado entra no Diário (dia e período).
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.nutritionDay }),
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.nutritionHistory }),
  ]);
}

function getShoppingListSyncFailureMessage(shoppingList: ShoppingListDetail): string {
  const listName = shoppingList.name.trim();
  const baseMessage = String(i18n.t('shoppingList.syncFailedPersistent'));

  if (listName) {
    return `${listName} · ${baseMessage}`;
  }

  return baseMessage;
}

function buildShoppingListRetryAction(listId: string): Parameters<typeof showPersistentToast>[1] {
  return {
    label: String(i18n.t('common.actions.retry')),
    onPress: () => {
      shoppingListSyncAttempts.delete(listId);
      markListDirty(listId);
    },
  };
}

async function syncDirtyShoppingLists(queryClient: QueryClient): Promise<void> {
  const dirtyListIds = getDirtyLists();

  for (const listId of dirtyListIds) {
    const shoppingList = queryClient.getQueryData<ShoppingListDetail>([
      ...QUERY_KEYS.shoppingListDetail,
      listId,
    ]);

    if (!shoppingList) {
      continue;
    }

    try {
      const updatedShoppingList = await updateItems(listId, shoppingList.items);

      queryClient.setQueryData(
        [...QUERY_KEYS.shoppingListDetail, listId],
        updatedShoppingList,
      );

      shoppingListSyncAttempts.delete(listId);
      markListClean(listId);
    } catch {
      const nextAttemptCount = (shoppingListSyncAttempts.get(listId) ?? 0) + 1;

      if (nextAttemptCount >= SHOPPING_LIST_SYNC_MAX_ATTEMPTS) {
        shoppingListSyncAttempts.delete(listId);
        // Para de tentar sozinho — o dado fica divergente do servidor até o
        // usuário intervir manualmente pelo toast (mesmo padrão do blend log).
        markListClean(listId);
        showPersistentToast(
          getShoppingListSyncFailureMessage(shoppingList),
          buildShoppingListRetryAction(listId),
          { tone: 'error' },
        );
        continue;
      }

      shoppingListSyncAttempts.set(listId, nextAttemptCount);
      // Mantém a flag dirty para nova tentativa no próximo reconnect.
    }
  }
}

// triggerReconnectSync não tinha proteção própria contra chamada concorrente
// (achado verificado na Tarefa 9 do FIX-5) — agora que existe um segundo
// gatilho além da transição offline→online (a checagem de startup em
// useNetworkStatus.ts), duas chamadas podem coincidir na mesma sessão. Sem
// essa flag, ambas rodariam em paralelo, duplicando o trabalho (e, no pior
// caso, tentando o mesmo POST/PATCH de sync duas vezes ao mesmo tempo).
let isReconnectSyncInProgress = false;
// CP-N1.2: um gatilho que chega DURANTE um envio (ex.: a fila da conta volta
// no login enquanto o envio do arranque ainda roda) não pode se perder — o
// envio em andamento já leu a fila antiga. Marca e roda mais uma vez no fim.
let isReconnectSyncRequestedAgain = false;

// CP-N2.3 — o último QueryClient visto: "Tentar de novo", "Tentar enviar
// agora", soltar o Desfazer e a sessão que volta pedem um envio sem ter o
// QueryClient na mão (achado: antes o item ficava parado até a rede cair e
// voltar ou o app reabrir).
let lastQueryClient: QueryClient | null = null;

/** Pede um envio da fila agora (sem QueryClient registrado ainda: não faz nada). */
export function requestQueueSync(): void {
  if (lastQueryClient) void triggerReconnectSync(lastQueryClient).catch(() => undefined);
}
registerQueueSyncHandler(requestQueueSync);

/** O app registra o QueryClient cedo (useNetworkStatus): o pedido de envio funciona mesmo antes do 1º envio. */
export function bindQueueQueryClient(queryClient: QueryClient): void {
  lastQueryClient = queryClient;
}

/** Só para testes. */
export function resetQueueSyncForTests(): void {
  lastQueryClient = null;
}

export async function triggerReconnectSync(queryClient: QueryClient): Promise<void> {
  lastQueryClient = queryClient;
  if (isReconnectSyncInProgress) {
    isReconnectSyncRequestedAgain = true;
    return;
  }

  isReconnectSyncInProgress = true;

  try {
    do {
      isReconnectSyncRequestedAgain = false;
      await runReconnectSyncOnce(queryClient);
    } while (isReconnectSyncRequestedAgain);
  } finally {
    isReconnectSyncInProgress = false;
    isReconnectSyncRequestedAgain = false;
  }
}

async function runReconnectSyncOnce(queryClient: QueryClient): Promise<void> {
  const generation = runGeneration;
  const changes: SentChanges = { byKind: new Map() };
  try {
    await processPendingLogQueue(changes);
  } catch {
    // O reconnect sync é best-effort: falhas da fila não devem interromper
    // os próximos passos de revalidação do estado do app.
  }
  // CP-N2.3: logout no meio — nada de invalidar nem de sincronizar listas
  // (pedidos novos com o token que foi embora).
  if (generation !== runGeneration) return;

  try {
    await invalidateAfterQueue(queryClient, changes);
  } catch {
    // Invalidação de cache falha em silêncio; a próxima navegação ou ação do
    // usuário ainda pode disparar refetch normalmente.
  }

  try {
    useNetworkStore.getState().markSyncCompleted();
  } catch {
    // A limpeza da flag local não deve propagar erro para a camada de hook.
  }

  if (generation !== runGeneration) return;
  try {
    await syncDirtyShoppingLists(queryClient);
  } catch {
    // A sincronização de listas também é best-effort e não deve quebrar o fluxo.
  }
}
