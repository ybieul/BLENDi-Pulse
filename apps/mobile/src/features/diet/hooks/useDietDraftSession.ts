// apps/mobile/src/features/diet/hooks/useDietDraftSession.ts
// CP-N3.2 — Sessão do rascunho da Minha dieta (ver model/dietDraftStore.ts).
// Chamado SÓ pela tela DietPlan (a dona da sessão):
//   • quando a dieta do cache chega (inclusive null = sem dieta, e offline
//     pelo cache persistido), abre o rascunho;
//   • se a dieta do servidor muda (outro aparelho, refetch) e o rascunho NÃO
//     tem alteração, reabre a partir da nova; com alteração, mantém (o
//     salvar trata o 409);
//   • ao desmontar (sair da Minha dieta), descarta.
// As telas filhas (DietMealEditor, DietTargets, DietDayTypes) usam
// useDietDraft()/useDietDraftStore() e NÃO chamam este hook.

import { useEffect } from 'react';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useAuthStore } from '../../../store/auth.store';
import { isDietDraftDirty } from '../model/dietDraft';
import { useDietDraft, useDietDraftStore } from '../model/dietDraftStore';
import { getKnownRevisionAfterDelete } from '../model/dietRevision';
import { useDietPlan } from './useDietPlan';

function planSignature(plan: { revision: number; updatedAt: string } | null | undefined): string {
  if (plan === undefined) return 'loading';
  return plan === null ? 'none' : `${plan.revision}@${plan.updatedAt}`;
}

export function useDietDraftSession() {
  const query = useDietPlan();
  const draft = useDietDraft();
  const { t } = useAppTranslation();
  const userId = useAuthStore(state => state.user?.id ?? null);
  // CP-N3.4 — "Da nutricionista" no onboarding: a dieta nova já vem com esse autor.
  const initialAuthor = useAuthStore(state => (state.user?.planFollowing === 'nutritionist' ? 'nutritionist' : null));
  const allDaysName = t('diet.dayTypes.allDays');
  const serverPlan = query.data;
  const signature = planSignature(serverPlan);

  useEffect(() => {
    if (serverPlan === undefined) return;
    const store = useDietDraftStore.getState();
    const current = store.draft;
    const startedFrom = current ? planSignature(current.serverPlan) : null;
    const known = getKnownRevisionAfterDelete(userId);
    // CP-N3.3: sem dieta, um refetch (404) pode trazer uma revision nova
    // (DELETE em outro aparelho): o rascunho intocado passa a usá-la.
    const staleBase = current !== null && serverPlan === null && known !== null && current.baseRevision !== known;
    if (current && ((startedFrom === signature && !staleBase) || isDietDraftDirty(current))) return;
    store.start(serverPlan, { allDaysName, knownRevisionAfterDelete: known, initialAuthor });
    // `signature` resume serverPlan (revision + updatedAt); `dataUpdatedAt`
    // avisa do refetch que trouxe o mesmo null (com a revision guardada nova).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, query.dataUpdatedAt, allDaysName, userId, initialAuthor]);

  useEffect(() => () => useDietDraftStore.getState().discard(), []);

  return { query, draft, serverPlan: serverPlan ?? null };
}
