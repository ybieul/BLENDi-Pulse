// CP-N2.1 — Apagar com "Desfazer" no Diário.
//
// Como funciona:
//   1. Apagar some com o item NA HORA (fica numa lista de escondidos) e abre o
//      toast "Registro apagado · Desfazer" por UNDO_WINDOW_MS.
//   2. Nada vai ao servidor durante a janela. "Desfazer" só tira o item da
//      lista de escondidos (e manda `log_undone`, sem nenhum dado do registro).
//   3. O apagar de verdade sai quando a janela acaba, quando o app vai para o
//      segundo plano ou quando a tela do Diário sai (flushDiaryDeletions), ou
//      quando outro item é apagado (um pendente por vez: o anterior é
//      confirmado na hora).
//   4. Falhou: o item volta e um aviso aparece. 404 conta como apagado.
//
// Blend "Aguardando envio" (fila offline): durante a janela o envio dele fica
// SEGURADO (holdPendingBlend) — desfazer não fala com o servidor. Confirmado,
// sai da fila pelo clientRequestId com lápide; se o envio já tinha chegado ao
// servidor, é apagado lá também (achado: blend recriado pela fila).
//
// O relógio da janela é deste módulo (não do toast): no Android o toast é o
// nosso (forceCustom) e fecha junto, mas a regra não depende dele.

import { useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { LocalDate } from '@blendi/shared';

import i18n from '../../locales/i18n';
import { trackEvent } from '../../services/analytics.service';
import { deleteHydrationLog } from '../../services/hydration.service';
import { deleteFoodLog } from '../../services/nutrition.service';
import { invalidateAfterDiaryChange } from '../../utils/diaryInvalidation.utils';
import {
  deleteServerBlendByClientRequestId,
  deleteServerLogByClientRequestId,
} from '../../utils/diaryServerDelete.utils';
// Os nomes "Blend" valem para a fila inteira (CP-N2.3: blend, registro rápido e água).
import {
  holdPendingBlend,
  releasePendingBlend,
  removePendingBlendByClientRequestId,
  type PendingLogType,
} from '../../utils/pendingBlends.utils';
import { classifyQueueError } from '../../utils/queueErrors.utils';
import { onSessionEnd } from '../../utils/sessionEnd.utils';
import { dismissToastByKey, showToast } from '../../utils/toast.events';

export const UNDO_WINDOW_MS = 5_000;
const UNDO_TOAST_KEY = 'diary-undo';
const FAILURE_TOAST_MS = 4_000;

export type DiaryDeletionTarget =
  | { kind: 'food'; id: string; localDate: LocalDate }
  | { kind: 'water'; id: string; localDate: LocalDate }
  /** CP-N2.3 — item da fila de qualquer tipo (sem logType: blend, como antes). */
  | { kind: 'queue'; clientRequestId: string; localDate: LocalDate; logType?: PendingLogType };

/** Chave estável do item na tela (a mesma usada para escondê-lo). */
export function diaryItemKey(target: DiaryDeletionTarget): string {
  return target.kind === 'queue' ? `queue:${target.clientRequestId.toLowerCase()}` : `${target.kind}:${target.id}`;
}

interface PendingDeletion {
  key: string;
  target: DiaryDeletionTarget;
  timer: ReturnType<typeof setTimeout>;
}

let queryClientRef: QueryClient | null = null;
let pending: PendingDeletion | null = null;
/** Escondidos: na janela do desfazer E durante o apagar no servidor. */
let hidden: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
/**
 * CP-N2.3 (achado #8): sobe a cada fim de sessão. Um apagar que já estava no
 * servidor quando a conta saiu termina sem mexer no estado da conta seguinte
 * (nem mostra o aviso de falha para ela).
 */
let sessionGeneration = 0;

function setHidden(next: Set<string>): void {
  hidden = next;
  listeners.forEach(listener => listener());
}

function hide(key: string): void {
  const next = new Set(hidden);
  next.add(key);
  setHidden(next);
}

function unhide(key: string): void {
  if (!hidden.has(key)) return;
  const next = new Set(hidden);
  next.delete(key);
  setHidden(next);
}

/** O Diário registra o QueryClient (para invalidar depois de apagar). */
export function bindDiaryUndoQueryClient(queryClient: QueryClient): void {
  queryClientRef = queryClient;
}

async function deleteOnServer(target: DiaryDeletionTarget): Promise<void> {
  if (target.kind === 'food') return deleteFoodLog(target.id);
  if (target.kind === 'water') return deleteHydrationLog(target.id);
  const wasQueued = removePendingBlendByClientRequestId(target.clientRequestId);
  if (!wasQueued) {
    // Já tinha saído da fila (enviado): apaga o que chegou ao servidor.
    if (target.logType === undefined || target.logType === 'blend') {
      await deleteServerBlendByClientRequestId(target.clientRequestId, target.localDate);
    } else {
      await deleteServerLogByClientRequestId(target.logType, target.clientRequestId, target.localDate);
    }
  }
}

function kindForInvalidation(target: DiaryDeletionTarget): 'food' | 'water' {
  if (target.kind === 'queue') return target.logType === 'hydration' ? 'water' : 'food';
  return target.kind === 'water' ? 'water' : 'food';
}

async function commit(entry: PendingDeletion): Promise<void> {
  clearTimeout(entry.timer);
  if (pending?.key === entry.key) pending = null;
  dismissToastByKey(UNDO_TOAST_KEY);
  const generation = sessionGeneration;
  try {
    await deleteOnServer(entry.target);
    if (generation !== sessionGeneration) return;
    if (queryClientRef) {
      await invalidateAfterDiaryChange(queryClientRef, [entry.target.localDate], kindForInvalidation(entry.target));
    }
    // Some de vez: o dado novo do servidor já não tem o item.
    unhide(entry.key);
  } catch (error) {
    if (generation !== sessionGeneration) return;
    if (entry.target.kind === 'queue') releasePendingBlend(entry.target.clientRequestId);
    unhide(entry.key);
    // CP-N2.3 (decisão 1): apagar do servidor precisa de internet — o item
    // volta e o aviso diz por quê.
    const offline = classifyQueueError(error).kind === 'network';
    showToast({
      tone: 'error',
      message: String(i18n.t(offline ? 'diary.needsInternet' : 'diary.deleteFailed')),
      duration: FAILURE_TOAST_MS,
      forceCustom: true,
    });
  }
}

/** Apaga com desfazer. O apagar anterior ainda pendente é confirmado agora. */
export function scheduleDiaryDeletion(target: DiaryDeletionTarget): void {
  const key = diaryItemKey(target);
  if (pending?.key === key) return;
  if (pending) void commit(pending);

  if (target.kind === 'queue') holdPendingBlend(target.clientRequestId);
  hide(key);

  const entry: PendingDeletion = {
    key,
    target,
    timer: setTimeout(() => {
      void commit(entry);
    }, UNDO_WINDOW_MS),
  };
  pending = entry;

  showToast({
    key: UNDO_TOAST_KEY,
    message: String(i18n.t('diary.deleted')),
    duration: UNDO_WINDOW_MS,
    forceCustom: true,
    action: {
      label: String(i18n.t('diary.undo')),
      onPress: () => undoDiaryDeletion(key),
    },
  });
}

/** "Desfazer": cancela sem falar com o servidor. */
export function undoDiaryDeletion(key: string): void {
  if (pending?.key !== key) return;
  const entry = pending;
  pending = null;
  clearTimeout(entry.timer);
  if (entry.target.kind === 'queue') releasePendingBlend(entry.target.clientRequestId);
  unhide(key);
  dismissToastByKey(UNDO_TOAST_KEY);
  trackEvent('log_undone', {});
}

/** Confirma já o apagar pendente (app em segundo plano, tela do Diário saindo). */
export function flushDiaryDeletions(): Promise<void> {
  if (!pending) return Promise.resolve();
  return commit(pending);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ReadonlySet<string> {
  return hidden;
}

/** Escondidos agora (fora do React). */
export const getHiddenDiaryKeys = getSnapshot;

/** Chaves (diaryItemKey) escondidas agora. */
export function useHiddenDiaryKeys(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * CP-N2.3 (achado #8) — Fim de sessão (Sair, logout forçado, excluir conta):
 * o apagar ainda na janela do Desfazer é DESCARTADO (nada vai ao servidor
 * com a sessão saindo; o item volta a aparecer no próximo login da conta), a
 * marca de "segurado" sai da fila (que é guardada no nome da conta), e os
 * escondidos são limpos — a próxima conta começa sem nada escondido.
 */
export function resetDiaryUndoForSessionEnd(): void {
  sessionGeneration += 1;
  const entry = pending;
  pending = null;
  if (entry) {
    clearTimeout(entry.timer);
    if (entry.target.kind === 'queue') {
      try {
        releasePendingBlend(entry.target.clientRequestId);
      } catch {
        // Melhor esforço.
      }
    }
  }
  dismissToastByKey(UNDO_TOAST_KEY);
  if (hidden.size > 0) setHidden(new Set());
}
onSessionEnd(resetDiaryUndoForSessionEnd);

/** Só para testes. */
export function resetDiaryUndoForTests(): void {
  if (pending) clearTimeout(pending.timer);
  pending = null;
  queryClientRef = null;
  hidden = new Set();
  listeners.clear();
}
