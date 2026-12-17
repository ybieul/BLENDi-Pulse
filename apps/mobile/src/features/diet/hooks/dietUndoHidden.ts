// apps/mobile/src/features/diet/hooks/dietUndoHidden.ts
// CP-N3.2 — Os itens escondidos pelo "Desfazer" (dietUndo.ts): arquivados ou
// apagados cujo DELETE ainda não saiu (ou está em andamento). Separado do
// dietUndo (que fala com rede, toast e i18n) para quem só LÊ — as listas e a
// cota do "criar" (B3: useDietQuotaGate desconta os escondidos do tipo).

import { useSyncExternalStore } from 'react';

export type DietDeletionTarget = { kind: 'userFood'; id: string } | { kind: 'savedMeal'; id: string };

export function dietDeletionKey(target: DietDeletionTarget): string {
  return `${target.kind}:${target.id}`;
}

let hidden: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function setHidden(next: ReadonlySet<string>): void {
  hidden = next;
  listeners.forEach(listener => listener());
}

export function getHiddenDietKeys(): ReadonlySet<string> {
  return hidden;
}

export function hideDietKey(key: string): void {
  if (hidden.has(key)) return;
  const next = new Set(hidden);
  next.add(key);
  setHidden(next);
}

export function unhideDietKey(key: string): void {
  if (!hidden.has(key)) return;
  const next = new Set(hidden);
  next.delete(key);
  setHidden(next);
}

/** Fim de sessão (avisa quem lê) ou teste (`dropListeners`: zera também os inscritos). */
export function resetHiddenDietKeys(options: { dropListeners?: boolean } = {}): void {
  if (options.dropListeners) {
    hidden = new Set();
    listeners.clear();
    return;
  }
  setHidden(new Set());
}

/** B3 — Quantos itens do tipo estão escondidos (DELETE pendente ou em andamento). */
export function countHiddenDietDeletions(keys: ReadonlySet<string>, kind: DietDeletionTarget['kind']): number {
  const prefix = `${kind}:`;
  let count = 0;
  for (const key of keys) if (key.startsWith(prefix)) count += 1;
  return count;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Chaves (dietDeletionKey) escondidas agora: filtre a lista com elas. */
export function useHiddenDietKeys(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, getHiddenDietKeys, getHiddenDietKeys);
}
