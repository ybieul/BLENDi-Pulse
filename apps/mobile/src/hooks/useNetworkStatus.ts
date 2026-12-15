import NetInfo from '@react-native-community/netinfo';
import { useIsRestoring, type QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useAuthStore } from '../store/auth.store';
import { useNetworkStore } from '../store/network.store';
import { getPendingLogs } from '../utils/pendingBlends.utils';
import { bindQueueQueryClient, triggerReconnectSync } from '../utils/reconnectSync.utils';
import { getDirtyLists } from '../utils/shoppingListSync.utils';

type NetInfoClient = Pick<typeof NetInfo, 'addEventListener' | 'fetch'>;

interface UseNetworkStatusOptions {
  queryClient: QueryClient;
  netInfoClient?: NetInfoClient;
}

export interface UseNetworkStatusResult {
  isConnected: boolean;
  isInternetReachable: boolean;
}

export function useNetworkStatus(
  { queryClient, netInfoClient = NetInfo }: UseNetworkStatusOptions
): UseNetworkStatusResult {
  const isConnected = useNetworkStore((state) => state.isConnected);
  const isInternetReachable = useNetworkStore((state) => state.isInternetReachable);
  const wasOffline = useNetworkStore((state) => state.wasOffline);
  const setConnectionState = useNetworkStore((state) => state.setConnectionState);
  const previousConnectionState = useRef({
    isConnected,
    isInternetReachable,
  });
  // CP-N0.3b: a checagem de pendências roda uma vez POR CONTA (antes, uma vez
  // por processo): ao entrar de novo, a conta recebe de volta a fila de
  // blends e as listas guardadas no logout, e o envio precisa sair na hora.
  const checkedPendingSyncForUserRef = useRef<string | null>(null);
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const isRestoringQueryCache = useIsRestoring();

  // CP-N2.3: "Tentar enviar agora" / "Tentar de novo" pedem envio sem ter o QueryClient.
  useEffect(() => {
    bindQueueQueryClient(queryClient);
  }, [queryClient]);

  useEffect(() => {
    let isMounted = true;

    void netInfoClient
      .fetch()
      .then((state) => {
        if (isMounted) {
          setConnectionState(state);
        }
      })
      .catch(() => undefined);

    const unsubscribe = netInfoClient.addEventListener((state) => {
      setConnectionState(state);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [netInfoClient, setConnectionState]);

  // Sincronização de startup: cobre o caso de o app fechar abruptamente com
  // dado local não sincronizado (shoppingListDirty, blends offline) e ser
  // reaberto já com conectividade estável. wasOffline sempre começa `false`
  // num processo novo (network.store não persiste), então o efeito abaixo
  // (que depende de uma transição offline→online observada nesta sessão)
  // nunca dispara sozinho nesse cenário — achado de Alta do diagnóstico de
  // resiliência (Tarefa 9).
  //
  // Precisa esperar isRestoringQueryCache virar false antes de checar: o
  // PersistQueryClientProvider (App.tsx) renderiza os filhos ANTES de
  // terminar de restaurar o cache do React Query — se checássemos no mount
  // puro, getDirtyLists() encontraria a lista suja corretamente (MMKV puro,
  // síncrono), mas syncDirtyShoppingLists() leria queryClient.getQueryData()
  // vazio (cache ainda não restaurado) e pularia a lista silenciosamente,
  // mesmo com dado pendente de verdade. checkedPendingSyncForUserRef garante
  // que a checagem rode uma vez por conta logada, assim que a restauração
  // terminar — não a cada re-render. Sem conta logada não checa: o envio
  // sairia sem sessão (e a fila é da conta).
  useEffect(() => {
    // CP-N1.2: sem conta, a marca zera. Antes ela ficava com o id da última
    // conta: a MESMA conta saindo e entrando de novo no mesmo processo não
    // reenviava a fila que voltou no login (restorePendingBlendsForUser).
    if (userId === null) {
      checkedPendingSyncForUserRef.current = null;
      return;
    }
    if (isRestoringQueryCache || checkedPendingSyncForUserRef.current === userId) {
      return;
    }

    checkedPendingSyncForUserRef.current = userId;

    const hasPendingShoppingListSync = getDirtyLists().length > 0;
    const hasPendingBlendSync = getPendingLogs().length > 0;

    if (hasPendingShoppingListSync || hasPendingBlendSync) {
      void triggerReconnectSync(queryClient).catch(() => undefined);
    }
  }, [isRestoringQueryCache, queryClient, userId]);

  useEffect(() => {
    const reconnectedAfterOffline =
      (!previousConnectionState.current.isConnected && isConnected) ||
      (!previousConnectionState.current.isInternetReachable && isInternetReachable);

    if (wasOffline && reconnectedAfterOffline) {
      void triggerReconnectSync(queryClient).catch(() => undefined);
    }

    previousConnectionState.current = {
      isConnected,
      isInternetReachable,
    };
  }, [isConnected, isInternetReachable, queryClient, wasOffline]);

  // CP-N2.3 — volta ao primeiro plano: envia o que estiver na fila (antes,
  // um item que sobrou de um 5xx ou do "Tentar de novo" ficava parado até a
  // rede cair e voltar ou o app reabrir). Só com conta e com internet; o
  // envio em andamento absorve o pedido (triggerReconnectSync).
  useEffect(() => {
    if (userId === null) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const network = useNetworkStore.getState();
      if (!network.isConnected || !network.isInternetReachable) return;
      if (getPendingLogs().length === 0) return;
      void triggerReconnectSync(queryClient).catch(() => undefined);
    });
    return () => subscription.remove();
  }, [queryClient, userId]);

  return {
    isConnected,
    isInternetReachable,
  };
}