import type { CreateBlendLogInput } from '@blendi/shared';
import type { ShoppingListDetail } from '@blendi/shared';
import type { QueryClient } from '@tanstack/react-query';

import i18n, { type TranslationKey } from '../locales/i18n';
import { QUERY_KEYS } from '../config/cache.config';
import {
  createBlendLog,
  isNetworkBlendLogError,
  isPermanentBlendLogError,
} from '../services/blendLog.service';
import { updateItems } from '../services/shoppingList.service';
import { useAuthStore } from '../store/auth.store';
import { useNetworkStore } from '../store/network.store';
import {
  addPendingBlend,
  getPendingBlends,
  isPendingBlendHeld,
  isPendingBlendQueued,
  isPendingBlendTombstoned,
  removePendingBlend,
  type PendingBlendLog,
} from './pendingBlends.utils';
import { deleteServerBlendByClientRequestId } from './diaryServerDelete.utils';
import { getDirtyLists, markListClean, markListDirty } from './shoppingListSync.utils';
import { showPersistentToast, showToast } from './toast.events';

const SHOPPING_LIST_SYNC_MAX_ATTEMPTS = 3;
/** CP-N1.2 — aviso de blend recusado de vez (mais longo que o toast curto). */
const PERMANENT_FAILURE_TOAST_DURATION_MS = 6000;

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
    // CP-N1.2a: a refeição da hora em que o blend terminou e o favorito de
    // origem (antes ficava de fora: a missão de favorito não contava para
    // blend offline — a regra da missão não mudou, só o dado chega).
    mealSlot: pendingBlend.mealSlot,
    // CP-N1.4b: a hora em que o blend terminou (item antigo: queuedAt), para
    // o servidor contar o streak/XP pelo dia certo — também no "Tentar de
    // novo", que regrava o item a partir daqui.
    completedAt: pendingBlend.completedAt,
    ...(pendingBlend.fromFavoriteId ? { fromFavoriteId: pendingBlend.fromFavoriteId } : {}),
  };
}

function getSyncFailureMessage(pendingBlend: PendingBlendLog): string {
  const recipeName = pendingBlend.recipeName?.trim();
  const baseMessage = String(i18n.t('blend.syncFailed'));

  if (recipeName) {
    return `${recipeName} · ${baseMessage}`;
  }

  return baseMessage;
}

/**
 * CP-N1.2 — Recusa definitiva (dia com 100 registros, dia fora da janela,
 * corpo inválido): a mensagem traduzida do código, no mesmo toast de
 * sempre, com o nome da receita na frente. Sem "Tentar de novo".
 */
function getPermanentFailureMessage(pendingBlend: PendingBlendLog, translationKey: TranslationKey): string {
  const recipeName = pendingBlend.recipeName?.trim();
  const baseMessage = String(i18n.t(translationKey));
  return recipeName ? `${recipeName} · ${baseMessage}` : baseMessage;
}

function requeueForManualRetry(pendingBlend: PendingBlendLog): void {
  // CP-N2.1: apagado no Diário depois do aviso → não volta.
  if (isPendingBlendTombstoned(pendingBlend.clientRequestId)) return;
  addPendingBlend(toCreateBlendLogInput(pendingBlend));
}

function buildRetryAction(
  pendingBlend: PendingBlendLog
): Parameters<typeof showPersistentToast>[1] {
  return {
    label: String(i18n.t('common.actions.retry')),
    onPress: () => {
      requeueForManualRetry(pendingBlend);
    },
  };
}

function currentUserId(): string | undefined {
  return useAuthStore.getState().user?.id;
}

async function processPendingBlendQueue(): Promise<void> {
  // CP-N0.3a: a fila é da conta logada agora. Se a conta mudar (logout) no
  // meio do envio, para sem mexer na fila — o logout já a guardou no nome da
  // conta anterior, e devolver um item aqui o mandaria pela conta seguinte.
  const ownerId = currentUserId();
  if (!ownerId) {
    return;
  }

  const pendingBlends = getPendingBlends();

  for (const pendingBlend of pendingBlends) {
    if (currentUserId() !== ownerId) {
      return;
    }

    // CP-N2.1: a lista acima é uma cópia. Confere o item AGORA: apagado no
    // Diário (fora da fila ou com lápide) não é enviado; segurado pelo
    // "Desfazer" fica na fila para o próximo envio.
    const requestId = pendingBlend.clientRequestId;
    if (isPendingBlendTombstoned(requestId)) {
      removePendingBlend(pendingBlend.localId);
      continue;
    }
    if (!isPendingBlendQueued(requestId) || isPendingBlendHeld(requestId)) {
      continue;
    }

    try {
      // 201 (gravado agora) e 200 (já estava gravado) são sucesso.
      await createBlendLog(toCreateBlendLogInput(pendingBlend));
      if (currentUserId() !== ownerId) {
        return;
      }
      removePendingBlend(pendingBlend.localId);
      // Apagado enquanto o envio estava no ar: o blend chegou ao servidor
      // depois do apagar — remove de lá também (best-effort; a lápide segue).
      if (isPendingBlendTombstoned(requestId)) {
        await deleteServerBlendByClientRequestId(requestId, pendingBlend.localDate).catch(() => undefined);
      }
    } catch (error) {
      if (currentUserId() !== ownerId) {
        return;
      }

      // CP-N2.1: apagado no meio do envio — a falha não o devolve à fila.
      if (isPendingBlendTombstoned(requestId)) {
        removePendingBlend(pendingBlend.localId);
        continue;
      }

      // CP-N1.2: o servidor recusou de vez — tentar de novo nunca daria certo.
      if (isPermanentBlendLogError(error)) {
        removePendingBlend(pendingBlend.localId);
        showToast({
          message: getPermanentFailureMessage(pendingBlend, error.translationKey),
          duration: PERMANENT_FAILURE_TOAST_DURATION_MS,
        });
        continue;
      }

      // CP-N1.2: sem resposta (sem rede, timeout) não gasta tentativa — antes,
      // abrir o app sem internet três vezes tirava o blend da fila. Para o
      // resto da fila também: sem rede, os próximos falhariam igual.
      if (isNetworkBlendLogError(error)) {
        return;
      }

      const nextAttemptCount = pendingBlend.attemptCount + 1;

      removePendingBlend(pendingBlend.localId);

      if (nextAttemptCount >= 3) {
        showPersistentToast(getSyncFailureMessage(pendingBlend), buildRetryAction(pendingBlend));
        continue;
      }

      const retryablePendingBlend: PendingBlendLog = {
        ...pendingBlend,
        attemptCount: nextAttemptCount,
      };

      addPendingBlend(retryablePendingBlend);
    }
  }
}

async function invalidateCriticalQueries(queryClient: QueryClient): Promise<void> {
  await Promise.allSettled([
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.blendLogsToday }),
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.blendHistory }),
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile }),
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.hydrationToday }),
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.supplementStack }),
    // CP-N2.1: o blend enviado entra no Diário (dia e período).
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

export async function triggerReconnectSync(queryClient: QueryClient): Promise<void> {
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
  try {
    await processPendingBlendQueue();
  } catch {
    // O reconnect sync é best-effort: falhas da fila não devem interromper
    // os próximos passos de revalidação do estado do app.
  }

  try {
    await invalidateCriticalQueries(queryClient);
  } catch {
    // Invalidação de cache falha em silêncio; a próxima navegação ou ação do
    // usuário ainda pode disparar refetch normalmente.
  }

  try {
    useNetworkStore.getState().markSyncCompleted();
  } catch {
    // A limpeza da flag local não deve propagar erro para a camada de hook.
  }

  try {
    await syncDirtyShoppingLists(queryClient);
  } catch {
    // A sincronização de listas também é best-effort e não deve quebrar o fluxo.
  }
}