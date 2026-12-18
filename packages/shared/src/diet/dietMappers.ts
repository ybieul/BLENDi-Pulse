// packages/shared/src/diet/dietMappers.ts
// CP-N3.2 (risco B3) — Resposta da API → corpo de entrada, sem perder nada.
// Os formatos de resposta e de entrada NÃO batem (null na resposta ×
// "ausente" na entrada, objetos strict, totais calculados que a entrada
// recusa): mandar a resposta de volta dá 400. Estas funções puras são o
// ÚNICO caminho resposta → PUT/PATCH/POST no app:
// • null → campo ausente;
// • opção vazia → sem items e sem totals (nunca items: []);
// • nunca manda total CALCULADO: só os totais INFORMADOS (declaredTotals);
// • preserva author, source, mealSlot, time, dayTypeIds e todos os ids
//   (tipo de dia, refeição, opção, item, porção — servingId);
// • não manda baseRevision (quem salva decide: decisão D11).
// Teste de propriedade em dietMappers.cpN32.test.ts:
// putDietPlanSchema.safeParse(dietPlanResponseToInput(resp)).success.
//
// Também aqui: o "lookup híbrido" dos totais ao vivo (risco B1). O GET da
// dieta não traz os alimentos, então o item que a pessoa NÃO mexeu vira um
// alimento sintético por unidade com os nutrients do servidor — e a MESMA
// computeDietPlanTotals dá exatamente os números do servidor.

import type { NutrientTotals } from '../schemas/nutrition';
import type {
  CreateSavedMealInput,
  DietItemInput,
  DietItemResponse,
  DietPlanResponse,
  PutDietPlanInput,
  SavedMealItemInput,
  SavedMealResponse,
  UpdateUserFoodInput,
  UserFoodResponse,
  UserFoodServingInput,
  DietDeclaredTargetsInput,
} from '../schemas/diet';
import type { DietFood, DietFoodLookup, DietItemLike, DietPlanLike } from './dietMath';
import { completePartialTargets } from '../targets/targetRules';

type DietOptionInput = NonNullable<PutDietPlanInput['meals']>[number]['options'][number];
type DietMealInput = NonNullable<PutDietPlanInput['meals']>[number];

/** Só os quatro campos (a resposta pode trazer outros no futuro). */
function pickTotals(value: NutrientTotals): NutrientTotals {
  return { calories: value.calories, protein: value.protein, carbs: value.carbs, fat: value.fat };
}

/**
 * Item da resposta → item de refeição salva (sem id). Item com alimento
 * mantém userFoodId, quantidade, unidade e servingId (null → ausente); o que
 * o servidor calculou (food, nutrients, resolvedGrams/Ml, unresolved) não vai.
 */
export function dietItemResponseToSavedMealItem(item: DietItemResponse): SavedMealItemInput {
  if (item.kind === 'total') {
    return { kind: 'total', name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
  }
  return {
    kind: 'food',
    userFoodId: item.userFoodId,
    quantity: item.quantity,
    unit: item.unit,
    ...(item.servingId !== null && { servingId: item.servingId }),
  };
}

/**
 * Item da resposta da dieta → item de entrada (com id). Na dieta o id é
 * sempre gravado (obrigatório no modelo); se vier null, sai '' e o schema
 * aponta o campo — o mapeador nunca inventa id.
 */
export function dietItemResponseToInput(item: DietItemResponse): DietItemInput {
  return { id: item.id ?? '', ...dietItemResponseToSavedMealItem(item) } as DietItemInput;
}

/** Opção: itens OU totais informados OU vazia (nem items nem totals). */
function optionToInput(option: DietPlanResponse['meals'][number]['options'][number]): DietOptionInput {
  const items = option.items ?? [];
  if (items.length > 0) return { id: option.id, label: option.label, items: items.map(dietItemResponseToInput) };
  if (option.declaredTotals) return { id: option.id, label: option.label, totals: pickTotals(option.declaredTotals) };
  return { id: option.id, label: option.label };
}

function mealToInput(meal: DietPlanResponse['meals'][number]): DietMealInput {
  return {
    id: meal.id,
    name: meal.name,
    ...(meal.time !== null && { time: meal.time }),
    ...(meal.mealSlot !== null && { mealSlot: meal.mealSlot }),
    dayTypeIds: [...meal.dayTypeIds],
    referenceOptionId: meal.referenceOptionId,
    options: meal.options.map(optionToInput),
  };
}

/**
 * GET/PUT /diet-plan (resposta) → corpo do PUT /diet-plan, sem baseRevision.
 * effectiveWeekdays, totals, dayTotals, unresolvedItems, format, version e
 * datas são do servidor e não vão.
 */
export function dietPlanResponseToInput(plan: DietPlanResponse): PutDietPlanInput {
  return {
    author: plan.author,
    source: plan.source,
    ...(plan.declaredTargets !== null && { declaredTargets: pickTotals(plan.declaredTargets) }),
    dayTypes: plan.dayTypes.map(type => ({
      id: type.id,
      name: type.name,
      weekdays: [...type.weekdays],
      ...(type.declaredTargets !== null && { declaredTargets: pickTotals(type.declaredTargets) }),
    })),
    meals: plan.meals.map(mealToInput),
  };
}

/**
 * Resposta de refeição salva → corpo do POST (duplicar) ou do PATCH (editar)
 * /saved-meals. Itens sem id (o schema da refeição salva é strict, sem id);
 * mealSlot null → ausente (no PATCH, para APAGAR o mealSlot mande null).
 */
export function savedMealResponseToInput(meal: SavedMealResponse): CreateSavedMealInput {
  return {
    name: meal.name,
    ...(meal.mealSlot !== null && { mealSlot: meal.mealSlot }),
    items: meal.items.map(dietItemResponseToSavedMealItem),
  };
}

/** Todos os campos editáveis de um alimento, no formato de entrada. */
export type UserFoodEditableInput = UpdateUserFoodInput;

function servingToInput(serving: UserFoodResponse['servings'][number]): UserFoodServingInput {
  return {
    id: serving.id,
    label: serving.label,
    ...(serving.grams !== null && { grams: serving.grams }),
    ...(serving.ml !== null && { ml: serving.ml }),
  };
}

/**
 * Resposta de Meus alimentos → TODOS os campos editáveis no formato do PATCH
 * (o formulário parte daqui). Sem base e origin (o PATCH não muda — strict),
 * sem id/datas/aiSuggested; null → ausente; porção com grams OU ml.
 */
export function userFoodResponseToInput(food: UserFoodResponse): UserFoodEditableInput {
  return {
    name: food.name,
    ...(food.brand !== null && { brand: food.brand }),
    calories: food.calories,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    ...(food.unitWeightGrams !== null && { unitWeightGrams: food.unitWeightGrams }),
    ...(food.densityGPerMl !== null && { densityGPerMl: food.densityGPerMl }),
    servings: food.servings.map(servingToInput),
    ...(food.state !== null && { state: food.state }),
  };
}

const NULLABLE_USER_FOOD_FIELDS = ['brand', 'unitWeightGrams', 'densityGPerMl', 'state'] as const;
const NUMBER_USER_FOOD_FIELDS = ['calories', 'protein', 'carbs', 'fat'] as const;

function isAbsent(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function sameServings(a: ReadonlyArray<UserFoodServingInput>, b: ReadonlyArray<UserFoodServingInput>): boolean {
  if (a.length !== b.length) return false;
  return a.every((serving, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      serving.id === other.id &&
      serving.label === other.label &&
      (serving.grams ?? null) === (other.grams ?? null) &&
      (serving.ml ?? null) === (other.ml ?? null)
    );
  });
}

/**
 * Corpo do PATCH /user-foods/:id com SÓ o que mudou entre o alimento como
 * veio do servidor e o formulário (`edited`, no formato de
 * userFoodResponseToInput). Campo opcional que existia e ficou vazio
 * (ausente, null ou '') → null (apaga). Nada mudou → null (não chame a API).
 */
export function buildUserFoodPatch(original: UserFoodResponse, edited: UserFoodEditableInput): UpdateUserFoodInput | null {
  const before = userFoodResponseToInput(original);
  const patch: Record<string, unknown> = {};
  if (edited.name !== undefined && edited.name !== before.name) patch.name = edited.name;
  for (const key of NUMBER_USER_FOOD_FIELDS) {
    if (edited[key] !== undefined && edited[key] !== before[key]) patch[key] = edited[key];
  }
  for (const key of NULLABLE_USER_FOOD_FIELDS) {
    const was = before[key];
    const now = edited[key];
    if (isAbsent(now)) {
      if (!isAbsent(was)) patch[key] = null;
    } else if (now !== was) {
      patch[key] = now;
    }
  }
  if (edited.servings !== undefined && !sameServings(edited.servings, before.servings ?? [])) {
    patch.servings = edited.servings;
  }
  return Object.keys(patch).length > 0 ? (patch as UpdateUserFoodInput) : null;
}

// ─── Lookup híbrido dos totais ao vivo (risco B1) ────────────────────────────

/** Prefixo das chaves de alimento sintético (nunca colide com um ObjectId). */
export const DIET_SYNTHETIC_FOOD_PREFIX = 'synthetic:';

export interface HybridDietTotalsInput {
  /** O rascunho com os itens NÃO mexidos apontando para o alimento sintético. */
  plan: DietPlanLike;
  /** Alimentos sintéticos + os carregados (loadedFoods). */
  foods: Map<string, DietFood>;
  /** Chave sintética → userFoodId real (para traduzir archivedFoodIds/problems). */
  syntheticFoodIds: Map<string, string>;
}

function itemKey(mealId: string, optionId: string, itemId: string): string {
  return `${mealId}/${optionId}/${itemId}`;
}

type DietFoodItemResponse = Extract<DietItemResponse, { kind: 'food' }>;

/**
 * Prepara o rascunho para computeDietPlanTotals (a MESMA conta da API):
 * • item com alimento que veio do servidor e NÃO mudou (mesmos refeição,
 *   opção e id; mesmos userFoodId, quantidade, unidade e porção) e que deu
 *   conta lá → alimento sintético por unidade com os nutrients do servidor,
 *   avaliado como 1 unidade. roundNutrient de um valor já arredondado é o
 *   próprio valor: o total sai IGUAL ao do servidor;
 * • item novo ou mexido → o alimento real de `loadedFoods` (GET
 *   /user-foods/:id ou o FoodPicker). Sem ele, o item sai 'food_missing'
 *   (a tela mostra "carregando"/o motivo);
 * • item que o servidor devolveu com `unresolved` não vira sintético: use o
 *   motivo de response.unresolvedItems enquanto o alimento não for carregado.
 * Itens "só total" e opções com totais informados não precisam de alimento.
 * `response` null (dieta nova) → só loadedFoods. Nunca lança.
 */
export function buildHybridDietTotalsInput(
  draft: PutDietPlanInput,
  response: DietPlanResponse | null,
  loadedFoods: DietFoodLookup,
  /**
   * CP-N3.4 — proteína usada para completar metas declaradas PARCIAIS (a meta
   * do BLENDi, como faz a API). Sem ela, a proteína ausente fica 0 e o carbo
   * absorve o resto (só a prévia do rascunho; o salvo vem do servidor).
   */
  fallbackProtein = 0
): HybridDietTotalsInput {
  const completeDeclared = (value: DietDeclaredTargetsInput | null | undefined): NutrientTotals | null => {
    if (!value) return null;
    const completed = completePartialTargets(value, fallbackProtein);
    return completed ? { calories: completed.calories, protein: completed.protein, carbs: completed.carbs, fat: completed.fat } : null;
  };
  const serverItems = new Map<string, DietFoodItemResponse>();
  for (const meal of response?.meals ?? []) {
    for (const option of meal.options) {
      for (const item of option.items ?? []) {
        if (item.kind === 'food' && item.id !== null) serverItems.set(itemKey(meal.id, option.id, item.id), item);
      }
    }
  }

  const foods = new Map<string, DietFood>(loadedFoods);
  const syntheticFoodIds = new Map<string, string>();

  const toLike = (mealId: string, optionId: string, item: DietItemInput): DietItemLike => {
    if (item.kind === 'total') return item;
    const key = itemKey(mealId, optionId, item.id);
    const server = serverItems.get(key);
    const untouched =
      server !== undefined &&
      server.unresolved === null &&
      server.nutrients !== null &&
      server.userFoodId === item.userFoodId &&
      server.quantity === item.quantity &&
      server.unit === item.unit &&
      server.servingId === (item.servingId ?? null);
    if (!untouched || !server?.nutrients) return item;
    const syntheticId = `${DIET_SYNTHETIC_FOOD_PREFIX}${key}`;
    foods.set(syntheticId, {
      base: 'per_unit',
      ...pickTotals(server.nutrients),
      // Só a presença importa (isArchived): marca o item como de alimento arquivado.
      archivedAt: server.food?.archived ? (response?.updatedAt ?? null) : null,
    });
    syntheticFoodIds.set(syntheticId, item.userFoodId);
    return { kind: 'food', id: item.id, userFoodId: syntheticId, quantity: 1, unit: 'unit' };
  };

  const plan: DietPlanLike = {
    declaredTargets: completeDeclared(draft.declaredTargets),
    dayTypes: draft.dayTypes.map(type => ({
      id: type.id,
      weekdays: type.weekdays ?? [],
      declaredTargets: completeDeclared(type.declaredTargets),
    })),
    meals: (draft.meals ?? []).map(meal => ({
      id: meal.id,
      dayTypeIds: meal.dayTypeIds ?? [],
      referenceOptionId: meal.referenceOptionId,
      options: meal.options.map(option => ({
        id: option.id,
        items: option.items?.map(item => toLike(meal.id, option.id, item)) ?? null,
        totals: option.totals ?? null,
      })),
    })),
  };
  return { plan, foods, syntheticFoodIds };
}
