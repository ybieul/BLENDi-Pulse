// apps/mobile/src/features/diet/hooks/useRequireOnline.ts
// CP-N3.2 (decisão 5) — Editar dieta, alimentos e refeições salvas precisa de
// internet; LER funciona offline (cache). Mesmo critério do resto do app
// (store/network.store.ts, alimentado pelo NetInfo; isOfflineNow da fila):
// desconectado OU internet inalcançável = offline.
//
//   const requireOnline = useRequireOnline();
//   if (!requireOnline()) return;          // mostrou "Precisa de internet"

import { useCallback } from 'react';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useNetworkStore } from '../../../store/network.store';
import { isOfflineNow } from '../../../utils/offlineSubmit.utils';
import { showToast } from '../../../utils/toast.events';

/** true = há internet agora (re-renderiza quando muda). */
export function useIsOnline(): boolean {
  return useNetworkStore(state => state.isConnected && state.isInternetReachable);
}

/** Fora do React (serviços, fluxo de salvar). */
export function isDietOffline(): boolean {
  return isOfflineNow();
}

/**
 * Devolve uma função que confere a rede na hora: online → true; offline →
 * mostra "Precisa de internet" (diet.common.needsInternet) e devolve false.
 * Dentro de uma folha (Modal), passe `{ silent: true }` e mostre o aviso na
 * própria folha: o toast fica ATRÁS do Modal.
 */
export function useRequireOnline(): (options?: { silent?: boolean }) => boolean {
  const { t } = useAppTranslation();
  return useCallback(
    (options = {}) => {
      if (!isOfflineNow()) return true;
      if (!options.silent) showToast({ message: t('diet.common.needsInternet'), forceCustom: true });
      return false;
    },
    [t],
  );
}
