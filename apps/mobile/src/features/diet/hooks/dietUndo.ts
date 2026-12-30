// apps/mobile/src/features/diet/hooks/dietUndo.ts
// CP-N3.2 — Arquivar alimento / apagar refeição salva com "Desfazer".
//
// A API não tem como DESARQUIVAR (o PATCH de /user-foods é strict, sem
// archivedAt) e o DELETE de /saved-meals apaga de verdade. Então o Desfazer
// segue o padrão do Diário (features/diary/diaryUndo.ts): o item SOME da lista
// na hora (lista de escondidos), o DELETE só sai quando a janela do toast
// (UNDO_WINDOW_MS, a mesma do Diário) acaba, quando o app vai para o segundo
// plano, quando a tela sai (flushDietDeletions — useDietUndoLifecycle) ou
// quando outro item é apagado (um pendente por vez). "Desfazer" só tira o
// item dos escondidos, sem falar com o servidor. Falhou → o item volta e um
// aviso diz por quê. Fim de sessão → o pendente é DESCARTADO (nada vai ao
// servidor com a conta saindo).
// B4 (correções): no DELETE efetivo, o item sai das listas do cache (ativas e
// inativas) ANTES de deixar de ser escondido — não reaparece por cache velho.
// B3 (correções): a cota do "criar" desconta os escondidos do tipo
// (countHiddenDietDeletions) — arquivar libera a vaga na hora.

import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import i18n from '../../../locales/i18n';
import { onSessionEnd } from '../../../utils/sessionEnd.utils';
import { dismissToastByKey, showToast } from '../../../utils/toast.events';
import { UNDO_WINDOW_MS } from '../../diary/diaryUndo';
import { toDietServiceError } from '../api/dietServiceError';
import { deleteSavedMeal } from '../api/savedMeals.service';
import { archiveUserFood } from '../api/userFoods.service';
import { afterSavedMealChanged, afterUserFoodChanged, removeDeletedFromDietLists } from './dietInvalidation';
import {
  dietDeletionKey,
  getHiddenDietKeys,
  hideDietKey,
  resetHiddenDietKeys,
  unhideDietKey,
  type DietDeletionTarget,
} from './dietUndoHidden';

export {
  countHiddenDietDeletions,
  dietDeletionKey,
  useHiddenDietKeys,
  type DietDeletionTarget,
} from './dietUndoHidden';

const DIET_UNDO_TOAST_KEY = 'diet-undo';

interface PendingDeletion {
  key: string;
  target: DietDeletionTarget;
  timer: ReturnType<typeof setTimeout>;
}

let queryClientRef: QueryClient | null = null;
let pending: PendingDeletion | null = null;
let sessionGeneration = 0;

const unhide = unhideDietKey;

export function bindDietUndoQueryClient(queryClient: QueryClient): void {
  queryClientRef = queryClient;
}

async function deleteOnServer(target: DietDeletionTarget): Promise<void> {
  if (target.kind === 'userFood') await archiveUserFood(target.id);
  else await deleteSavedMeal(target.id);
}

/** DELETE feito (204) ou o item já não existia (404): some do cache, deixa de ser escondido, relê. */
async function afterEffectiveDeletion(entry: PendingDeletion, decrementCount: boolean): Promise<void> {
  const queryClient = queryClientRef;
  if (queryClient) removeDeletedFromDietLists(queryClient, entry.target, { decrementCount });
  unhide(entry.key);
  if (!queryClient) return;
  if (entry.target.kind === 'userFood') await afterUserFoodChanged(queryClient, entry.target.id);
  else await afterSavedMealChanged(queryClient, entry.target.id);
}

function deletionFailedMessage(error: ReturnType<typeof toDietServiceError>): string {
  if (error.isNetwork) return String(i18n.t('diet.common.needsInternet'));
  if (error.timedOut) return String(i18n.t('diet.common.saveUnconfirmed'));
  return String(i18n.t('dietLists.deleteFailed'));
}

async function commit(entry: PendingDeletion): Promise<void> {
  clearTimeout(entry.timer);
  if (pending?.key === entry.key) pending = null;
  dismissToastByKey(DIET_UNDO_TOAST_KEY);
  const generation = sessionGeneration;
  try {
    await deleteOnServer(entry.target);
    if (generation !== sessionGeneration) return;
    await afterEffectiveDeletion(entry, true);
  } catch (error) {
    if (generation !== sessionGeneration) return;
    const typed = toDietServiceError(error);
    // 404: já não existe (apagado em outro aparelho) — conta como feito.
    if (typed.isNotFound) {
      await afterEffectiveDeletion(entry, false);
      return;
    }
    unhide(entry.key);
    showToast({ message: deletionFailedMessage(typed), forceCustom: true, tone: 'error' });
  }
}

/**
 * Arquiva/apaga com Desfazer. `message` = texto do toast (ex.:
 * t('userFoods.archived')). O pendente anterior é confirmado agora.
 */
export function scheduleDietDeletion(target: DietDeletionTarget, message: string): void {
  const key = dietDeletionKey(target);
  if (pending?.key === key) return;
  if (pending) void commit(pending);

  hideDietKey(key);

  const entry: PendingDeletion = {
    key,
    target,
    timer: setTimeout(() => {
      void commit(entry);
    }, UNDO_WINDOW_MS),
  };
  pending = entry;

  showToast({
    key: DIET_UNDO_TOAST_KEY,
    message,
    duration: UNDO_WINDOW_MS,
    forceCustom: true,
    action: { label: String(i18n.t('dietLists.undo')), onPress: () => undoDietDeletion(key) },
  });
}

/** "Desfazer": cancela sem falar com o servidor. */
export function undoDietDeletion(key: string): void {
  if (pending?.key !== key) return;
  const entry = pending;
  pending = null;
  clearTimeout(entry.timer);
  unhide(key);
  dismissToastByKey(DIET_UNDO_TOAST_KEY);
}

/** Confirma já o pendente (tela saindo, app no segundo plano). */
export function flushDietDeletions(): Promise<void> {
  return pending ? commit(pending) : Promise.resolve();
}

/**
 * Nas telas de lista (Meus alimentos, Refeições salvas): liga o QueryClient e
 * confirma o pendente ao ir para o segundo plano e ao sair da tela.
 */
export function useDietUndoLifecycle(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    bindDietUndoQueryClient(queryClient);
  }, [queryClient]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') void flushDietDeletions();
    });
    return () => {
      subscription.remove();
      void flushDietDeletions();
    };
  }, []);
}

/** Fim de sessão: descarta o pendente e os escondidos. */
export function resetDietUndoForSessionEnd(): void {
  sessionGeneration += 1;
  const entry = pending;
  pending = null;
  if (entry) clearTimeout(entry.timer);
  dismissToastByKey(DIET_UNDO_TOAST_KEY);
  if (getHiddenDietKeys().size > 0) resetHiddenDietKeys();
}
onSessionEnd(resetDietUndoForSessionEnd);

/** Só para testes. */
export function resetDietUndoForTests(): void {
  if (pending) clearTimeout(pending.timer);
  pending = null;
  queryClientRef = null;
  resetHiddenDietKeys({ dropListeners: true });
}
