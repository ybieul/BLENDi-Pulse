// CP-N2.1 — Monta o PATCH /food-logs/:id a partir do formulário de edição,
// com a MESMA validação do servidor (updateFoodLogSchema do shared).
//
// Manual com UM item: nome, kcal, P, C, G, refeição e dia (dentro da
// janela). Manual com vários itens: só refeição e dia (os itens ficam como
// estão — editar item a item é de um bloco futuro). Blend: só refeição e
// porção (o servidor refaz os macros).

import {
  BLEND_PORTION_FRACTIONS,
  NUTRIENT_LIMITS,
  hasMacroCalorieMismatch,
  isBlendPortionFraction,
  roundNutrient,
  updateFoodLogSchema,
  type BlendPortionFraction,
  type FoodLogResponse,
  type LocalDate,
  type MealSlot,
  type UpdateFoodLogInput,
} from '@blendi/shared';

import { parseStrictDecimal } from '../../utils/numericInput.utils';

export type ManualField = 'name' | 'calories' | 'protein' | 'carbs' | 'fat';

export interface ManualEditForm {
  name: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  mealSlot: MealSlot;
  localDate: LocalDate;
}

export type FieldError =
  | { key: 'diary.edit.invalidNumber'; min: number; max: number }
  | { key: 'errors.validation.required' }
  | { key: 'errors.validation.too_long'; max: number };

export type ManualPatchResult =
  | { ok: true; input: UpdateFoodLogInput | null; mismatch: boolean }
  | { ok: false; errors: Partial<Record<ManualField, FieldError>> };

const NUMBER_LIMITS: Record<Exclude<ManualField, 'name'>, number> = {
  calories: NUTRIENT_LIMITS.itemCaloriesMax,
  protein: NUTRIENT_LIMITS.itemMacroGramsMax,
  carbs: NUTRIENT_LIMITS.itemMacroGramsMax,
  fat: NUTRIENT_LIMITS.itemMacroGramsMax,
};

/** Só um item pode ter nome e valores editados aqui. */
export function canEditItems(log: FoodLogResponse): boolean {
  return log.source === 'manual' && log.items.length === 1;
}

/** Valor do registro como texto do campo (sem separador de milhar; vírgula no pt-BR). */
export function toFieldText(value: number, decimalSeparator: ',' | '.'): string {
  const rounded = Math.round(value * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return decimalSeparator === ',' ? text.replace('.', ',') : text;
}

export function initialManualForm(log: FoodLogResponse, decimalSeparator: ',' | '.'): ManualEditForm {
  const item = log.items[0];
  return {
    name: item?.name ?? '',
    calories: toFieldText(item?.calories ?? 0, decimalSeparator),
    protein: toFieldText(item?.protein ?? 0, decimalSeparator),
    carbs: toFieldText(item?.carbs ?? 0, decimalSeparator),
    fat: toFieldText(item?.fat ?? 0, decimalSeparator),
    mealSlot: log.mealSlot,
    localDate: log.localDate,
  };
}

function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.05;
}

/**
 * Valida e monta o PATCH com só o que mudou. `input: null` = nada mudou.
 * `mismatch` = kcal × macros fora da tolerância (só aviso; salva mesmo assim).
 */
export function buildManualPatch(log: FoodLogResponse, form: ManualEditForm): ManualPatchResult {
  const errors: Partial<Record<ManualField, FieldError>> = {};
  const input: UpdateFoodLogInput = {};

  if (form.mealSlot !== log.mealSlot) input.mealSlot = form.mealSlot;
  if (form.localDate !== log.localDate) input.localDate = form.localDate;

  let mismatch = false;
  if (canEditItems(log)) {
    const original = log.items[0];
    const numbers = {} as Record<Exclude<ManualField, 'name'>, number>;
    for (const field of Object.keys(NUMBER_LIMITS) as Array<Exclude<ManualField, 'name'>>) {
      const parsed = parseStrictDecimal(form[field], 1);
      if (parsed === null || parsed > NUMBER_LIMITS[field]) {
        errors[field] = { key: 'diary.edit.invalidNumber', min: 0, max: NUMBER_LIMITS[field] };
      } else {
        numbers[field] = parsed;
      }
    }
    const name = form.name.trim();
    if (name.length < NUTRIENT_LIMITS.itemNameMinLength) errors.name = { key: 'errors.validation.required' };
    else if (name.length > NUTRIENT_LIMITS.itemNameMaxLength) {
      errors.name = { key: 'errors.validation.too_long', max: NUTRIENT_LIMITS.itemNameMaxLength };
    }
    if (Object.keys(errors).length > 0) return { ok: false, errors };

    mismatch = hasMacroCalorieMismatch(numbers);
    const changed =
      name !== original.name
      || !sameNumber(numbers.calories, original.calories)
      || !sameNumber(numbers.protein, original.protein)
      || !sameNumber(numbers.carbs, original.carbs)
      || !sameNumber(numbers.fat, original.fat);
    if (changed) {
      // items substitui a lista inteira: mantém o que o formulário não mostra
      // (quantidade, unidade, ids reservados) e troca nome e valores.
      input.items = [
        {
          name,
          calories: numbers.calories,
          protein: numbers.protein,
          carbs: numbers.carbs,
          fat: numbers.fat,
          ...(original.quantity !== undefined ? { quantity: original.quantity } : {}),
          ...(original.unit !== undefined ? { unit: original.unit } : {}),
          ...(original.resolvedGrams !== undefined ? { resolvedGrams: original.resolvedGrams } : {}),
          ...(original.resolvedMl !== undefined ? { resolvedMl: original.resolvedMl } : {}),
          ...(original.userFoodId !== undefined ? { userFoodId: original.userFoodId } : {}),
          ...(original.dietMealId !== undefined ? { dietMealId: original.dietMealId } : {}),
          ...(original.dietOptionId !== undefined ? { dietOptionId: original.dietOptionId } : {}),
        },
      ];
    }
  }

  if (Object.keys(input).length === 0) return { ok: true, input: null, mismatch };

  // A mesma régua do servidor: se o shared recusa, o servidor também recusaria.
  const parsed = updateFoodLogSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: { name: { key: 'errors.validation.required' } } };
  }
  return { ok: true, input, mismatch };
}

// ─── Blend ───────────────────────────────────────────────────────────────────

export const PORTION_OPTIONS: ReadonlyArray<BlendPortionFraction> = BLEND_PORTION_FRACTIONS;

/**
 * Porção atual do blend: o servidor grava o item com quantity = fração e
 * unit 'serving' (buildBlendFoodLogFields). Registro antigo tem a fração
 * arredondada a 1 casa (0,25 → 0,3; 0,75 → 0,8) e também é reconhecido.
 * Fora disso, 1 (receita toda).
 */
export function currentBlendPortion(log: FoodLogResponse): BlendPortionFraction {
  const item = log.items[0];
  if (item?.unit !== 'serving') return 1;
  if (isBlendPortionFraction(item.quantity)) return item.quantity;
  return PORTION_OPTIONS.find(fraction => roundNutrient(fraction) === item.quantity) ?? 1;
}

/** PATCH do blend com só o que mudou (refeição e/ou porção). null = nada mudou. */
export function buildBlendPatch(
  log: FoodLogResponse,
  next: { mealSlot: MealSlot; portionFraction: BlendPortionFraction },
): UpdateFoodLogInput | null {
  const input: UpdateFoodLogInput = {};
  if (next.mealSlot !== log.mealSlot) input.mealSlot = next.mealSlot;
  if (next.portionFraction !== currentBlendPortion(log)) input.portionFraction = next.portionFraction;
  return Object.keys(input).length === 0 ? null : input;
}
