// apps/mobile/src/features/diet/hooks/useRestoreArchivedFood.ts
// CP-N3.3 (Tarefa 0) — "Restaurar" um alimento arquivado (POST
// /user-foods/:id/unarchive), a partir do aviso "Alimento arquivado — troque
// quando puder" de um item da dieta ou de uma refeição salva.
//
// Por que AQUI e não numa lista "Alimentos arquivados" em Meus alimentos: a
// API não lista arquivados (GET /user-foods traz só ativos; criar a listagem
// seria mudar a API) e é no item da dieta/refeição salva que a pessoa esbarra
// no alimento arquivado — o item já tem o id. O "Desfazer" de arquivar
// continua igual (dietUndo).
//
// • Precisa de internet (useRequireOnline mostra o aviso).
// • Toque duplo no mesmo alimento: ignorado enquanto o POST está no ar.
// • 403 plan/pro-required com data.limit 'user_foods' → paywall
//   'quota_exhausted' (useDietPaywall); outro erro → toast traduzido.
// • Sucesso: o cache é atualizado pela mutação (afterUserFoodChanged) e o
//   aviso some; toast "Alimento restaurado". Nada do alimento vai para log.

import { useCallback, useRef, useState } from 'react';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { showToast } from '../../../utils/toast.events';
import { toDietServiceError } from '../api/dietServiceError';
import { useUnarchiveUserFood } from './useDietMutations';
import { useDietPaywall } from './useDietPaywall';
import { useRequireOnline } from './useRequireOnline';

export interface RestoreArchivedFood {
  restore: (userFoodId: string) => Promise<void>;
  /** Alimentos com o "Restaurar" no ar (o botão fica desabilitado). */
  restoringIds: ReadonlySet<string>;
}

export function useRestoreArchivedFood(): RestoreArchivedFood {
  const { t } = useAppTranslation();
  const requireOnline = useRequireOnline();
  const { handleProRequiredError } = useDietPaywall();
  const { mutateAsync } = useUnarchiveUserFood();
  const inFlight = useRef(new Set<string>());
  const [restoringIds, setRestoringIds] = useState<ReadonlySet<string>>(() => new Set());

  const restore = useCallback(
    async (userFoodId: string) => {
      if (inFlight.current.has(userFoodId) || !requireOnline()) return;
      inFlight.current.add(userFoodId);
      setRestoringIds(new Set(inFlight.current));
      try {
        await mutateAsync(userFoodId);
        showToast(t('userFoods.restored'));
      } catch (error) {
        const typed = toDietServiceError(error);
        if (!handleProRequiredError(typed)) showToast({ message: t(typed.translationKey), tone: 'error' });
      } finally {
        inFlight.current.delete(userFoodId);
        setRestoringIds(new Set(inFlight.current));
      }
    },
    [handleProRequiredError, mutateAsync, requireOnline, t],
  );

  return { restore, restoringIds };
}
