// apps/mobile/src/hooks/useSessionRecovery.ts
// CP-N0.1a — Sessão que não cai sem internet.
//
// Quando o refresh do boot (ou de um 401) falha por rede, timeout, 5xx ou
// 429, o auth.store mantém a sessão como PENDENTE (isSessionPending): o
// usuário continua logado e o refresh é refeito depois. Este hook liga a
// sessão pendente ao resto do app:
//
// • Nova tentativa quando o app volta ao primeiro plano (AppState) e quando
//   a rede volta (NetInfo, via network.store). O auth.store ainda tenta na
//   próxima chamada à API (401 sem token) e por um timer com backoff.
// • Perfil do cache persistido do React Query (GET /users/me, o mesmo que a
//   Home e o Me usam) no auth.store enquanto não há rede — as telas que leem
//   o usuário do store (Pantry, tutorial, unidades, fuso) mostram o que já
//   conheciam em vez de vazio.
// • Quando a sessão volta, as queries ativas são refeitas (os dados que
//   falharam sem rede atualizam sozinhos).

import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { QueryCacheNotifyEvent, QueryClient } from '@tanstack/react-query';

import { QUERY_KEYS } from '../config/cache.config';
import { mapCurrentUserProfile, type CurrentUserProfileResponse } from '../services/auth.service';
import { retryPendingSession, useAuthStore } from '../store/auth.store';
import { useNetworkStore } from '../store/network.store';
import { getPendingLogs } from '../utils/pendingBlends.utils';
import { requestQueueSync } from '../utils/queueSyncRequest.utils';

function readCachedProfile(queryClient: QueryClient) {
  try {
    const cached = queryClient.getQueryData<CurrentUserProfileResponse>(QUERY_KEYS.userProfile);
    const user = cached?.data?.user;
    if (!user || typeof user.id !== 'string') return null;
    return mapCurrentUserProfile(user);
  } catch {
    return null;
  }
}

export function useSessionRecovery(queryClient: QueryClient): void {
  const isSessionPending = useAuthStore((state) => state.isSessionPending);
  const hasUser = useAuthStore((state) => state.user !== null);
  const isOnline = useNetworkStore((state) => state.isConnected && state.isInternetReachable);
  const appState = useRef<AppStateStatus>(AppState.currentState);
  const wasOnline = useRef(isOnline);
  const wasPending = useRef(isSessionPending);

  // Volta ao primeiro plano.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const cameFromBackground = appState.current === 'background' || appState.current === 'inactive';
      appState.current = nextState;
      if (cameFromBackground && nextState === 'active') retryPendingSession('foreground');
    });
    return () => subscription.remove();
  }, []);

  // A rede voltou.
  useEffect(() => {
    if (isOnline && !wasOnline.current) retryPendingSession('network');
    wasOnline.current = isOnline;
  }, [isOnline]);

  // Perfil do cache persistido enquanto a sessão está pendente. O cache do
  // React Query pode terminar de restaurar depois do boot: escuta até achar.
  useEffect(() => {
    if (!isSessionPending || hasUser) return undefined;

    const apply = (): boolean => {
      const state = useAuthStore.getState();
      if (!state.isSessionPending || state.user !== null) return true;
      const cachedUser = readCachedProfile(queryClient);
      if (!cachedUser) return false;
      state.setUser(cachedUser);
      return true;
    };

    if (apply()) return undefined;
    const unsubscribe = queryClient.getQueryCache().subscribe((event: QueryCacheNotifyEvent) => {
      const queryKey = event.query.queryKey as readonly unknown[];
      if (queryKey[0] !== QUERY_KEYS.userProfile[0]) return;
      if (apply()) unsubscribe();
    });
    return unsubscribe;
  }, [hasUser, isSessionPending, queryClient]);

  // A sessão voltou: refaz as queries ativas (as que falharam sem token).
  useEffect(() => {
    const recovered = wasPending.current && !isSessionPending && useAuthStore.getState().accessToken !== null;
    wasPending.current = isSessionPending;
    if (recovered) {
      void queryClient.invalidateQueries().catch(() => undefined);
      // CP-N2.3: a fila parou com 401 (sessão pendente, sem gastar tentativa):
      // a sessão voltou, o envio sai agora.
      if (getPendingLogs().length > 0) requestQueueSync();
    }
  }, [isSessionPending, queryClient]);
}
