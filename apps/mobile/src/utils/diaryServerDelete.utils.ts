// CP-N2.1 — Apagar no servidor um registro que saiu da fila offline.
//
// Quando o usuário apaga um item "Aguardando envio" e o envio já tinha
// chegado ao servidor (corrida com o reconnectSync), o registro é achado pelo
// id do envio no dia dele e apagado.
// • blend: o FoodLog leva o MESMO clientRequestId do blend; DELETE
//   /food-logs/:id leva o BlendLog junto.
// • CP-N2.3 — registro rápido: FoodLog com o clientRequestId do envio.
// • CP-N2.3 — água: o registro do dia com o clientRequestId (o /nutrition/day
//   passou a mandar o id em hydration.entries); DELETE /hydration-logs/:id.

import type { LocalDate } from '@blendi/shared';

import { deleteHydrationLog } from '../services/hydration.service';
import { deleteFoodLog, getNutritionDay } from '../services/nutrition.service';
import type { PendingLogType } from './pendingBlends.utils';

/** true = achou e apagou; false = não estava no servidor (nada a fazer). */
export async function deleteServerLogByClientRequestId(
  type: PendingLogType,
  clientRequestId: string,
  localDate: LocalDate,
): Promise<boolean> {
  const id = clientRequestId.toLowerCase();
  const day = await getNutritionDay(localDate);
  if (type === 'hydration') {
    const entry = (day.hydration.entries ?? []).find(item => item.clientRequestId?.toLowerCase() === id);
    if (!entry) return false;
    await deleteHydrationLog(entry.id);
    return true;
  }
  const source = type === 'blend' ? 'blend' : 'manual';
  const match = day.logs.find(log => log.source === source && log.clientRequestId.toLowerCase() === id);
  if (!match) return false;
  await deleteFoodLog(match.id);
  return true;
}

/** Blend (nome de antes). */
export function deleteServerBlendByClientRequestId(clientRequestId: string, localDate: LocalDate): Promise<boolean> {
  return deleteServerLogByClientRequestId('blend', clientRequestId, localDate);
}
