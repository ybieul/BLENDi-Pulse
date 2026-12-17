// apps/mobile/src/features/diet/api/dietPlan.service.ts
// CP-N3.2 — Minha dieta (/diet-plan). Rotas do CP-N3.1:
//   GET    /diet-plan[?date=]  a ativa (ou a de um dia). 404 dietPlan/not-found = SEM dieta
//   PUT    /diet-plan          a dieta INTEIRA; baseRevision divergente → 409 dietPlan/revision-conflict
//   DELETE /diet-plan          desativa (204, idempotente)
//
// • C4: "sem dieta" é SÓ o 404 com apiCode dietPlan/not-found → `null` (um
//   sucesso, que vai para o cache: o estado vazio funciona offline — D1).
//   Outro 404 (ex.: conta não encontrada) continua sendo erro.
// • C1: o PUT usa DIET_PLAN_SAVE_TIMEOUT_MS (o corpo pode chegar a 512 KB),
//   não o timeout padrão de 10 s.
// • D11: o DELETE devolve void; quem guarda a revision R+1 é o hook
//   (hooks/useDietMutations.ts → model/dietRevision.ts).
// • CP-N3.3 (Tarefa 0): o 404 dietPlan/not-found traz data.revision quando a
//   conta já teve dieta (readDietPlanNotFoundRevision). getDietPlan continua
//   devolvendo null; quem precisa do número passa `onNotFoundRevision`.

import {
  DIET_PLAN_ERROR_CODES,
  DIET_PLAN_SAVE_TIMEOUT_MS,
  readDietPlanNotFoundRevision,
  type DietPlanResponse,
  type LocalDate,
  type PutDietPlanInput,
} from '@blendi/shared';

import { api } from '../../../config/api';
import { DietServiceError, toDietServiceError } from './dietServiceError';

interface ApiEnvelope<T> {
  success: true;
  data: T;
}

/** O erro é o 404 de "sem dieta" (e só ele — C4). */
export function isDietPlanNotFoundError(error: unknown): boolean {
  return error instanceof DietServiceError && error.status === 404 && error.hasCode(DIET_PLAN_ERROR_CODES.notFound);
}

/** O erro é o 409 de "a dieta mudou em outro aparelho". */
export function isDietPlanRevisionConflict(error: unknown): boolean {
  return error instanceof DietServiceError && error.status === 409 && error.hasCode(DIET_PLAN_ERROR_CODES.revisionConflict);
}

export interface GetDietPlanOptions {
  /**
   * Só no 404 "sem dieta": a revision da última versão da conta (null = conta
   * sem histórico ou API antiga). É o baseRevision que o próximo PUT precisa.
   */
  onNotFoundRevision?: (revision: number | null) => void;
}

/** GET /diet-plan — a dieta (ativa hoje, ou a de `date`); null = sem dieta. */
export async function getDietPlan(date?: LocalDate, options: GetDietPlanOptions = {}): Promise<DietPlanResponse | null> {
  try {
    const response = await api.get<ApiEnvelope<{ dietPlan: DietPlanResponse }>>(
      '/diet-plan',
      date ? { params: { date } } : undefined,
    );
    return response.data.data.dietPlan;
  } catch (error) {
    const typed = toDietServiceError(error);
    if (isDietPlanNotFoundError(typed)) {
      options.onNotFoundRevision?.(readDietPlanNotFoundRevision(typed.data));
      return null;
    }
    throw typed;
  }
}

/** PUT /diet-plan — grava a dieta inteira; devolve a resposta (com a revision nova — C3). */
export async function putDietPlan(input: PutDietPlanInput): Promise<DietPlanResponse> {
  try {
    const response = await api.put<ApiEnvelope<{ dietPlan: DietPlanResponse }>>('/diet-plan', input, {
      timeout: DIET_PLAN_SAVE_TIMEOUT_MS,
    });
    return response.data.data.dietPlan;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

/** DELETE /diet-plan — desativa a dieta (204). */
export async function deleteDietPlan(): Promise<void> {
  try {
    await api.delete('/diet-plan');
  } catch (error) {
    throw toDietServiceError(error);
  }
}
