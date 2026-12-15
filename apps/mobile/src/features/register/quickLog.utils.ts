// CP-N2.2 — Regras puras do registro rápido e da água (sem React).
// A validação final é a do servidor: createFoodLogSchema do shared.

import {
  HYDRATION_LOG_AMOUNT_MAX_ML,
  HYDRATION_LOG_AMOUNT_MIN_ML,
  NUTRIENT_LIMITS,
  createFoodLogSchema,
  hasMacroCalorieMismatch,
  type CreateFoodLogInput,
  type FoodLogResponse,
  type LocalDate,
  type MealSlot,
  type UpdateFoodLogInput,
} from '@blendi/shared';

import type { FieldError, ManualField } from '../diary/diaryEdit.utils';
import { parseStrictDecimal, parseStrictInteger } from '../../utils/numericInput.utils';
import { flOzToMl, mlToFlOz } from '../../utils/volumeUnits';

export interface QuickLogForm {
  name: string;
  protein: string;
  carbs: string;
  fat: string;
  calories: string;
  mealSlot: MealSlot;
}

const MACRO_FIELDS = ['protein', 'carbs', 'fat'] as const;
const NUMBER_FIELDS = [...MACRO_FIELDS, 'calories'] as const;
type NumberField = (typeof NUMBER_FIELDS)[number];

const LIMITS: Record<NumberField, number> = {
  protein: NUTRIENT_LIMITS.itemMacroGramsMax,
  carbs: NUTRIENT_LIMITS.itemMacroGramsMax,
  fat: NUTRIENT_LIMITS.itemMacroGramsMax,
  calories: NUTRIENT_LIMITS.itemCaloriesMax,
};

export function emptyQuickLogForm(mealSlot: MealSlot): QuickLogForm {
  return { name: '', protein: '', carbs: '', fat: '', calories: '', mealSlot };
}

/** Salvar só habilita com pelo menos um valor digitado (o nome sozinho não conta). */
export function hasAnyValue(form: QuickLogForm): boolean {
  return NUMBER_FIELDS.some(field => form[field].trim() !== '');
}

export interface QuickLogReading {
  values: Record<NumberField, number>;
  errors: Partial<Record<ManualField, FieldError>>;
  /** kcal feitas dos macros (campo de calorias vazio); null = a pessoa digitou. */
  calculatedCalories: number | null;
  /** kcal digitada fora da tolerância dos macros: só aviso, nunca bloqueia. */
  mismatch: boolean;
}

/** Lê o formulário a cada tecla: valores, erros, kcal calculada e aviso. */
export function readQuickLogForm(form: QuickLogForm): QuickLogReading {
  const values: Record<NumberField, number> = { protein: 0, carbs: 0, fat: 0, calories: 0 };
  const errors: QuickLogReading['errors'] = {};
  const fail = (field: NumberField) => {
    errors[field] = { key: 'diary.edit.invalidNumber', min: 0, max: LIMITS[field] };
  };

  for (const field of NUMBER_FIELDS) {
    if (form[field].trim() === '') continue;
    const parsed = parseStrictDecimal(form[field], 1);
    if (parsed === null || parsed > LIMITS[field]) fail(field);
    else values[field] = parsed;
  }

  const macrosAreValid = MACRO_FIELDS.every(field => !errors[field]);
  const hasMacro = MACRO_FIELDS.some(field => form[field].trim() !== '');
  let calculatedCalories: number | null = null;
  if (form.calories.trim() === '' && hasMacro && macrosAreValid) {
    // Inteiro: o valor mostrado ("Calculado pelos macros") é o enviado.
    calculatedCalories = Math.round(values.protein * 4 + values.carbs * 4 + values.fat * 9);
    values.calories = calculatedCalories;
    if (calculatedCalories > LIMITS.calories) fail('calories');
  }

  const name = form.name.trim();
  if (name.length > NUTRIENT_LIMITS.itemNameMaxLength) {
    errors.name = { key: 'errors.validation.too_long', max: NUTRIENT_LIMITS.itemNameMaxLength };
  }

  const mismatch =
    calculatedCalories === null
    && form.calories.trim() !== ''
    && Object.keys(errors).length === 0
    && hasMacroCalorieMismatch(values);

  return { values, errors, calculatedCalories, mismatch };
}

export function buildQuickLogInput(
  form: QuickLogForm,
  ids: { clientRequestId: string; localDate: LocalDate },
  defaultName: string,
): CreateFoodLogInput | null {
  const { values, errors } = readQuickLogForm(form);
  if (!hasAnyValue(form) || Object.keys(errors).length > 0) return null;
  const parsed = createFoodLogSchema.safeParse({
    localDate: ids.localDate,
    mealSlot: form.mealSlot,
    clientRequestId: ids.clientRequestId,
    items: [{ name: form.name.trim() || defaultName, ...values }],
  });
  return parsed.success ? parsed.data : null;
}

/**
 * A primeira tentativa pode ter sido gravada sem a resposta chegar (timeout).
 * Se a pessoa corrigiu algo antes de tentar de novo, o servidor devolve o
 * registro ANTIGO (mesmo clientRequestId). Aqui sai a correção a enviar por
 * PATCH; null = o que foi gravado é o que está na tela.
 */
export function correctionForSavedLog(saved: FoodLogResponse, input: CreateFoodLogInput): UpdateFoodLogInput | null {
  const correction: UpdateFoodLogInput = {};
  if (saved.mealSlot !== input.mealSlot) correction.mealSlot = input.mealSlot;
  const savedItem = saved.items[0];
  const wanted = input.items[0];
  const sameItem =
    savedItem !== undefined
    && wanted !== undefined
    && savedItem.name === wanted.name
    && NUMBER_FIELDS.every(field => Math.abs(savedItem[field] - wanted[field]) < 0.05);
  if (!sameItem) correction.items = input.items;
  return Object.keys(correction).length === 0 ? null : correction;
}

// ─── Água ────────────────────────────────────────────────────────────────────

export type VolumeUnit = 'ml' | 'fl oz';

/** Faixa aceita na unidade da conta (a do servidor é em ml). */
export function waterAmountRange(unit: VolumeUnit): { min: number; max: number } {
  if (unit === 'ml') return { min: HYDRATION_LOG_AMOUNT_MIN_ML, max: HYDRATION_LOG_AMOUNT_MAX_ML };
  return {
    min: Math.max(0.1, Math.ceil(mlToFlOz(HYDRATION_LOG_AMOUNT_MIN_ML) * 10) / 10),
    max: Math.floor(mlToFlOz(HYDRATION_LOG_AMOUNT_MAX_ML) * 10) / 10,
  };
}

/** Quantidade digitada → ml inteiro (o que a API grava). null = inválida. */
export function readWaterAmountMl(text: string, unit: VolumeUnit): number | null {
  const typed = unit === 'ml' ? parseStrictInteger(text) : parseStrictDecimal(text, 1);
  const { min, max } = waterAmountRange(unit);
  if (typed === null || typed < min || typed > max) return null;
  return unit === 'ml' ? typed : Math.round(flOzToMl(typed));
}
