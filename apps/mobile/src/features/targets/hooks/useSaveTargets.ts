// apps/mobile/src/features/targets/hooks/useSaveTargets.ts
// CP-N3.4 — Salvar o modo da meta (PUT /users/me/targets).
//   1. Sem rede → 'offline' na hora, sem chamar nada (A12: nada é trocado).
//   2. Fuso: syncTimezoneIfNeeded ANTES do PUT (A9) — "hoje" no servidor é o
//      dia do fuso da conta; quem viajou sem abrir o app gravaria no dia
//      errado. Falha do sync não impede salvar (o servidor usa o fuso antigo).
//   3. PUT. Sucesso → o estado novo vai para ['targets'] e a invalidação
//      ÚNICA de meta (invalidateAfterGoalChange) relê dia, histórico, perfil,
//      missões, relatório, água e a dieta do dia.
//   4. Erro → TargetsSaveError (o 409 do piso volta para a tela perguntar e
//      reenviar com confirmFloor: true). 403 do consentimento relê o estado
//      (personalizationAllowed false → a tela mostra só o modo app).

import { useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { PutTargetsInput, TargetsStateResponse } from '@blendi/shared';

import { QUERY_KEYS } from '../../../config/cache.config';
import { syncTimezoneIfNeeded } from '../../../services/timezone.service';
import { invalidateAfterGoalChange } from '../../../utils/diaryInvalidation.utils';
import { isOfflineNow } from '../../../utils/offlineSubmit.utils';
import { putTargets } from '../api/targets.service';
import { readTargetsSaveError, type TargetsSaveError } from '../model/targetsSaveError';

export type SaveTargetsOutcome =
  | { status: 'saved'; state: TargetsStateResponse | null }
  | { status: 'error'; error: TargetsSaveError }
  /** Toque duplo: o primeiro PUT ainda está no ar. */
  | { status: 'busy' };

export function useSaveTargets(): (input: PutTargetsInput) => Promise<SaveTargetsOutcome> {
  const queryClient = useQueryClient();
  const inFlightRef = useRef(false);

  return useCallback(
    async (input: PutTargetsInput) => {
      if (inFlightRef.current) return { status: 'busy' };
      if (isOfflineNow()) return { status: 'error', error: { kind: 'offline' } };
      inFlightRef.current = true;
      try {
        try {
          await syncTimezoneIfNeeded();
        } catch {
          // Segue com o fuso que o servidor já tem.
        }
        const state = await putTargets(input);
        if (state) queryClient.setQueryData(QUERY_KEYS.targets, state);
        await invalidateAfterGoalChange(queryClient);
        return { status: 'saved', state };
      } catch (error) {
        const parsed = readTargetsSaveError(error);
        if (parsed.kind === 'consentDeclined') {
          await Promise.allSettled([
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.targets }),
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile }),
          ]);
        }
        return { status: 'error', error: parsed };
      } finally {
        inFlightRef.current = false;
      }
    },
    [queryClient],
  );
}
