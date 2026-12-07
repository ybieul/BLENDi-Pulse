import type { CreateBlendLogInput } from '@blendi/shared';

import { createAppStorage } from '../config/storage';

const PENDING_BLEND_STORAGE_ID = 'blendi-pulse';
const PENDING_BLEND_STORAGE_KEY = 'pending_blend_logs';

const pendingBlendStorage = createAppStorage(PENDING_BLEND_STORAGE_ID);

export interface PendingBlendLog extends CreateBlendLogInput {
  localId: string;
  queuedAt: string;
  attemptCount: number;
}

function isPendingBlendLog(value: unknown): value is PendingBlendLog {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<PendingBlendLog>;

  return (
    typeof candidate.localId === 'string' &&
    typeof candidate.queuedAt === 'string' &&
    typeof candidate.attemptCount === 'number'
  );
}

function persistPendingBlends(blends: PendingBlendLog[]): void {
  if (blends.length === 0) {
    pendingBlendStorage.delete(PENDING_BLEND_STORAGE_KEY);
    return;
  }

  pendingBlendStorage.set(PENDING_BLEND_STORAGE_KEY, JSON.stringify(blends));
}

function createPendingBlendLog(input: CreateBlendLogInput | PendingBlendLog): PendingBlendLog {
  if (isPendingBlendLog(input)) {
    return {
      ...input,
    };
  }

  return {
    ...input,
    localId: Date.now().toString(),
    queuedAt: new Date().toISOString(),
    attemptCount: 0,
  };
}

export function getPendingBlends(): PendingBlendLog[] {
  const serializedPendingBlends = pendingBlendStorage.getString(PENDING_BLEND_STORAGE_KEY);

  if (!serializedPendingBlends) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(serializedPendingBlends);

    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter(isPendingBlendLog);
  } catch {
    return [];
  }
}

export function addPendingBlend(input: CreateBlendLogInput): PendingBlendLog;
export function addPendingBlend(input: PendingBlendLog): PendingBlendLog;
export function addPendingBlend(
  input: CreateBlendLogInput | PendingBlendLog
): PendingBlendLog {
  const pendingBlend = createPendingBlendLog(input);
  const currentPendingBlends = getPendingBlends();

  persistPendingBlends([...currentPendingBlends, pendingBlend]);

  return pendingBlend;
}

export function removePendingBlend(localId: string): void {
  const nextPendingBlends = getPendingBlends().filter((item) => item.localId !== localId);

  persistPendingBlends(nextPendingBlends);
}

export function clearAllPendingBlends(): void {
  pendingBlendStorage.delete(PENDING_BLEND_STORAGE_KEY);
}

// ─── CP-N0.3a — Fila por conta no logout ─────────────────────────────────────
// A fila não guarda de quem é cada blend: depois de um logout, a conta
// seguinte enviaria os blends offline da anterior em seu próprio nome. No
// logout a fila vai para uma chave da conta (sem perder nada num logout
// forçado com blends ainda não enviados) e só volta quando a MESMA conta
// entrar de novo.

const PENDING_BLEND_STASH_KEY_PREFIX = 'pending_blend_logs:';

function stashKey(userId: string): string {
  return `${PENDING_BLEND_STASH_KEY_PREFIX}${userId}`;
}

function readStash(userId: string): PendingBlendLog[] {
  const serialized = pendingBlendStorage.getString(stashKey(userId));
  if (!serialized) return [];
  try {
    const parsed: unknown = JSON.parse(serialized);
    return Array.isArray(parsed) ? parsed.filter(isPendingBlendLog) : [];
  } catch {
    return [];
  }
}

/** Logout: tira a fila atual do caminho da próxima conta e a guarda no nome de `userId`. */
export function stashPendingBlendsForUser(userId: string): void {
  const pending = getPendingBlends();
  clearAllPendingBlends();
  if (pending.length === 0) return;
  pendingBlendStorage.set(stashKey(userId), JSON.stringify([...readStash(userId), ...pending]));
}

/** Login da conta `userId`: devolve à fila o que ficou guardado no logout dela. */
export function restorePendingBlendsForUser(userId: string): void {
  const stashed = readStash(userId);
  pendingBlendStorage.delete(stashKey(userId));
  if (stashed.length === 0) return;
  const current = getPendingBlends();
  const currentIds = new Set(current.map(item => item.localId));
  persistPendingBlends([...current, ...stashed.filter(item => !currentIds.has(item.localId))]);
}

/** Exclusão da conta: descarta a fila e o que estava guardado no nome dela. */
export function discardPendingBlendsForUser(userId: string): void {
  clearAllPendingBlends();
  pendingBlendStorage.delete(stashKey(userId));
}
