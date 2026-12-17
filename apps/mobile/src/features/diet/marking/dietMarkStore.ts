// apps/mobile/src/features/diet/marking/dietMarkStore.ts
// CP-N3.3 (M5) — Estado em memória da marcação (fora do React):
//   • toque no ar (otimista): dietMarkKey → valores que a tela mostra até a
//     resposta voltar (o card e o Diário leem pelo useSendingDietMarks);
//   • cadeia SERIAL por (dia, refeição): marcar, mudar a porção, desmarcar e
//     Desfazer da mesma refeição rodam um depois do outro, na ordem do toque
//     — o Desfazer tocado antes do POST voltar espera o POST;
//   • trava SÍNCRONA do toque (toque duplo não marca duas vezes).
// Fim de sessão: tudo limpo (a conta seguinte não herda nada).

import { useSyncExternalStore } from 'react';

import { onSessionEnd } from '../../../utils/sessionEnd.utils';
import type { DietSendingMark } from './dietDayView';

let sending: ReadonlyMap<string, DietSendingMark> = new Map();
const tokens = new Map<string, number>();
let nextToken = 0;
const listeners = new Set<() => void>();
const chains = new Map<string, Promise<unknown>>();
const tapLocks = new Set<string>();

function emit(): void {
  listeners.forEach(listener => {
    try {
      listener();
    } catch {
      // Um ouvinte com erro não impede os outros.
    }
  });
}

/** Mostra o toque como feito (otimista). Devolve a ficha para limpar só este. */
export function setSendingDietMark(key: string, mark: DietSendingMark): number {
  nextToken += 1;
  tokens.set(key, nextToken);
  const next = new Map(sending);
  next.set(key, mark);
  sending = next;
  emit();
  return nextToken;
}

/** Tira o otimista — só se ainda for o do mesmo toque (um toque mais novo fica). */
export function clearSendingDietMark(key: string, token: number): void {
  if (tokens.get(key) !== token) return;
  tokens.delete(key);
  if (!sending.has(key)) return;
  const next = new Map(sending);
  next.delete(key);
  sending = next;
  emit();
}

export function getSendingDietMarks(): ReadonlyMap<string, DietSendingMark> {
  return sending;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSendingDietMarks(): ReadonlyMap<string, DietSendingMark> {
  return useSyncExternalStore(subscribe, getSendingDietMarks, getSendingDietMarks);
}

/**
 * Roda `task` depois de tudo o que já está na fila desta refeição/dia (uma
 * falha não trava a cadeia). Devolve o resultado da própria `task`.
 */
export function runDietMarkSerial<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = chains.get(key) ?? Promise.resolve();
  const run = previous.then(task, task);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  chains.set(key, settled);
  void settled.then(() => {
    if (chains.get(key) === settled) chains.delete(key);
  });
  return run;
}

/**
 * Trava síncrona do TOQUE (M5): true = pode seguir (e trava); false = já há
 * um toque desta refeição em andamento (toque duplo — ignorado). Solte com
 * releaseDietTapLock quando o toque terminar.
 */
export function acquireDietTapLock(key: string): boolean {
  if (tapLocks.has(key)) return false;
  tapLocks.add(key);
  return true;
}

export function releaseDietTapLock(key: string): void {
  tapLocks.delete(key);
}

/** Fim de sessão / testes. */
export function resetDietMarkStore(): void {
  sending = new Map();
  tokens.clear();
  chains.clear();
  tapLocks.clear();
  emit();
}
onSessionEnd(resetDietMarkStore);
