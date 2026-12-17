// apps/mobile/src/features/diet/today/todayInvite.ts
// CP-N3.3 (Tarefa 3, decisão 4, M16) — "Agora não" do convite "Cadastre sua
// dieta" no card "Hoje".
//
// Dispensa PERSISTENTE por conta (chave com o id: não vaza entre contas no
// mesmo aparelho — padrão de copy/sameAsYesterday.utils.ts), SEM prazo: um
// prazo seria um número arbitrário e o convite voltaria sem a pessoa pedir.
// Volta quando a própria pessoa mostra interesse: ao abrir Minha dieta (foco
// da tela — TrackNavigator) ou tocar no convite. Fica FORA de
// clearDietDeviceData (dados da dieta no aparelho): apagar a dieta não deve
// trazer o convite de volta à força.

import { useCallback, useSyncExternalStore } from 'react';

import { createAppStorage } from '../../../config/storage';

const storage = createAppStorage('blendi-pulse');
const DISMISS_KEY_PREFIX = 'diet_today_invite_dismissed:';
const DISMISSED = '1';

// Revisão: quem mostra o convite (a Home, que não desmonta) assina — limpar
// ao abrir Minha dieta reaparece na hora.
const listeners = new Set<() => void>();
function emit(): void {
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isTodayInviteDismissed(userId: string | null | undefined): boolean {
  if (!userId) return false;
  return storage.getString(`${DISMISS_KEY_PREFIX}${userId}`) === DISMISSED;
}

export function dismissTodayInvite(userId: string | null | undefined): void {
  if (!userId) return;
  storage.set(`${DISMISS_KEY_PREFIX}${userId}`, DISMISSED);
  emit();
}

export function clearTodayInviteDismissal(userId: string | null | undefined): void {
  if (!userId) return;
  storage.delete(`${DISMISS_KEY_PREFIX}${userId}`);
  emit();
}

/** "Agora não" da conta logada, sempre atual (troca de conta incluída). */
export function useTodayInviteDismissed(userId: string | null | undefined): boolean {
  const read = useCallback(() => isTodayInviteDismissed(userId), [userId]);
  return useSyncExternalStore(subscribe, read, read);
}
