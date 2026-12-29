// apps/mobile/src/features/diet/marking/dietLogActions.ts
// CP-N3.3 (Tarefas 2, 6 e 7) — Registrar um alimento de Meus alimentos ou uma
// refeição salva, agora ou pela fila. API pública para o "+" (RegisterSheet):
//
//   const outcome = await logUserFoodOrQueue(
//     { food, quantity, unit, servingId, mealSlot, localDate },
//     { queryClient },
//   );
//   const outcome = await logSavedMealOrQueue(
//     { savedMeal, portionFraction, mealSlot, localDate },
//     { queryClient },
//   );
//   // outcome: { status: 'saved', foodLog } | { status: 'queued', item }
//
// • Sem internet (ou rede/5xx/429/sessão no envio) → fila com o MESMO
//   clientRequestId e os valores calculados NO APARELHO para o "Aguardando
//   envio" (computeItemNutrients / buildDietMealLogSnapshot — a conta do
//   servidor). O valor gravado é SEMPRE o do servidor.
// • Recusa definitiva (alimento/refeição que não existe ou é de outra conta,
//   item sem conta, fora da janela) → o erro (DietServiceError) sobe: a tela
//   mostra `t(error.translationKey)` com o formulário preenchido.
// • Valores do aparelho que não dão conta (unidade sem conta, item da
//   refeição salva sem conta) → DietLogNotComputableError: a tela avisa
//   (não vai nem para a fila — o servidor recusaria de vez).
// • Evento: meal_logged { source: 'user_food' | 'saved_meal' } UMA vez por
//   registro da pessoa (salvo ou na fila; nunca no reenvio da fila).
// • NÃO mostra toast nem fecha folha (M11: quem chama mostra "Registrado" /
//   register.queued DEPOIS de a folha fechar — useRunAfterSheetClose).
// • Depois de salvar, invalida o dia (Diário, anéis, card "Hoje").
// • Cotas do grátis não se aplicam a registrar (só a criar).

import type { QueryClient } from '@tanstack/react-query';
import {
  buildDietMealLogSnapshot,
  computeItemNutrients,
  savedMealResponseToLogSource,
  type DietPortionFraction,
  type FoodLogResponse,
  type FoodUnit,
  type LocalDate,
  type MealSlot,
  type NutrientTotals,
  type SavedMealResponse,
  type UserFoodResponse,
} from '@blendi/shared';

import { trackEvent } from '../../../services/analytics.service';
import { generateClientRequestId } from '../../../utils/clientRequestId.utils';
import { invalidateAfterDiaryChange } from '../../../utils/diaryInvalidation.utils';
import { loggedAtField } from '../../../utils/loggedAt.utils';
import { isOfflineNow } from '../../../utils/offlineSubmit.utils';
import {
  addPendingSavedMealLog,
  addPendingUserFoodLog,
  type PendingSavedMealLog,
  type PendingUserFoodLog,
} from '../../../utils/pendingBlends.utils';
import { shouldQueueAfterError } from '../../../utils/queueErrors.utils';
import { postSavedMealLog, postUserFoodLog } from '../api/dietMealLog.service';

export type DietLogOutcome<Q> = { status: 'saved'; foodLog: FoodLogResponse } | { status: 'queued'; item: Q };

/** Os valores não dão conta no aparelho (o servidor recusaria): a tela explica, nada vai à fila. */
export class DietLogNotComputableError extends Error {
  constructor() {
    super('Diet log values are not computable.');
    this.name = 'DietLogNotComputableError';
  }
}

export interface LogUserFoodInput {
  food: UserFoodResponse;
  quantity: number;
  unit: FoodUnit;
  /** Só (e obrigatório) com unit 'serving'. */
  servingId?: string;
  mealSlot: MealSlot;
  localDate: LocalDate;
  /** Id do envio; padrão: um novo (passe um estável se a tela pode reenviar o MESMO registro). */
  clientRequestId?: string;
  loggedAt?: Date;
}

/** Valores do alimento × quantidade (a conta da API). null = não dá conta. */
export function previewUserFoodTotals(food: UserFoodResponse, quantity: number, unit: FoodUnit, servingId?: string): NutrientTotals | null {
  const result = computeItemNutrients(food, quantity, unit, servingId);
  return result.ok ? { calories: result.calories, protein: result.protein, carbs: result.carbs, fat: result.fat } : null;
}

export async function logUserFoodOrQueue(
  input: LogUserFoodInput,
  deps: { queryClient: QueryClient },
): Promise<DietLogOutcome<PendingUserFoodLog>> {
  const totals = previewUserFoodTotals(input.food, input.quantity, input.unit, input.servingId);
  if (!totals) throw new DietLogNotComputableError();
  const body = {
    userFoodId: input.food.id,
    quantity: input.quantity,
    unit: input.unit,
    ...(input.unit === 'serving' && input.servingId ? { servingId: input.servingId } : {}),
    mealSlot: input.mealSlot,
    localDate: input.localDate,
    clientRequestId: input.clientRequestId ?? generateClientRequestId(),
  };
  const loggedAt = input.loggedAt ?? new Date();
  const queue = (): DietLogOutcome<PendingUserFoodLog> => ({
    status: 'queued',
    item: addPendingUserFoodLog(body, { name: input.food.name, totals }, loggedAt),
  });

  let outcome: DietLogOutcome<PendingUserFoodLog>;
  if (isOfflineNow()) {
    outcome = queue();
  } else {
    try {
      outcome = { status: 'saved', foodLog: await postUserFoodLog({ ...body, ...loggedAtField(loggedAt) }) };
    } catch (error) {
      if (!shouldQueueAfterError(error)) throw error;
      outcome = queue();
    }
  }
  trackEvent('meal_logged', { source: 'user_food' });
  if (outcome.status === 'saved') void invalidateAfterDiaryChange(deps.queryClient, [input.localDate], 'food').catch(() => undefined);
  return outcome;
}

export interface LogSavedMealInput {
  savedMeal: SavedMealResponse;
  /** Porção (DIET_PORTION_FRACTIONS); ausente = inteira. */
  portionFraction?: DietPortionFraction;
  mealSlot: MealSlot;
  localDate: LocalDate;
  clientRequestId?: string;
  loggedAt?: Date;
}

/**
 * Valores da refeição salva × porção (a conta da API; item único "só total"
 * leva o nome da refeição — savedMealResponseToLogSource). null = não dá conta.
 */
export function previewSavedMealTotals(savedMeal: SavedMealResponse, portionFraction?: DietPortionFraction): NutrientTotals | null {
  const snapshot = buildDietMealLogSnapshot({
    mealName: savedMeal.name,
    source: savedMealResponseToLogSource(savedMeal),
    ...(portionFraction !== undefined ? { fraction: portionFraction } : {}),
  });
  return snapshot.ok ? snapshot.totals : null;
}

export async function logSavedMealOrQueue(
  input: LogSavedMealInput,
  deps: { queryClient: QueryClient },
): Promise<DietLogOutcome<PendingSavedMealLog>> {
  const totals = previewSavedMealTotals(input.savedMeal, input.portionFraction);
  if (!totals) throw new DietLogNotComputableError();
  const body = {
    localDate: input.localDate,
    mealSlot: input.mealSlot,
    clientRequestId: input.clientRequestId ?? generateClientRequestId(),
    ...(input.portionFraction !== undefined ? { portionFraction: input.portionFraction } : {}),
  };
  const loggedAt = input.loggedAt ?? new Date();
  const queue = (): DietLogOutcome<PendingSavedMealLog> => ({
    status: 'queued',
    item: addPendingSavedMealLog(input.savedMeal.id, body, { name: input.savedMeal.name, totals }, loggedAt),
  });

  let outcome: DietLogOutcome<PendingSavedMealLog>;
  if (isOfflineNow()) {
    outcome = queue();
  } else {
    try {
      outcome = { status: 'saved', foodLog: await postSavedMealLog(input.savedMeal.id, { ...body, ...loggedAtField(loggedAt) }) };
    } catch (error) {
      if (!shouldQueueAfterError(error)) throw error;
      outcome = queue();
    }
  }
  trackEvent('meal_logged', { source: 'saved_meal' });
  if (outcome.status === 'saved') void invalidateAfterDiaryChange(deps.queryClient, [input.localDate], 'food').catch(() => undefined);
  return outcome;
}
