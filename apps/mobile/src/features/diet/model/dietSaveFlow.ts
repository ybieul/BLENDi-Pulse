// apps/mobile/src/features/diet/model/dietSaveFlow.ts
// CP-N3.2 — O salvar da Minha dieta, como função com dependências injetadas
// (o hook useSaveDietPlan liga rede, cache e rascunho; o teste injeta tudo).
//
// Resultados:
//   'saved'                       PUT 200 (ou C1: 409, mas o servidor já tem
//                                 EXATAMENTE este rascunho → sucesso sem tela)
//   'conflict'                    409 e o GET trouxe outra dieta → "Sua dieta foi
//                                 alterada em outro aparelho" + "Carregar a versão nova"
//   'conflictWithoutServerPlan'   409 e o GET deu 404 (D11) → "Sua dieta mudou em
//                                 outro aparelho. Salvar a sua por cima?" → save({ overwrite: true })
//   'offline'                     sem internet antes, ou sem resposta por falta de rede;
//                                 o rascunho fica (o PUT pode ter chegado: C1/M5 no próximo 409)
//   'timedOut'                    há rede, mas o PUT passou do tempo (B5): "Não deu
//                                 para confirmar o salvamento" — pode ter chegado (C1/M5)
//   'validationError'             o rascunho não passa (schema/itens sem conta) ou 400 da API
//   'error'                       outro erro (traduzir error.translationKey)
//   'busy'                        (só o hook) já há um salvar em andamento: a tela ignora (B1)
//
// M5 — 409 depois de um PUT sem resposta: se o servidor tem EXATAMENTE o
// corpo daquele PUT (`lastNetworkFailedBody`), quem mudou a revision foi o
// próprio aparelho. Em vez da tela de conflito, o rascunho atual é rebaseado
// em silêncio (deps.onRebase) e o PUT vai de novo, uma vez, com a revision do
// servidor.
//
// CP-N3.3 (Tarefa 0, D11) — 409 e o GET dá 404 COM data.revision: se o
// rascunho nasceu SEM dieta no servidor (primeira dieta, ou depois de
// desativar), não há dieta ativa para perder — o aparelho só não conhecia a
// revision (DELETE em outro aparelho, app reinstalado). O PUT vai de novo,
// uma vez, com essa revision, sem perguntar "Salvar a sua por cima?". Se o
// rascunho partiu de uma dieta que outro aparelho desativou, a pergunta
// continua (é uma decisão da pessoa). 404 sem revision (API antiga) → pergunta.

import {
  DIET_PLAN_ERROR_CODES,
  dietPlanResponseToInput,
  type DietPlanResponse,
  type PutDietPlanInput,
} from '@blendi/shared';

import { DietServiceError, toDietServiceError } from '../api/dietServiceError';
import { sameDietPlanContent } from './dietDraft';
import type { DietDraftValidation } from './dietDraftValidation';

export type DietSaveOutcome =
  | { status: 'saved'; plan: DietPlanResponse; /** C1: já estava gravado (409 + mesmo conteúdo). */ alreadySaved: boolean }
  | { status: 'conflict'; serverPlan: DietPlanResponse }
  | { status: 'conflictWithoutServerPlan' }
  | { status: 'offline' }
  | { status: 'timedOut' }
  | { status: 'validationError'; validation: DietDraftValidation }
  | { status: 'error'; error: DietServiceError }
  | { status: 'busy' };

export interface DietSaveFlowDeps {
  isOffline: () => boolean;
  put: (body: PutDietPlanInput) => Promise<DietPlanResponse>;
  /** GET /diet-plan (null = sem dieta). */
  get: () => Promise<DietPlanResponse | null>;
  /** CP-N3.3 — depois de `get` dar null: a revision que veio no 404 (null = sem ela). */
  notFoundRevision?: () => number | null;
  /** CP-N3.3 — o PUT vai de novo com a revision do 404: o rascunho passa a usá-la. */
  onBaseRevision?: (revision: number) => void;
  /** 400 da API (errors[]) → issues por id. */
  validationFromServer: (error: DietServiceError) => DietDraftValidation;
  /** M5 — o servidor tem o corpo de um PUT anterior deste aparelho: rebasear o rascunho nele. */
  onRebase?: (serverPlan: DietPlanResponse) => void;
}

export interface DietSaveFlowInput {
  /** Corpo do PUT (já com o baseRevision da D11, ou sem ele no overwrite). */
  body: PutDietPlanInput;
  /** Validação local (schema + itens sem conta). */
  validation: DietDraftValidation;
  /** C1/M5 — corpo do último PUT que ficou sem resposta (null = nenhum). */
  lastNetworkFailedBody?: PutDietPlanInput | null;
  /** CP-N3.3 — o rascunho nasceu sem dieta no servidor (draft.serverPlan === null). */
  startedWithoutServerPlan?: boolean;
}

function isRevisionConflict(error: DietServiceError): boolean {
  return error.status === 409 && error.hasCode(DIET_PLAN_ERROR_CODES.revisionConflict);
}

/** Falha sem resposta: sem internet → 'offline'; tempo esgotado → 'timedOut' (B5). */
function noResponseOutcome(error: DietServiceError): DietSaveOutcome | null {
  if (error.timedOut && error.noResponse) return { status: 'timedOut' };
  if (error.isNetwork) return { status: 'offline' };
  return null;
}

export async function runDietPlanSave(deps: DietSaveFlowDeps, input: DietSaveFlowInput): Promise<DietSaveOutcome> {
  if (!input.validation.ok) return { status: 'validationError', validation: input.validation };
  if (deps.isOffline()) return { status: 'offline' };
  return attemptPut(deps, input, input.body, true);
}

async function attemptPut(
  deps: DietSaveFlowDeps,
  input: DietSaveFlowInput,
  body: PutDietPlanInput,
  allowRebase: boolean,
): Promise<DietSaveOutcome> {
  try {
    const plan = await deps.put(body);
    return { status: 'saved', plan, alreadySaved: false };
  } catch (raw) {
    const error = toDietServiceError(raw);
    const noResponse = noResponseOutcome(error);
    if (noResponse) return noResponse;
    if (error.status === 400 && error.errors.length > 0) {
      return { status: 'validationError', validation: deps.validationFromServer(error) };
    }
    if (!isRevisionConflict(error)) return { status: 'error', error };

    // 409: quem está no servidor agora?
    let serverPlan: DietPlanResponse | null;
    try {
      serverPlan = await deps.get();
    } catch (getRaw) {
      const getError = toDietServiceError(getRaw);
      return noResponseOutcome(getError) ?? { status: 'error', error: getError };
    }
    if (serverPlan === null) {
      const revision = deps.notFoundRevision?.() ?? null;
      const canRetry =
        allowRebase && input.startedWithoutServerPlan === true && revision !== null && body.baseRevision !== undefined;
      if (canRetry && revision !== body.baseRevision) {
        deps.onBaseRevision?.(revision);
        return attemptPut(deps, input, { ...body, baseRevision: revision }, false);
      }
      return { status: 'conflictWithoutServerPlan' };
    }
    const serverContent = dietPlanResponseToInput(serverPlan);
    // C1: o PUT anterior (que ficou sem resposta) chegou com este mesmo conteúdo → sucesso.
    if (sameDietPlanContent(serverContent, body)) {
      return { status: 'saved', plan: serverPlan, alreadySaved: true };
    }
    // M5: chegou o PUT anterior, mas o rascunho mudou depois → rebase e PUT de novo (uma vez).
    const failedBody = input.lastNetworkFailedBody ?? null;
    if (allowRebase && failedBody && sameDietPlanContent(serverContent, failedBody)) {
      deps.onRebase?.(serverPlan);
      return attemptPut(deps, input, { ...body, baseRevision: serverPlan.revision }, false);
    }
    return { status: 'conflict', serverPlan };
  }
}
