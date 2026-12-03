// apps/mobile/src/hooks/usePantryScanStatus.ts
// CP-D2 — Saldo de leituras do Pantry Scanner no ciclo (plano grátis): UMA
// leitura para a aba do Pantry, o card da geladeira na Home e o próprio
// Pantry.
//
// Fontes, da mais nova para a mais velha (vale a de dataUpdatedAt maior):
//   1. QUERY_KEYS.pantryScans: o que a última leitura/geração devolveu nesta
//      sessão (o Pantry grava ao receber a resposta);
//   2. QUERY_KEYS.userProfile: `pantryScans` do GET /users/me (Home);
//   3. auth store: o mesmo campo do /users/me guardado no login/hidratação.
// Antes do CP-D2 só havia a 1: sem leitura na sessão, o badge do Pulse AI
// mostrava o limite cheio mesmo para quem já tinha usado tudo.
//
// Ciclo vencido (resetDate no passado) conta como zerado, igual ao backend.
// Pro não tem contador: status null.
import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient, type QueryState } from '@tanstack/react-query';

import { QUERY_KEYS } from '../config/cache.config';
import { useAuthStore } from '../store/auth.store';
import type { PantryScanStatus } from '../services/auth.service';

export type { PantryScanStatus };

interface TimedStatus {
  status: PantryScanStatus | null | undefined;
  updatedAt: number;
}

function isStatus(value: unknown): value is PantryScanStatus {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Partial<PantryScanStatus>;
  return typeof candidate.scansUsed === 'number' && typeof candidate.scansLimit === 'number';
}

/** Escolhe a fonte mais nova e aplica a virada do ciclo. Puro (testável). */
export function resolvePantryScanStatus(
  sources: readonly TimedStatus[],
  now: number = Date.now(),
): PantryScanStatus | null {
  const newest = sources
    .filter((source): source is { status: PantryScanStatus; updatedAt: number } => isStatus(source.status))
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]?.status;

  if (!newest) {
    return null;
  }

  const resetAt = newest.resetDate ? new Date(newest.resetDate).getTime() : Number.NaN;
  if (Number.isFinite(resetAt) && now > resetAt) {
    return { scansUsed: 0, scansLimit: newest.scansLimit };
  }

  return newest;
}

export function getRemainingPantryScans(status: PantryScanStatus | null): number | null {
  return status ? Math.max(0, status.scansLimit - status.scansUsed) : null;
}

// Os testes de tela antigos trocam o useQueryClient por um objeto parcial
// (sem getQueryCache/getQueryState): sem cache, simplesmente não há fonte.
function readState(queryClient: QueryClient, key: readonly unknown[]): QueryState | undefined {
  try {
    return queryClient.getQueryState(key);
  } catch {
    return undefined;
  }
}

function subscribeToCache(queryClient: QueryClient, onChange: () => void): () => void {
  try {
    return queryClient.getQueryCache().subscribe(onChange);
  } catch {
    return () => undefined;
  }
}

function readProfileStatus(data: unknown): unknown {
  if (data === null || typeof data !== 'object') return undefined;
  const user = (data as { data?: { user?: { pantryScans?: unknown } } }).data?.user;
  return user?.pantryScans;
}

export interface UsePantryScanStatusResult {
  isPro: boolean;
  /** null = Pro ou saldo ainda desconhecido. */
  status: PantryScanStatus | null;
  /** Leituras restantes no ciclo; null = sem contador. */
  remaining: number | null;
}

export function usePantryScanStatus(): UsePantryScanStatusResult {
  const queryClient = useQueryClient();
  const isPro = useAuthStore((state) => state.user?.isPro ?? false);
  const authStatus = useAuthStore((state) => state.user?.pantryScans);

  const subscribe = useCallback(
    (onChange: () => void) => subscribeToCache(queryClient, onChange),
    [queryClient],
  );
  const sessionState = useSyncExternalStore(subscribe, () => readState(queryClient, QUERY_KEYS.pantryScans));
  const profileState = useSyncExternalStore(subscribe, () => readState(queryClient, QUERY_KEYS.userProfile));

  if (isPro) {
    return { isPro, status: null, remaining: null };
  }

  const sessionData: unknown = sessionState?.data;
  const status = resolvePantryScanStatus([
    { status: isStatus(sessionData) ? sessionData : null, updatedAt: sessionState?.dataUpdatedAt ?? 0 },
    {
      status: (() => {
        const value = readProfileStatus(profileState?.data);
        return isStatus(value) ? value : null;
      })(),
      updatedAt: profileState?.dataUpdatedAt ?? 0,
    },
    // Sem data de atualização: só vale quando não há nenhuma das outras.
    { status: authStatus, updatedAt: -1 },
  ]);

  return { isPro, status, remaining: getRemainingPantryScans(status) };
}
