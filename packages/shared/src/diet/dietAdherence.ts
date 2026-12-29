// packages/shared/src/diet/dietAdherence.ts
// CP-N3.4 (Tarefa 7) — PREPARA a aderência à dieta (o histórico é do bloco 4).
// Só a regra de "este registro conta como marcação da dieta" e o instante
// dela. Nada aqui compara totais com a dieta:
// • a cópia vinculada grava a versão/revision do DESTINO com os valores da
//   ORIGEM (risco 1 do N3.3) — comparar totais daria falso desvio;
// • os macros da dieta são os de hoje (N3.1 §4.9) — comparar com um dia
//   passado daria falso desvio.
//
// Conta: source 'diet_plan' + dietMealId + status (eaten, skipped ou
// deviated, cada um com o seu significado no bloco 4). Não conta: cópia sem
// vínculo (source 'copy', inclusive copy + deviated, risco 4 do N3.3) e
// qualquer outra origem. Marcação órfã (refeição que saiu da versão no mesmo
// dia) deve ser cruzada com as refeições da versão do dia por quem calcular
// a taxa (risco D9), para a taxa nunca passar de 100%.
//
// Instante: clientMarkedAt (hora do toque no aparelho, limitado pelo
// servidor) ou, sem ele, createdAt — a cópia vinculada não tem clientMarkedAt
// (risco 2 do N3.3) e o createdAt dela é a hora da CÓPIA. O app não recebe
// clientMarkedAt na resposta (campo interno), então lá vale o createdAt.
//
// Pontualidade (on_time): isMealMarkedOnTime devolve true para refeição SEM
// horário (dietMarking.ts) — isso infla a taxa de pontualidade (risco 7 do
// N3.3). O bloco 4 deve contar a pontualidade só sobre refeições COM horário.

import type { FoodLogSource, FoodLogStatus } from '../calorieCounter';
import { FOOD_LOG_STATUSES } from '../calorieCounter';
import { effectiveLoggedAt } from '../dates/loggedAt';

export interface DietAdherenceLogLike {
  source: FoodLogSource | string;
  status: FoodLogStatus | string;
  dietMealId?: string | null;
  clientMarkedAt?: Date | string | null;
  createdAt: Date | string;
}

const DIET_PLAN_SOURCE: FoodLogSource = 'diet_plan';

/** O registro é uma marcação da dieta (conta para a aderência do bloco 4). */
export function isDietMealAdherenceMark(log: DietAdherenceLogLike): boolean {
  return (
    log.source === DIET_PLAN_SOURCE &&
    typeof log.dietMealId === 'string' &&
    log.dietMealId.length > 0 &&
    (FOOD_LOG_STATUSES as readonly string[]).includes(log.status)
  );
}

/**
 * Instante da marcação: clientMarkedAt, senão createdAt. null se nenhum é uma
 * data válida. CP-N4.5: pela função única da hora de um registro
 * (effectiveLoggedAt — uma marcação não tem loggedAt, então dá o mesmo).
 */
export function dietMarkInstant(log: Pick<DietAdherenceLogLike, 'clientMarkedAt' | 'createdAt'>): Date | null {
  const instant = effectiveLoggedAt(log);
  return Number.isNaN(instant.getTime()) ? null : instant;
}
