// apps/api/src/services/userFoodLog.service.ts
// CP-N3.3 (Tarefa 2) — Registrar um alimento de Meus alimentos (POST
// /food-logs na forma { userFoodId, quantity, unit, servingId?, ... }).
//
// • source 'user_food'; o servidor calcula o item (computeItemNutrients pela
//   mesma conta do shared — buildDietMealLogSnapshot com porção inteira).
// • Alimento de outra pessoa ou inexistente → 404 'userFood/not-found'
//   (mesma resposta, sem revelar que o id existe). Alimento ARQUIVADO pode
//   ser registrado: é dado da pessoa, arquivar só tira das listas (e ele
//   pode estar numa refeição salva/dieta que ela segue usando).
// • Unidade sem conta para o alimento → 400 com reason (quantity, unit ou
//   servingId, conforme o motivo). Cota do grátis não se aplica a registrar.
// • Idempotente pelo clientRequestId (createIdempotentFoodLog): o reenvio
//   devolve o já gravado ANTES de olhar o alimento de novo.
// Nenhum log: nome, quantidade e valores nunca vão para log.

import {
  buildDietMealLogSnapshot,
  dietItemsToLogSource,
  type DietItemProblemCode,
  type UserFoodLogData,
} from '@blendi/shared';

import type { TargetUser } from './dailyTarget.service';
import { dietItemsValidationError, toDietFood } from './dietFoods.service';
import { createIdempotentFoodLog, toStoredLogItem, type CreateFoodLogResult } from './foodLog.service';
import { findOwnUserFoodForLog } from './userFood.service';

/** Campo do 400 pelo motivo: quantidade, porção ou unidade. */
function fieldForReason(reason: DietItemProblemCode): string {
  if (reason === 'invalid_quantity' || reason === 'amount_out_of_range' || reason === 'exceeds_item_limits') return 'quantity';
  if (reason === 'serving_not_found') return 'servingId';
  return 'unit';
}

export async function createUserFoodLog(user: TargetUser, input: UserFoodLogData, now: Date): Promise<CreateFoodLogResult> {
  return createIdempotentFoodLog(
    user,
    {
      localDate: input.localDate,
      mealSlot: input.mealSlot,
      source: 'user_food',
      clientRequestId: input.clientRequestId,
      ...(input.loggedAt !== undefined && { loggedAt: input.loggedAt }),
      build: async () => {
        const food = toDietFood(await findOwnUserFoodForLog(user._id, input.userFoodId));
        const source = dietItemsToLogSource(
          [
            {
              kind: 'food',
              userFoodId: input.userFoodId,
              quantity: input.quantity,
              unit: input.unit,
              servingId: input.servingId ?? null,
            },
          ],
          new Map([[input.userFoodId, food]])
        );
        const snapshot = buildDietMealLogSnapshot({ mealName: food.name, source: { items: source, totals: null } });
        if (!snapshot.ok) {
          throw dietItemsValidationError(snapshot.error === 'unresolved' ? snapshot.problems : [], (_index, reason) =>
            fieldForReason(reason)
          );
        }
        return { items: snapshot.items.map(toStoredLogItem), totals: snapshot.totals };
      },
    },
    now
  );
}
