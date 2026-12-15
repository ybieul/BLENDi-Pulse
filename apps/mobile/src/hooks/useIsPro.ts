// CP-N2.3 — "É Pro?" em UM lugar (achado da auditoria: Home lia o perfil do
// servidor, outras telas só a conta guardada no login — depois de a
// assinatura vencer, uma tela mostrava cadeado e outra não).
//
// Fonte: o perfil (GET /users/me, ['userProfile'], relido pela Home e
// invalidado depois de compra/registro) e, sem ele, a conta do login. O
// servidor decide de verdade: um 403 plan/pro-required invalida o perfil
// (invalidateProStatus) e abre o paywall.

import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { QUERY_KEYS } from '../config/cache.config';
import { useAuthStore } from '../store/auth.store';

interface ProfileCacheShape {
  data?: { user?: { isPro?: boolean | null } };
}

function readProfileIsPro(queryClient: QueryClient): boolean | undefined {
  const cached = queryClient.getQueryData<ProfileCacheShape>(QUERY_KEYS.userProfile);
  const value = cached?.data?.user?.isPro;
  return typeof value === 'boolean' ? value : undefined;
}

export function useIsPro(): boolean {
  const queryClient = useQueryClient();
  const authIsPro = useAuthStore(state => state.user?.isPro ?? false);
  const subscribe = useCallback(
    (listener: () => void) =>
      queryClient.getQueryCache().subscribe(event => {
        const key = event.query.queryKey as readonly unknown[];
        if (key[0] === QUERY_KEYS.userProfile[0]) listener();
      }),
    [queryClient],
  );
  const read = useCallback(() => readProfileIsPro(queryClient), [queryClient]);
  const profileIsPro = useSyncExternalStore(subscribe, read, read);
  return profileIsPro ?? authIsPro;
}

/** O servidor disse que não é Pro (403): relê o perfil para todas as telas. */
export async function invalidateProStatus(queryClient: QueryClient): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile }).catch(() => undefined);
}
