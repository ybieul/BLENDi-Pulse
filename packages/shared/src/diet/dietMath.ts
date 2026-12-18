// packages/shared/src/diet/dietMath.ts
// CP-N3.1 — Contas de unidade e de macros da dieta: função ÚNICA, a mesma na
// API (totais de GET /diet-plan e /saved-meals) e no app (prévia na tela).
// Funções puras: nada lança por dado ruim; erro vira código tipado
// (DIET_AMOUNT_ERROR_CODES) e o item sem conta volta com `unresolved: <código>`,
// fica FORA da soma e entra na lista `problems`. O alimento pode ter mudado
// depois de entrar na dieta (densidade removida, porção apagada): a dieta
// continua abrindo.
//
// ── Regras de unidade (resolveAmount) ────────────────────────────────────────
// • g, oz → gramas (oz × GRAMS_PER_OUNCE).
// • ml, fl_oz, cup, tbsp, tsp → ml (DIET_UNIT_CONVERSIONS).
// • ml ↔ g SÓ com densidade (densityGPerMl, g/ml). Sem densidade →
//   'needs_density'; nunca 1:1.
// • unit / slice → a quantidade é CONTAGEM de unidades. Num alimento por
//   unidade (per_unit) a contagem já é a base. Nos outros, vira gramas pelo
//   peso da unidade (unitWeightGrams); sem peso → 'needs_unit_weight'.
// • serving → a porção do alimento com aquele id (a porção tem grams OU ml)
//   e daí segue a regra de g ou de ml; sem porção → 'serving_not_found'.
// • Quando faltam os dois (peso da unidade e densidade), o erro é o do peso
//   da unidade (ele é conferido primeiro).
//
// ── unitWeightGrams ───────────────────────────────────────────────────────────
// Peso de UMA unidade (ou fatia) do alimento, em gramas. Serve para:
// • per_100g / per_100ml pedido em unit ou slice (1 fatia = 25 g);
// • per_unit pedido em g, oz ou porção em gramas (50 g de um ovo de 50 g =
//   1 unidade) — e em ml/fl oz/xícara/colher/porção em ml, com densidade
//   também.
// Um per_unit sem unitWeightGrams só aceita unit e slice.
// Densidade ou peso que não seja número finito > 0 conta como AUSENTE.
//
// ── Arredondamento ────────────────────────────────────────────────────────────
// POR ITEM, como o FoodLog: cada item tem seus valores com roundNutrient (é o
// snapshot que o registro grava), e o total de opção/refeição/dia é
// sumNutrients dos itens já arredondados — um registro feito a partir da
// dieta soma exatamente o total mostrado na dieta. As contas internas
// (quantidade × conversão × macros) são em ponto flutuante cheio; só o
// resultado de cada item é arredondado. resolvedGrams/resolvedMl também saem
// com 1 casa; se arredondarem para 0 (menos de 0,05), o campo sai (o FoodLog
// exige > 0). Por isso gramas/ml resolvidos abaixo de DIET_RESOLVED_AMOUNT_MIN
// são 'amount_out_of_range'.
//
// ── Cabe no FoodLog ───────────────────────────────────────────────────────────
// Um item calculado que passa dos tetos de um item do FoodLog
// (NUTRIENT_LIMITS.itemCaloriesMax / itemMacroGramsMax) é
// 'exceeds_item_limits': não daria para marcar a refeição (N3.3).

import { DIET_FORMATS, type DietFormat, type FoodUnit } from '../calorieCounter';
import type { LocalDate } from '../dates';
import { localDateWeekday } from '../dates/localDate';
import { NUTRIENT_LIMITS, roundNutrient, sumNutrients, type NutrientTotals } from '../schemas/nutrition';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_ITEM_QUANTITY_MAX,
  DIET_RESOLVED_AMOUNT_MAX,
  DIET_RESOLVED_AMOUNT_MIN,
  DIET_UNIT_CONVERSIONS,
  KCAL_PER_GRAM_CARBS,
  KCAL_PER_GRAM_FAT,
  KCAL_PER_GRAM_PROTEIN,
  WEEKDAYS,
  USER_FOOD_BASE_AMOUNT,
  type DietAmountErrorCode,
  type DietDayTotalSource,
  type DietItemProblemCode,
  type DietOptionTotalSource,
  type UserFoodBase,
} from './dietConstants';

// ─── Tipos de entrada (o MESMO objeto na API e no app) ───────────────────────

/** Id vindo do app (string) ou do Mongo (ObjectId): sempre comparado como String(). */
export type DietIdLike = string | { toString(): string };

/** Porção cadastrada de um alimento: grams OU ml (o schema garante um só). */
export interface DietFoodServing {
  id: string;
  grams?: number | null;
  ml?: number | null;
  /** CP-N3.3 — rótulo da porção (só para a resposta: servingLabel do item). */
  label?: string | null;
}

/**
 * O mínimo de um alimento de Meus alimentos que as contas precisam. O
 * documento do Mongo (UserFood) e a resposta da API (userFoodSchema) servem
 * direto. Macros são POR BASE (por 100 g, por 100 ml ou por unidade).
 */
export interface DietFood {
  base: UserFoodBase;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  unitWeightGrams?: number | null;
  densityGPerMl?: number | null;
  servings?: ReadonlyArray<DietFoodServing> | null;
  /** Arquivado (decisão 4): continua valendo na conta, só é marcado. */
  archivedAt?: Date | string | null;
}

/** Item com alimento (formato 3). */
export interface DietFoodItemLike {
  kind: 'food';
  id?: string | null;
  userFoodId: DietIdLike;
  quantity: number;
  unit: FoodUnit;
  /** Obrigatório quando unit = 'serving'. */
  servingId?: string | null;
}

/** Item "só total": nome + macros já somados. */
export interface DietTotalItemLike extends NutrientTotals {
  kind: 'total';
  id?: string | null;
  name?: string;
}

export type DietItemLike = DietFoodItemLike | DietTotalItemLike;

/** Opção de refeição (ou refeição salva): itens OU totais informados. */
export interface DietOptionLike {
  id?: string;
  items?: ReadonlyArray<DietItemLike> | null;
  totals?: NutrientTotals | null;
}

export interface DietMealLike {
  id: string;
  /** Vazio ou ausente = a refeição vale em TODOS os tipos de dia. */
  dayTypeIds?: ReadonlyArray<string> | null;
  referenceOptionId: string;
  options: ReadonlyArray<DietOptionLike & { id: string }>;
}

export interface DietDayTypeLike {
  id: string;
  weekdays?: ReadonlyArray<number> | null;
  declaredTargets?: NutrientTotals | null;
}

export interface DietPlanLike {
  declaredTargets?: NutrientTotals | null;
  dayTypes?: ReadonlyArray<DietDayTypeLike> | null;
  meals?: ReadonlyArray<DietMealLike> | null;
}

/** Alimentos por id (String do ObjectId). */
export type DietFoodLookup = ReadonlyMap<string, DietFood>;

// ─── resolveAmount ────────────────────────────────────────────────────────────

export type ResolvedAmount = {
  ok: true;
  /** Gramas (quando a conta passa por massa). */
  grams?: number;
  /** ml (quando a conta passa por volume). */
  ml?: number;
  /** Unidades (só alimento per_unit). */
  units?: number;
};
export type AmountError = { ok: false; error: DietAmountErrorCode };
export type ResolveAmountResult = ResolvedAmount | AmountError;

type Measure = { kind: 'mass'; grams: number } | { kind: 'volume'; ml: number } | { kind: 'count'; units: number };

const VOLUME_FACTORS: Partial<Record<FoodUnit, number>> = {
  ml: 1,
  fl_oz: DIET_UNIT_CONVERSIONS.mlPerUsFluidOunce,
  cup: DIET_UNIT_CONVERSIONS.mlPerCup,
  tbsp: DIET_UNIT_CONVERSIONS.mlPerTablespoon,
  tsp: DIET_UNIT_CONVERSIONS.mlPerTeaspoon,
};

const MASS_FACTORS: Partial<Record<FoodUnit, number>> = {
  g: 1,
  oz: DIET_UNIT_CONVERSIONS.gramsPerOunce,
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Número finito > 0, ou undefined (densidade/peso 0, NaN, null = ausente). */
function positiveOrUndefined(value: unknown): number | undefined {
  return isFiniteNumber(value) && value > 0 ? value : undefined;
}

function isValidFood(food: DietFood | null | undefined): food is DietFood {
  if (!food) return false;
  if (food.base !== 'per_100g' && food.base !== 'per_100ml' && food.base !== 'per_unit') return false;
  return [food.calories, food.protein, food.carbs, food.fat].every(value => isFiniteNumber(value) && value >= 0);
}

function fail(error: DietAmountErrorCode): AmountError {
  return { ok: false, error };
}

function measureOf(quantity: number, unit: FoodUnit, food: DietFood, servingId?: string | null): Measure | AmountError {
  const mass = MASS_FACTORS[unit];
  if (mass !== undefined) return { kind: 'mass', grams: quantity * mass };
  const volume = VOLUME_FACTORS[unit];
  if (volume !== undefined) return { kind: 'volume', ml: quantity * volume };
  if (unit === 'unit' || unit === 'slice') return { kind: 'count', units: quantity };
  if (unit === 'serving') {
    const serving = servingId ? (food.servings ?? []).find(item => item.id === servingId) : undefined;
    if (!serving) return fail('serving_not_found');
    const grams = positiveOrUndefined(serving.grams);
    if (grams !== undefined) return { kind: 'mass', grams: quantity * grams };
    const ml = positiveOrUndefined(serving.ml);
    if (ml !== undefined) return { kind: 'volume', ml: quantity * ml };
    return fail('serving_not_found');
  }
  return fail('unit_not_applicable');
}

function toBase(measure: Measure, food: DietFood): ResolveAmountResult {
  const density = positiveOrUndefined(food.densityGPerMl);
  const unitWeight = positiveOrUndefined(food.unitWeightGrams);

  switch (food.base) {
    case 'per_100g':
      if (measure.kind === 'mass') return { ok: true, grams: measure.grams };
      if (measure.kind === 'volume') {
        return density === undefined ? fail('needs_density') : { ok: true, ml: measure.ml, grams: measure.ml * density };
      }
      return unitWeight === undefined ? fail('needs_unit_weight') : { ok: true, grams: measure.units * unitWeight };

    case 'per_100ml':
      if (measure.kind === 'volume') return { ok: true, ml: measure.ml };
      if (measure.kind === 'mass') {
        return density === undefined ? fail('needs_density') : { ok: true, grams: measure.grams, ml: measure.grams / density };
      }
      if (unitWeight === undefined) return fail('needs_unit_weight');
      if (density === undefined) return fail('needs_density');
      return { ok: true, grams: measure.units * unitWeight, ml: (measure.units * unitWeight) / density };

    case 'per_unit':
      if (measure.kind === 'count') {
        // Contado em unidades, a conta usa só `units`: os gramas derivados são
        // informação (resolvedGrams) e só entram se couberem na faixa — um
        // adoçante de 0,03 g/unidade não pode recusar "1 unidade".
        const grams = unitWeight === undefined ? undefined : measure.units * unitWeight;
        return grams === undefined || !isResolvedAmountInRange(grams)
          ? { ok: true, units: measure.units }
          : { ok: true, units: measure.units, grams };
      }
      if (unitWeight === undefined) return fail('needs_unit_weight');
      if (measure.kind === 'mass') return { ok: true, grams: measure.grams, units: measure.grams / unitWeight };
      if (density === undefined) return fail('needs_density');
      return { ok: true, ml: measure.ml, grams: measure.ml * density, units: (measure.ml * density) / unitWeight };
  }
}

/** Gramas/ml resolvidos dentro de [DIET_RESOLVED_AMOUNT_MIN, DIET_RESOLVED_AMOUNT_MAX] (após arredondar). */
function isResolvedAmountInRange(value: number): boolean {
  return value <= DIET_RESOLVED_AMOUNT_MAX && roundNutrient(value) >= DIET_RESOLVED_AMOUNT_MIN;
}

/**
 * Quanto do alimento é `quantity` × `unit` (regras no cabeçalho). Nunca lança.
 * `servingId` só conta com unit = 'serving'.
 */
export function resolveAmount(
  quantity: number,
  unit: FoodUnit,
  food: DietFood,
  servingId?: string | null
): ResolveAmountResult {
  if (!isFiniteNumber(quantity) || quantity <= 0 || quantity > DIET_ITEM_QUANTITY_MAX) return fail('invalid_quantity');
  if (!isValidFood(food)) return fail('invalid_food');
  const measure = measureOf(quantity, unit, food, servingId);
  if ('ok' in measure) return measure;
  const result = toBase(measure, food);
  if (!result.ok) return result;
  const outOfRange = (value: number | undefined) => value !== undefined && !isResolvedAmountInRange(value);
  if (outOfRange(result.grams) || outOfRange(result.ml)) return fail('amount_out_of_range');
  return result;
}

// ─── computeItemNutrients ─────────────────────────────────────────────────────

export type ItemNutrients = NutrientTotals & {
  ok: true;
  /** Gramas resolvidas (1 casa; ausente se não passou por massa ou deu 0). */
  resolvedGrams?: number;
  /** ml resolvidos (1 casa; ausente se não passou por volume ou deu 0). */
  resolvedMl?: number;
};
export type ItemNutrientsResult = ItemNutrients | AmountError;

/** 1 casa; undefined se ausente ou se arredondar para 0. */
function roundedPositive(value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  const rounded = roundNutrient(value);
  return rounded > 0 ? rounded : undefined;
}

/** Os valores cabem num item do FoodLog (NUTRIENT_LIMITS). */
export function fitsFoodLogItemLimits(values: NutrientTotals): boolean {
  return (
    values.calories <= NUTRIENT_LIMITS.itemCaloriesMax &&
    values.protein <= NUTRIENT_LIMITS.itemMacroGramsMax &&
    values.carbs <= NUTRIENT_LIMITS.itemMacroGramsMax &&
    values.fat <= NUTRIENT_LIMITS.itemMacroGramsMax
  );
}

/**
 * Macros de `quantity` × `unit` do alimento, cada um com roundNutrient (o
 * snapshot de um item do FoodLog). Nunca lança.
 */
export function computeItemNutrients(
  food: DietFood,
  quantity: number,
  unit: FoodUnit,
  servingId?: string | null
): ItemNutrientsResult {
  const amount = resolveAmount(quantity, unit, food, servingId);
  if (!amount.ok) return amount;

  let factor: number;
  if (food.base === 'per_unit') factor = amount.units ?? 0;
  else if (food.base === 'per_100g') factor = (amount.grams ?? 0) / USER_FOOD_BASE_AMOUNT;
  else factor = (amount.ml ?? 0) / USER_FOOD_BASE_AMOUNT;

  const result: ItemNutrients = {
    ok: true,
    calories: roundNutrient(food.calories * factor),
    protein: roundNutrient(food.protein * factor),
    carbs: roundNutrient(food.carbs * factor),
    fat: roundNutrient(food.fat * factor),
  };
  if (!fitsFoodLogItemLimits(result)) return fail('exceeds_item_limits');
  const resolvedGrams = roundedPositive(amount.grams);
  const resolvedMl = roundedPositive(amount.ml);
  if (resolvedGrams !== undefined) result.resolvedGrams = resolvedGrams;
  if (resolvedMl !== undefined) result.resolvedMl = resolvedMl;
  return result;
}

/**
 * Porções de um alimento que NÃO dão conta (porção em ml sem densidade num
 * per_100g, porção de per_unit sem peso da unidade...). Lista vazia = ok.
 * Use no POST e, no PATCH, sobre o alimento JÁ mesclado (documento + mudança):
 * mudar a densidade ou o peso pode quebrar uma porção que antes valia.
 */
export function findUnresolvableServings(
  food: DietFood
): Array<{ servingIndex: number; servingId: string; error: DietAmountErrorCode }> {
  return (food.servings ?? []).flatMap((serving, servingIndex) => {
    const result = resolveAmount(1, 'serving', food, serving.id);
    return result.ok ? [] : [{ servingIndex, servingId: serving.id, error: result.error }];
  });
}

// ─── kcal a partir dos macros (CP-N3.2) ───────────────────────────────────────

/**
 * kcal calculadas pelos macros (4/4/9: KCAL_PER_GRAM_PROTEIN,
 * KCAL_PER_GRAM_CARBS, KCAL_PER_GRAM_FAT), INTEIRAS — o valor mostrado
 * ("Calculado pelos macros") é o que vai no envio, como no registro rápido
 * (apps/mobile/src/features/register/quickLog.utils.ts). Valor não finito
 * ou negativo conta como 0. Quem chama confere o teto do campo.
 */
export function caloriesFromMacros(protein: number, carbs: number, fat: number): number {
  const grams = (value: number) => (isFiniteNumber(value) && value > 0 ? value : 0);
  return Math.round(
    grams(protein) * KCAL_PER_GRAM_PROTEIN + grams(carbs) * KCAL_PER_GRAM_CARBS + grams(fat) * KCAL_PER_GRAM_FAT
  );
}

// ─── Item, opção, refeição ────────────────────────────────────────────────────

export type DietItemEvaluation =
  | (NutrientTotals & {
      ok: true;
      kind: 'food' | 'total';
      resolvedGrams?: number;
      resolvedMl?: number;
      /** Item com alimento arquivado (decisão 4: continua somando). */
      foodArchived: boolean;
    })
  | { ok: false; kind: 'food' | 'total'; unresolved: DietItemProblemCode; foodArchived: boolean };

export interface DietItemProblem {
  itemIndex: number;
  itemId: string | null;
  /** null em item "só total" com valores inválidos. */
  userFoodId: string | null;
  unresolved: DietItemProblemCode;
}

function isArchived(food: DietFood): boolean {
  return food.archivedAt !== undefined && food.archivedAt !== null;
}

function roundTotals(values: NutrientTotals): NutrientTotals | null {
  const list = [values.calories, values.protein, values.carbs, values.fat];
  if (!list.every(value => isFiniteNumber(value) && value >= 0)) return null;
  return {
    calories: roundNutrient(values.calories),
    protein: roundNutrient(values.protein),
    carbs: roundNutrient(values.carbs),
    fat: roundNutrient(values.fat),
  };
}

/** Um item (com alimento ou "só total"). Nunca lança. */
export function evaluateDietItem(item: DietItemLike, foods: DietFoodLookup): DietItemEvaluation {
  if (item.kind === 'total') {
    const totals = roundTotals(item);
    if (!totals) return { ok: false, kind: 'total', unresolved: 'invalid_food', foodArchived: false };
    if (!fitsFoodLogItemLimits(totals)) {
      return { ok: false, kind: 'total', unresolved: 'exceeds_item_limits', foodArchived: false };
    }
    return { ok: true, kind: 'total', ...totals, foodArchived: false };
  }
  const food = foods.get(String(item.userFoodId));
  if (!food) return { ok: false, kind: 'food', unresolved: 'food_missing', foodArchived: false };
  const foodArchived = isArchived(food);
  const result = computeItemNutrients(food, item.quantity, item.unit, item.servingId);
  if (!result.ok) return { ok: false, kind: 'food', unresolved: result.error, foodArchived };
  const { ok: _ok, ...values } = result;
  return { ok: true, kind: 'food', ...values, foodArchived };
}

export interface DietOptionTotals {
  /**
   * 'items' = soma dos itens que deram conta; 'totals' = totais informados
   * (formato 2); 'empty' = opção sem conteúdo (totals null).
   * Opção com itens E totais (o schema não deixa) usa os itens.
   */
  source: DietOptionTotalSource;
  totals: NutrientTotals | null;
  /** Um por item, na ordem (vazio quando source ≠ 'items'). */
  items: DietItemEvaluation[];
  /** Itens fora da soma. Com itens e todos com problema, totals = zeros. */
  problems: DietItemProblem[];
  /** Ids (sem repetir) dos alimentos arquivados usados. */
  archivedFoodIds: string[];
}

/** Total de uma opção (ou de uma refeição salva). Nunca lança. */
export function computeOptionTotals(option: DietOptionLike, foods: DietFoodLookup): DietOptionTotals {
  const items = option.items ?? [];
  if (items.length > 0) {
    const evaluations = items.map(item => evaluateDietItem(item, foods));
    const problems: DietItemProblem[] = [];
    const archived = new Set<string>();
    const okValues: NutrientTotals[] = [];
    evaluations.forEach((evaluation, itemIndex) => {
      const item = items[itemIndex];
      const userFoodId = item.kind === 'food' ? String(item.userFoodId) : null;
      if (evaluation.foodArchived && userFoodId) archived.add(userFoodId);
      if (evaluation.ok) okValues.push(evaluation);
      else problems.push({ itemIndex, itemId: item.id ?? null, userFoodId, unresolved: evaluation.unresolved });
    });
    return { source: 'items', totals: sumNutrients(okValues), items: evaluations, problems, archivedFoodIds: [...archived] };
  }
  if (option.totals) {
    const totals = roundTotals(option.totals);
    if (totals) return { source: 'totals', totals, items: [], problems: [], archivedFoodIds: [] };
  }
  return { source: 'empty', totals: null, items: [], problems: [], archivedFoodIds: [] };
}

export interface DietMealTotals {
  mealId: string;
  referenceOptionId: string;
  /** Total da opção de referência; null se ela não existe ou está vazia. */
  totals: NutrientTotals | null;
  options: Array<DietOptionTotals & { optionId: string }>;
  problems: Array<DietItemProblem & { optionId: string }>;
  archivedFoodIds: string[];
}

/** Totais de cada opção e o da refeição (pela opção de referência). */
export function computeMealTotals(meal: DietMealLike, foods: DietFoodLookup): DietMealTotals {
  const options = meal.options.map(option => ({ optionId: option.id, ...computeOptionTotals(option, foods) }));
  const reference = options.find(option => option.optionId === meal.referenceOptionId);
  return {
    mealId: meal.id,
    referenceOptionId: meal.referenceOptionId,
    totals: reference?.totals ?? null,
    options,
    problems: options.flatMap(option => option.problems.map(problem => ({ ...problem, optionId: option.optionId }))),
    archivedFoodIds: [...new Set(options.flatMap(option => option.archivedFoodIds))],
  };
}

// ─── Dia e tipo de dia ────────────────────────────────────────────────────────

/** A refeição vale no tipo de dia (dayTypeIds vazio = todos). */
export function mealAppliesToDayType(meal: Pick<DietMealLike, 'dayTypeIds'>, dayTypeId: string): boolean {
  const ids = meal.dayTypeIds ?? [];
  return ids.length === 0 || ids.includes(dayTypeId);
}

/**
 * Tipo de dia de um dia da semana ISO (1 = segunda … 7 = domingo): o tipo que
 * lista esse dia; se nenhum lista, o padrão (DIET_DEFAULT_DAY_TYPE_ID, que
 * cobre os dias que sobram). Sem tipos, o id padrão.
 */
export function resolveDayTypeIdForWeekday(dayTypes: ReadonlyArray<DietDayTypeLike> | null | undefined, weekday: number): string {
  const types = dayTypes ?? [];
  const listed = types.find(type => (type.weekdays ?? []).includes(weekday));
  if (listed) return listed.id;
  const fallback = types.find(type => type.id === DIET_DEFAULT_DAY_TYPE_ID) ?? types[0];
  return fallback?.id ?? DIET_DEFAULT_DAY_TYPE_ID;
}

/** Tipo de dia de uma data (dia da semana ISO pelo calendário, sem fuso). */
export function resolveDayType(plan: Pick<DietPlanLike, 'dayTypes'>, date: LocalDate): string {
  return resolveDayTypeIdForWeekday(plan.dayTypes, localDateWeekday(date));
}

/**
 * Dias da semana EFETIVOS de cada tipo de dia (o padrão recebe os que nenhum
 * outro lista). Para a tela mostrar "Seg, Qua, Sex" sem refazer a regra.
 */
export function resolveDayTypeWeekdays(
  dayTypes: ReadonlyArray<DietDayTypeLike> | null | undefined
): Record<string, number[]> {
  const result: Record<string, number[]> = {};
  for (const type of dayTypes ?? []) result[type.id] = [];
  for (const weekday of WEEKDAYS) {
    const id = resolveDayTypeIdForWeekday(dayTypes, weekday);
    if (result[id]) result[id].push(weekday);
  }
  return result;
}

export interface DietDayTotals {
  dayTypeId: string;
  /** Refeições que valem nesse tipo de dia (com ou sem conteúdo). */
  mealIds: string[];
  /** Soma das refeições com conteúdo (opção de referência); null se nenhuma tem. */
  mealsTotals: NutrientTotals | null;
  /**
   * CP-N3.4 (decisão 6) — TODAS as refeições do tipo de dia têm conteúdo na
   * opção de referência e nenhum item dela ficou fora da conta. Só assim a
   * soma calculada vale como meta (um item que perdeu a conta somaria zero
   * em silêncio). false sem refeições.
   */
  mealsComplete: boolean;
  /** Metas declaradas do tipo de dia, senão as da dieta; null se não há. */
  declaredTargets: NutrientTotals | null;
  /**
   * O total do dia: as refeições quando alguma tem conteúdo ('meals'); senão
   * as metas declaradas ('declared_targets', formato 1); senão null ('none').
   * Com refeições E metas, vale a soma das refeições (é o que a dieta manda
   * comer) e as metas seguem ao lado em declaredTargets.
   */
  totals: NutrientTotals | null;
  source: DietDayTotalSource;
}

function computeDayTotalsFromMeals(plan: DietPlanLike, mealTotals: ReadonlyArray<DietMealTotals>): DietDayTotals[] {
  const dayTypes: ReadonlyArray<DietDayTypeLike> =
    plan.dayTypes && plan.dayTypes.length > 0 ? plan.dayTypes : [{ id: DIET_DEFAULT_DAY_TYPE_ID }];
  const meals = plan.meals ?? [];
  return dayTypes.map(dayType => {
    const applying = meals.filter(meal => mealAppliesToDayType(meal, dayType.id));
    const withContent = applying
      .map(meal => mealTotals.find(item => item.mealId === meal.id)?.totals ?? null)
      .filter((totals): totals is NutrientTotals => totals !== null);
    const mealsTotals = withContent.length > 0 ? sumNutrients(withContent) : null;
    const mealsComplete =
      applying.length > 0 &&
      applying.every(meal => {
        const totals = mealTotals.find(item => item.mealId === meal.id);
        if (!totals || totals.totals === null) return false;
        const reference = totals.options.find(option => option.optionId === totals.referenceOptionId);
        return reference !== undefined && reference.problems.length === 0;
      });
    const declaredSource = dayType.declaredTargets ?? plan.declaredTargets ?? null;
    const declaredTargets = declaredSource ? roundTotals(declaredSource) : null;
    const source: DietDayTotalSource = mealsTotals ? 'meals' : declaredTargets ? 'declared_targets' : 'none';
    return {
      dayTypeId: dayType.id,
      mealIds: applying.map(meal => meal.id),
      mealsTotals,
      mealsComplete,
      declaredTargets,
      totals: mealsTotals ?? declaredTargets,
      source,
    };
  });
}

/** Total do dia de cada tipo de dia (na ordem de plan.dayTypes). */
export function computeDayTotalsByDayType(plan: DietPlanLike, foods: DietFoodLookup): DietDayTotals[] {
  return computeDayTotalsFromMeals(
    plan,
    (plan.meals ?? []).map(meal => computeMealTotals(meal, foods))
  );
}

// ─── Formato ─────────────────────────────────────────────────────────────────

function optionHasItems(option: DietOptionLike): boolean {
  return (option.items ?? []).length > 0;
}

/**
 * Formato DERIVADO (o servidor grava; o app nunca manda):
 * • metas declaradas (da dieta ou de um tipo de dia) → parte "goals_only";
 * • alguma opção com totais informados → parte "meal_totals";
 * • alguma opção com itens (com alimento ou "só total") → parte "foods".
 * Uma parte só → ela; mais de uma → 'mixed'. Nenhuma (não passa no schema)
 * → 'goals_only'.
 */
export function deriveDietFormat(plan: DietPlanLike): DietFormat {
  const options = (plan.meals ?? []).flatMap(meal => meal.options);
  const hasTargets = Boolean(plan.declaredTargets) || (plan.dayTypes ?? []).some(type => Boolean(type.declaredTargets));
  const hasFoods = options.some(optionHasItems);
  const hasTotals = options.some(option => !optionHasItems(option) && Boolean(option.totals));
  const parts: DietFormat[] = [];
  if (hasTargets) parts.push('goals_only');
  if (hasTotals) parts.push('meal_totals');
  if (hasFoods) parts.push('foods');
  if (parts.length > 1) return 'mixed';
  return parts[0] ?? DIET_FORMATS[0];
}

// ─── Tudo de uma vez (GET /diet-plan) ────────────────────────────────────────

export interface DietPlanTotals {
  format: DietFormat;
  meals: DietMealTotals[];
  dayTypes: DietDayTotals[];
  /** Todos os itens fora da soma, com refeição e opção. */
  problems: Array<DietItemProblem & { mealId: string; optionId: string }>;
  archivedFoodIds: string[];
}

/** Formato, totais por opção/refeição/tipo de dia e problemas, numa passada. */
export function computeDietPlanTotals(plan: DietPlanLike, foods: DietFoodLookup): DietPlanTotals {
  const meals = (plan.meals ?? []).map(meal => computeMealTotals(meal, foods));
  return {
    format: deriveDietFormat(plan),
    meals,
    dayTypes: computeDayTotalsFromMeals(plan, meals),
    problems: meals.flatMap(meal => meal.problems.map(problem => ({ ...problem, mealId: meal.mealId }))),
    archivedFoodIds: [...new Set(meals.flatMap(meal => meal.archivedFoodIds))],
  };
}
