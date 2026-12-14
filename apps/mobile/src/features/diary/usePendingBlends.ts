// CP-N2.1 — A fila offline de blends, ao vivo (o Diário mostra "Aguardando
// envio" e o item some quando o envio termina ou o usuário apaga).

import { useSyncExternalStore } from 'react';

import {
  getPendingBlends,
  subscribePendingBlends,
  type PendingBlendLog,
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
}
