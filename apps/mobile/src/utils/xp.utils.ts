import { LEVEL_NAMES } from '@blendi/shared';
import { QUERY_KEYS } from '../config/cache.config';
import { queryClient } from '../config/queryClient';
import { useGamificationStore } from '../store/gamification.store';
import { onSessionEnd } from './sessionEnd.utils';

interface XPResponsePayload {
  xpAwarded?: number;
  leveledUp?: boolean;
  newLevel?: number | null;
  newLevelNameKey?: string;
}

function resolveLevelNameKey(newLevel: number): string {
  if (newLevel <= LEVEL_NAMES.length) {
    return LEVEL_NAMES[newLevel - 1] ?? 'levels.guru';
  }

  return 'levels.guru';
}

export function handleXPResponse({
  xpAwarded,
  leveledUp,
  newLevel,
}: XPResponsePayload): void {
  try {
    if (typeof xpAwarded === 'number' && Number.isFinite(xpAwarded) && xpAwarded > 0) {
      useGamificationStore.getState().incrementXP(xpAwarded);
    }

    if (leveledUp !== true || typeof newLevel !== 'number' || !Number.isFinite(newLevel)) {
      return;
    }

    const normalizedLevel = Math.trunc(newLevel);

    if (normalizedLevel <= 0) {
      return;
    }

    useGamificationStore.getState().setPendingLevelUp({
      newLevel: normalizedLevel,
      newLevelNameKey: resolveLevelNameKey(normalizedLevel),
    });
  } catch {
    return;
  }
}

// Delay do segundo refetch: dá tempo para o fire-and-forget das missões
// condicionais (hitProteinGoal/hitCalorieGoal/makeBlendFromFavorite, ainda em
// background após o FIX-4 Tarefa 6 Parte A) completar os round-trips ao
// MongoDB Atlas antes de tentar ler o estado atualizado de novo.
const MISSION_SECOND_REFETCH_DELAY_MS = 2000;

// Invalidação incondicional: nenhum dos 6 endpoints que chamam esta função
// (blend, hidratação, suplementos, favoritos, Pulse AI, pantry scanner)
// retorna missionsUpdated de forma confiável — cada um dispara updateMissionProgress
// em fire-and-forget no backend, sem capturar o resultado na resposta. Missões são
// sempre potencialmente afetadas por qualquer uma dessas ações, então invalidar
// sempre é o comportamento correto (o payload é aceito só por compatibilidade
// com os call sites existentes, mas não é mais usado).
//
// Dois invalidateQueries, não um: o primeiro (imediato) já pega o caso comum
// (makeBlend, agora aguardado no backend antes da resposta — FIX-4 Tarefa 6
// Parte A). O segundo (2s depois, também incondicional) dá tempo às missões
// condicionais que continuam fire-and-forget.
//
// CP-N2.3 (achado #13): o segundo refetch agora é UM timer só (vários
// registros em seguida — a fila mandando 20 itens — reaproveitam o mesmo, em
// vez de empilhar 20 timers) e é cancelado quando a árvore logada desmonta e
// no fim da sessão (cancelPendingMissionRefetch): antes ele disparava depois
// do logout, já com o cache da conta seguinte.
let missionRefetchTimer: ReturnType<typeof setTimeout> | null = null;

export function handleMissionResponse(_payload?: unknown): void {
  try {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dailyMissions });

    if (missionRefetchTimer !== null) clearTimeout(missionRefetchTimer);
    missionRefetchTimer = setTimeout(() => {
      missionRefetchTimer = null;
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dailyMissions });
    }, MISSION_SECOND_REFETCH_DELAY_MS);
  } catch {
    return;
  }
}

/** CP-N2.3 — Cancela o segundo refetch das missões ainda agendado (desmontagem, fim da sessão). */
export function cancelPendingMissionRefetch(): void {
  if (missionRefetchTimer === null) return;
  clearTimeout(missionRefetchTimer);
  missionRefetchTimer = null;
}

/** CP-N2.3 — Há um segundo refetch agendado? (testes) */
export function hasPendingMissionRefetch(): boolean {
  return missionRefetchTimer !== null;
}
onSessionEnd(cancelPendingMissionRefetch);
