// CP-N2.1 — Apagar no servidor um blend que saiu da fila offline.
//
// O FoodLog de um blend leva o MESMO clientRequestId do envio (o servidor
// grava os dois juntos). Quando o usuário apaga um item "Aguardando envio"
// e o envio já tinha chegado ao servidor (corrida com o reconnectSync), o
// registro é achado pelo id do envio no dia dele e apagado por
// DELETE /food-logs/:id (que leva o BlendLog junto).

import type { LocalDate } from '@blendi/shared';

import { deleteFoodLog, getNutritionDay } from '../services/nutrition.service';

/** true = achou e apagou; false = não estava no servidor (nada a fazer). */
export async function deleteServerBlendByClientRequestId(
  clientRequestId: string,
  localDate: LocalDate,
): Promise<boolean> {
  const id = clientRequestId.toLowerCase();
  const day = await getNutritionDay(localDate);
  const match = day.logs.find(log => log.source === 'blend' && log.clientRequestId.toLowerCase() === id);
  if (!match) return false;
  await deleteFoodLog(match.id);
  return true;
}
