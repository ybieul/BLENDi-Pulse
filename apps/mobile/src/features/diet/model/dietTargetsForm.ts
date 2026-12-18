// apps/mobile/src/features/diet/model/dietTargetsForm.ts
// CP-N3.2 (Tarefa 7, D12) — Formulário das metas declaradas da dieta.
// CP-N3.4 — metas PARCIAIS: só as kcal são obrigatórias; P, C e G são
// opcionais. O que ficar vazio é derivado (completePartialTargets do shared —
// a MESMA conta da API: gordura 30% das kcal, carbo o resto, proteína a do
// perfil) e a tela mostra o derivado como "calculado". Faixas =
// dietDeclaredTargetsSchema (as das metas do perfil). Aviso de kcal × macros
// (hasMacroCalorieMismatch) só com os 4 informados e NÃO bloqueia.
// Puro: a tela só liga os campos.

import {
  completePartialTargets,
  dietDeclaredTargetsSchema,
  hasMacroCalorieMismatch,
  type CompletedTargets,
  type DietDeclaredTargetsInput,
} from '@blendi/shared';

import { parseStrictDecimal } from '../../../utils/numericInput.utils';
import { NUTRIENT_KEYS, type NutrientKey } from './dietPlanView';

/** Macros sem kcal: as kcal são a única meta obrigatória — chave i18n. */
export const DIET_TARGETS_CALORIES_REQUIRED_MESSAGE = 'diet.targets.caloriesRequired';
/** Texto que não é número. */
export const DIET_TARGETS_INVALID_MESSAGE = 'diet.targets.invalidNumber';

export type DietTargetsTexts = Record<NutrientKey, string>;

export type DietTargetsFormResult =
  /** Tudo vazio: a dieta fica sem metas. */
  | { kind: 'none' }
  /**
   * Válido. `targets` = só o que foi informado (vai no PUT); `completed` = os
   * 4 valores com os derivados marcados (prévia); `mismatch` = kcal não bate
   * com os macros (só aviso, só com os 4 informados).
   */
  | { kind: 'ok'; targets: DietDeclaredTargetsInput; completed: CompletedTargets | null; mismatch: boolean }
  /** Erros por campo (chave i18n ou JSON de faixa). */
  | { kind: 'invalid'; errors: Partial<Record<NutrientKey, string>> };

/** Valor da meta → texto do campo (vazio sem meta ou sem o nutriente). */
export function targetsToTexts(
  targets: DietDeclaredTargetsInput | null,
  format: (value: number) => string,
): DietTargetsTexts {
  const text = (value: number | undefined) => (value === undefined ? '' : format(value));
  return {
    calories: targets ? format(targets.calories) : '',
    protein: text(targets?.protein),
    carbs: text(targets?.carbs),
    fat: text(targets?.fat),
  };
}

/**
 * Lê os campos (vírgula ou ponto; `decimals` casas). `fallbackProtein` = a
 * proteína do perfil (completa a proteína ausente na prévia, como a API).
 */
export function readTargetsForm(texts: DietTargetsTexts, decimals: number, fallbackProtein = 0): DietTargetsFormResult {
  const filled = NUTRIENT_KEYS.filter(key => texts[key].trim().length > 0);
  if (filled.length === 0) return { kind: 'none' };

  const errors: Partial<Record<NutrientKey, string>> = {};
  if (!filled.includes('calories')) errors.calories = DIET_TARGETS_CALORIES_REQUIRED_MESSAGE;

  const values: Partial<Record<NutrientKey, number>> = {};
  for (const key of filled) {
    const parsed = parseStrictDecimal(texts[key], decimals);
    if (parsed === null) errors[key] = DIET_TARGETS_INVALID_MESSAGE;
    else values[key] = parsed;
  }
  if (Object.keys(errors).length > 0) return { kind: 'invalid', errors };

  const parsed = dietDeclaredTargetsSchema.safeParse(values);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as NutrientKey;
      if (!(key in errors)) errors[key] = issue.message;
    }
    return { kind: 'invalid', errors };
  }

  const targets = parsed.data;
  const completed = completePartialTargets(targets, fallbackProtein);
  const allInformed = filled.length === NUTRIENT_KEYS.length;
  return { kind: 'ok', targets, completed, mismatch: allInformed && completed !== null && hasMacroCalorieMismatch(completed) };
}
