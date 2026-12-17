// packages/shared/src/diet/dietUnits.ts
// CP-N3.2 (decisão 4) — Quais unidades o seletor mostra para um alimento e
// qual vem marcada. Sem regra própria: pergunta a resolveAmount (dietMath.ts),
// a MESMA conta que a API usa no PUT, então o seletor nunca oferece uma
// unidade que o servidor recusaria por falta de densidade/peso/porção:
// • xícara, colheres, ml, fl oz: só com densidade ou base por 100 ml;
// • unidade/fatia: só com peso da unidade ou base por unidade;
// • porção: só se o alimento tiver porções (devolvidas à parte, com id e
//   rótulo, porque cada porção é uma escolha).

import { FOOD_UNITS, type FoodUnit } from '../calorieCounter';
import {
  DIET_DEFAULT_UNITS_BY_SYSTEM,
  DIET_UNIT_BLOCKING_ERROR_CODES,
  type DietAmountErrorCode,
  type DietUnitSystem,
} from './dietConstants';
import { resolveAmount, type DietFood, type DietFoodServing } from './dietMath';

/** Porção com rótulo (UserFoodResponse.servings serve direto). */
export type DietLabeledServing = DietFoodServing & { label: string };

/** Alimento com o rótulo das porções (UserFoodResponse serve direto). */
export type DietFoodWithServingLabels = Omit<DietFood, 'servings'> & {
  servings?: ReadonlyArray<DietLabeledServing> | null;
};

export interface ResolvableUnits {
  /** Unidades de FOOD_UNITS (sem 'serving'), na ordem de FOOD_UNITS. */
  units: FoodUnit[];
  /** Porções que dão conta, na ordem do cadastro (unit = 'serving' + servingId). */
  servings: DietLabeledServing[];
}

/** Escolha de unidade: 'serving' vem com o id da porção. */
export interface DietUnitChoice {
  unit: FoodUnit;
  servingId?: string;
}

/** Quantidade de prova: 1 (a unidade em si; a quantidade digitada é conferida depois). */
const PROBE_QUANTITY = 1;

function isBlocking(error: DietAmountErrorCode): boolean {
  return (DIET_UNIT_BLOCKING_ERROR_CODES as readonly DietAmountErrorCode[]).includes(error);
}

function resolves(food: DietFood, unit: FoodUnit, servingId?: string): boolean {
  const result = resolveAmount(PROBE_QUANTITY, unit, food, servingId);
  return result.ok || !isBlocking(result.error);
}

/**
 * Unidades que resolveAmount resolve para o alimento. `units` limita a lista
 * (padrão: FOOD_UNITS). 'serving' nunca entra em `units`: as porções que dão
 * conta vêm em `servings`. Alimento inválido → listas vazias. Nunca lança.
 */
export function listResolvableUnits(
  food: DietFoodWithServingLabels,
  units: ReadonlyArray<FoodUnit> = FOOD_UNITS
): ResolvableUnits {
  return {
    units: units.filter(unit => unit !== 'serving' && resolves(food, unit)),
    servings: (food.servings ?? []).filter(serving => resolves(food, 'serving', serving.id)),
  };
}

/**
 * Unidade marcada ao adicionar o alimento: pela conta (métrico → g, imperial
 * → oz; DIET_DEFAULT_UNITS_BY_SYSTEM). Se não resolve, a de volume do mesmo
 * sistema; senão a primeira de FOOD_UNITS que resolve; senão a primeira
 * porção; senão null (o alimento não dá conta em nenhuma unidade).
 */
export function defaultUnitFor(unitSystem: DietUnitSystem, food: DietFoodWithServingLabels): DietUnitChoice | null {
  const { units, servings } = listResolvableUnits(food);
  const preferences: ReadonlyArray<FoodUnit> = DIET_DEFAULT_UNITS_BY_SYSTEM[unitSystem];
  const preferred = preferences.find(unit => units.includes(unit));
  const unit = preferred ?? units[0];
  if (unit) return { unit };
  const serving = servings[0];
  return serving ? { unit: 'serving', servingId: serving.id } : null;
}
