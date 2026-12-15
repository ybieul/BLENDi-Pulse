// CP-N2.1 — A fila offline de blends, ao vivo (o Diário mostra "Aguardando
// envio" e o item some quando o envio termina ou o usuário apaga).

import { useSyncExternalStore } from 'react';

import {
  getPendingBlends,
  getPendingLogs,
  subscribePendingBlends,
  subscribePendingLogs,
  type PendingBlendLog,
  type PendingLog,
} from '../../utils/pendingBlends.utils';

let snapshot: PendingBlendLog[] | null = null;

function read(): PendingBlendLog[] {
  if (snapshot === null) snapshot = getPendingBlends();
  return snapshot;
}

function subscribe(listener: () => void): () => void {
  return subscribePendingBlends(() => {
    snapshot = null;
    listener();
  });
}

export function usePendingBlends(): PendingBlendLog[] {
  return useSyncExternalStore(subscribe, read, read);
}

/** Só para testes. */
export function resetPendingBlendsSnapshotForTests(): void {
  snapshot = null;
  logsSnapshot = null;
}

// ─── CP-N2.3 — a fila inteira (blend, registro rápido e água) ───────────────

let logsSnapshot: PendingLog[] | null = null;

function readLogs(): PendingLog[] {
  if (logsSnapshot === null) logsSnapshot = getPendingLogs();
  return logsSnapshot;
}

function subscribeLogs(listener: () => void): () => void {
  return subscribePendingLogs(() => {
    logsSnapshot = null;
    listener();
  });
}

export function usePendingLogs(): PendingLog[] {
  return useSyncExternalStore(subscribeLogs, readLogs, readLogs);
}

/** Só para testes. */
export function resetPendingLogsSnapshotForTests(): void {
  logsSnapshot = null;
}
