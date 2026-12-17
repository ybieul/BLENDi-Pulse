// apps/mobile/src/features/diet/model/dietDraftStore.ts
// CP-N3.2 — Onde o rascunho da Minha dieta mora ENTRE telas.
//
// Decisão: store zustand em memória (padrão de estado de cliente do app —
// store/*.store.ts), não Context. As telas DietPlan, DietMealEditor,
// DietTargets e DietDayTypes são rotas irmãs na pilha do Diário; um Provider
// acima delas exigiria uma pilha aninhada só para isso, e o FoodPicker (outra
// rota) também precisa entregar o alimento ao rascunho.
// Ciclo de vida (hooks/useDietDraftSession.ts):
//   • a tela DietPlan abre a sessão (start) quando a dieta do cache chega;
//   • DietMealEditor/DietTargets/DietDayTypes só LEEM e despacham ações
//     (abertas por cima da DietPlan, que continua montada);
//   • a DietPlan desmontando (sair da Minha dieta) DESCARTA o rascunho;
//   • fim de sessão da conta também descarta (dietDeviceData.ts).
// Nunca persistido em disco (decisões: "só em memória enquanto a tela estiver aberta").

import { create } from 'zustand';
import type { DietPlanResponse, PutDietPlanInput } from '@blendi/shared';

import { generateClientRequestId } from '../../../utils/clientRequestId.utils';
import {
  createDietDraft,
  dietDraftReducer,
  freshDietId,
  isDietDraftDirty,
  rebaseDietDraft,
  type AddMealInput,
  type CreateDietDraftOptions,
  type DietDraftAction,
  type DietDraftItemInput,
  type DietDraftState,
  type DietIdGenerator,
} from './dietDraft';

let generateId: DietIdGenerator = generateClientRequestId;

/** Só para testes: gerador determinístico de ids. */
export function setDietDraftIdGeneratorForTests(generator: DietIdGenerator | null): void {
  generateId = generator ?? generateClientRequestId;
}

interface DietDraftStoreState {
  draft: DietDraftState | null;
  /**
   * C1/M5 — corpo do último PUT que ficou sem resposta (rede/timeout): ele
   * pode ter chegado ao servidor. Num 409 seguinte, se o servidor tiver
   * EXATAMENTE este conteúdo, foi o próprio aparelho: o salvar rebaseia o
   * rascunho atual em silêncio (sem a tela de conflito). Só em memória.
   */
  lastNetworkFailedBody: PutDietPlanInput | null;
}

interface DietDraftStoreActions {
  /** Abre (ou reabre) o rascunho a partir da dieta do servidor (null = sem dieta). */
  start: (serverPlan: DietPlanResponse | null, options: CreateDietDraftOptions) => void;
  /**
   * M1/M5 — O servidor gravou `serverPlan`; o rascunho atual fica (edições
   * feitas durante o salvar não se perdem) e passa a partir dele.
   */
  rebase: (serverPlan: DietPlanResponse) => void;
  /** Descarta o rascunho (sair da Minha dieta, fim de sessão). */
  discard: () => void;
  dispatch: (action: DietDraftAction) => void;
  /** Cria a refeição (com a opção A de referência); devolve o id ou null (limite). */
  addMeal: (input?: AddMealInput) => string | null;
  /** Nova opção com o primeiro rótulo livre; devolve o id ou null (limite). */
  addOption: (mealId: string) => string | null;
  /** Novo item na opção; devolve o id ou null (limite). */
  addItem: (mealId: string, optionId: string, item: DietDraftItemInput) => string | null;
  /** Novo tipo de dia; devolve o id ou null (limite). */
  addDayType: (name: string, weekdays: number[]) => string | null;
  setLastNetworkFailedBody: (body: PutDietPlanInput | null) => void;
}

export type DietDraftStore = DietDraftStoreState & DietDraftStoreActions;

export const useDietDraftStore = create<DietDraftStore>((set, get) => {
  /** Despacha e diz se o estado mudou (ação recusada = mesmo objeto). */
  const apply = (action: DietDraftAction): boolean => {
    const { draft } = get();
    if (!draft) return false;
    const next = dietDraftReducer(draft, action);
    if (next === draft) return false;
    set({ draft: next });
    return true;
  };

  return {
    draft: null,
    lastNetworkFailedBody: null,

    start: (serverPlan, options) => {
      set({ draft: createDietDraft(serverPlan, options), lastNetworkFailedBody: null });
    },

    rebase: serverPlan => {
      const { draft } = get();
      if (!draft) return;
      set({ draft: rebaseDietDraft(draft, serverPlan), lastNetworkFailedBody: null });
    },

    discard: () => {
      set({ draft: null, lastNetworkFailedBody: null });
    },

    dispatch: action => {
      apply(action);
    },

    addMeal: (input = {}) => {
      const { draft } = get();
      if (!draft) return null;
      const mealId = freshDietId(draft, generateId);
      const optionId = freshDietId({ usedIds: [...draft.usedIds, mealId] }, generateId);
      return apply({ type: 'addMeal', mealId, optionId, input }) ? mealId : null;
    },

    addOption: mealId => {
      const { draft } = get();
      if (!draft) return null;
      const optionId = freshDietId(draft, generateId);
      return apply({ type: 'addOption', mealId, optionId }) ? optionId : null;
    },

    addItem: (mealId, optionId, item) => {
      const { draft } = get();
      if (!draft) return null;
      const itemId = freshDietId(draft, generateId);
      return apply({ type: 'addItem', mealId, optionId, itemId, item }) ? itemId : null;
    },

    addDayType: (name, weekdays) => {
      const { draft } = get();
      if (!draft) return null;
      const dayTypeId = freshDietId(draft, generateId);
      return apply({ type: 'addDayType', dayTypeId, name, weekdays }) ? dayTypeId : null;
    },

    setLastNetworkFailedBody: body => {
      set({ lastNetworkFailedBody: body });
    },
  };
});

/** O rascunho aberto (null = nenhuma sessão da Minha dieta). */
export function useDietDraft(): DietDraftState | null {
  return useDietDraftStore(state => state.draft);
}

/** Há alteração não salva? */
export function useIsDietDraftDirty(): boolean {
  return useDietDraftStore(state => (state.draft ? isDietDraftDirty(state.draft) : false));
}

/** Fim de sessão / troca de conta: some com o rascunho. */
export function resetDietDraftStore(): void {
  useDietDraftStore.getState().discard();
}
