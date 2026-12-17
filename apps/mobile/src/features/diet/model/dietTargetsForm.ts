// apps/mobile/src/features/diet/model/dietTargetsForm.ts
// CP-N3.2 (Tarefa 7, D12) — Formulário das metas declaradas da dieta:
// kcal, P, C, G — os 4 ou nenhum (o schema da API exige os 4; metas parciais
// ficam para o N3.4). Faixas = dietDeclaredTargetsSchema (as das metas do
// perfil). Aviso de kcal × macros (hasMacroCalorieMismatch) NÃO bloqueia.
// Puro: a tela só liga os campos.

import { dietDeclaredTargetsSchema, hasMacroCalorieMismatch, type NutrientTotals } from '@blendi/shared';

import { parseStrictDecimal } from '../../../utils/numericInput.utils';
import { NUTRIENT_KEYS, type NutrientKey } from './dietPlanView';

/** Mensagem do "falta preencher" (D12) — chave i18n. */
export const DIET_TARGETS_PARTIAL_MESSAGE = 'diet.targets.partialError';
/** Texto que não é número. */
export const DIET_TARGETS_INVALID_MESSAGE = 'diet.targets.invalidNumber';

export type DietTargetsTexts = Record<NutrientKey, string>;

export type DietTargetsFormResult =
  /** Tudo vazio: a dieta fica sem metas. */
  | { kind: 'none' }
  /** Os 4 válidos. `mismatch` = kcal não bate com os macros (só aviso). */
  | { kind: 'ok'; targets: NutrientTotals; mismatch: boolean }
  /** Erros por campo (chave i18n ou JSON de faixa). */
  | { kind: 'invalid'; errors: Partial<Record<NutrientKey, string>> };

/** Valor da meta → texto do campo (vazio sem meta). */
export function targetsToTexts(
  targets: NutrientTotals | null,
  format: (value: number) => string,
): DietTargetsTexts {
  return {
    calories: targets ? format(targets.calories) : '',
    protein: targets ? format(targets.protein) : '',
    carbs: targets ? format(targets.carbs) : '',
    fat: targets ? format(targets.fat) : '',
  };
}

/** Lê os 4 campos (vírgula ou ponto; `decimals` casas). */
export function readTargetsForm(texts: DietTargetsTexts, decimals: number): DietTargetsFormResult {
  const filled = NUTRIENT_KEYS.filter(key => texts[key].trim().length > 0);
  if (filled.length === 0) return { kind: 'none' };

  const errors: Partial<Record<NutrientKey, string>> = {};
  if (filled.length < NUTRIENT_KEYS.length) {
    for (const key of NUTRIENT_KEYS) if (!filled.includes(key)) errors[key] = DIET_TARGETS_PARTIAL_MESSAGE;
  }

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
  return { kind: 'ok', targets: parsed.data, mismatch: hasMacroCalorieMismatch(parsed.data) };
}
