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
// • CP-N3.3 (M2) — Meus alimentos (source user_food) e refeição salva
//   (source saved_meal): pelo clientRequestId, como o registro rápido.
//   Marcação da dieta (source diet_plan): o registro do dia guarda o
//   clientRequestId da 1ª marcação (os das seguintes ficam só no servidor).
//   Procurar "a marcação da refeição" apagaria uma marcação mais nova; então
//   a marcação que chega depois da lápide usa deleteLateDietMarkIfCurrent
//   (pela resposta do envio), e aqui o diet_plan só casa pelo próprio id.

import type { DietMealLogResponse, FoodLogResponse, LocalDate } from '@blendi/shared';

import { deleteHydrationLog } from '../services/hydration.service';
import { deleteFoodLog, getNutritionDay } from '../services/nutrition.service';
import { assertNever } from './assertNever';
import type { PendingLogType, PendingMealLogType } from './pendingBlends.utils';

type FoodLogSource = FoodLogResponse['source'];

/** Origem do FoodLog que cada tipo da fila cria (água não é FoodLog). */
export function foodLogSourceOf(type: PendingMealLogType): FoodLogSource {
  switch (type) {
    case 'blend':
      return 'blend';
    case 'food':
      return 'manual';
    case 'diet_meal':
      return 'diet_plan';
    case 'user_food_log':
      return 'user_food';
    case 'saved_meal_log':
      return 'saved_meal';
    default:
      return assertNever(type, 'tipo da fila');
  }
}

/** true = achou e apagou; false = não estava no servidor (nada a fazer). */
export async function deleteServerLogByClientRequestId(
  type: PendingLogType,
  clientRequestId: string,
  localDate: LocalDate,
): Promise<boolean> {
  const id = clientRequestId.toLowerCase();
  const day = await getNutritionDay(localDate);
  // CP-N4.2: o check de suplemento não tem registro para apagar por id (o Diário não apaga).
  if (type === 'supplement_check') return false;
  if (type === 'hydration') {
    const entry = (day.hydration.entries ?? []).find(item => item.clientRequestId?.toLowerCase() === id);
    if (!entry) return false;
    await deleteHydrationLog(entry.id);
    return true;
  }
  const source = foodLogSourceOf(type);
  const match = day.logs.find(log => log.source === source && log.clientRequestId.toLowerCase() === id);
  if (!match) return false;
  await deleteFoodLog(match.id);
  return true;
}

/**
 * CP-N3.3 (revisão) — marcação da dieta que CHEGOU ao servidor depois de ser
 * desmarcada/desfeita (lápide). Apaga SÓ se ainda é ela: resposta que não
 * aplicou nada ('unchanged') não apaga; marcação local mais nova da mesma
 * (dia, refeição) — na fila ou no ar — não apaga; e o registro do servidor
 * precisa ser o MESMO da resposta (id e updatedAt: uma marcação feita depois
 * da lápide muda o updatedAt). Nunca apaga "a marcação da refeição, qualquer
 * que seja". true = apagou.
 */
export async function deleteLateDietMarkIfCurrent(
  localDate: LocalDate,
  response: DietMealLogResponse,
  hasNewerLocalMark: () => boolean,
): Promise<boolean> {
  if (response.outcome === 'unchanged' || hasNewerLocalMark()) return false;
  const day = await getNutritionDay(localDate);
  const match = day.logs.find(log => log.id === response.foodLog.id);
  if (!match || match.updatedAt !== response.foodLog.updatedAt || hasNewerLocalMark()) return false;
  await deleteFoodLog(match.id);
  return true;
}

/** Blend (nome de antes). */
export function deleteServerBlendByClientRequestId(clientRequestId: string, localDate: LocalDate): Promise<boolean> {
  return deleteServerLogByClientRequestId('blend', clientRequestId, localDate);
}
