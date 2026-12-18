// apps/mobile/src/features/targets/model/manualTargetsForm.ts
// CP-N3.4 — Formulário do modo "Definir manualmente": kcal, P, C, G inteiros
// (as faixas do perfil — manualTargetsSchema do shared).
//   • kcal vazio com P, C e G → kcal calculado (4/4/9), mostrado como
//     "calculado" no campo (completePartialTargets — a MESMA conta da API);
//   • macro vazio → derivado pela API (gordura 30%, carbo o resto, proteína a
//     do BLENDi) — a tela mostra o valor derivado como "calculado";
//   • kcal × macros que não batem → só aviso (hasMacroCalorieMismatch, a mesma
//     tolerância do D12 e do FoodLog), nunca bloqueia.
// Puro: a tela só liga os campos.

import {
  completePartialTargets,
  hasMacroCalorieMismatch,
  manualTargetsSchema,
  type CompletedTargets,
  type ManualTargetsInput,
  type NutrientTotals,
} from '@blendi/shared';

import { parseStrictDecimal } from '../../../utils/numericInput.utils';

export type ManualTargetKey = keyof NutrientTotals;
export const MANUAL_TARGET_KEYS: readonly ManualTargetKey[] = ['calories', 'protein', 'carbs', 'fat'];

/** Metas manuais são inteiras (o schema do shared recusa decimal). */
const MANUAL_TARGET_DECIMALS = 0;

/** Texto que não é número inteiro. */
export const MANUAL_TARGETS_INVALID_MESSAGE = 'errors.validation.integer';

export type ManualTargetsTexts = Record<ManualTargetKey, string>;

export const EMPTY_MANUAL_TARGETS_TEXTS: ManualTargetsTexts = { calories: '', protein: '', carbs: '', fat: '' };

export type ManualTargetsFormResult =
  /** Válido. `completed` = os 4 valores que valem (derivados marcados), `mismatch` só avisa. */
  | { kind: 'ok'; input: ManualTargetsInput; completed: CompletedTargets | null; mismatch: boolean }
  /** Erros por campo (chave i18n ou JSON de faixa). */
  | { kind: 'invalid'; errors: Partial<Record<ManualTargetKey, string>> };

/** Metas manuais gravadas (GET /users/me/targets → manual) → textos dos campos. */
export function manualTargetsToTexts(
  manual: { calories: number | null; protein: number | null; carbs: number | null; fat: number | null } | null,
  format: (value: number) => string,
): ManualTargetsTexts {
  const text = (value: number | null | undefined) => (typeof value === 'number' ? format(value) : '');
  return {
    calories: text(manual?.calories),
    protein: text(manual?.protein),
    carbs: text(manual?.carbs),
    fat: text(manual?.fat),
  };
}

/**
 * Lê os campos. `fallbackProtein` = a proteína do BLENDi (a API completa a
 * proteína ausente com ela) — só para a prévia dos derivados.
 */
export function readManualTargetsForm(texts: ManualTargetsTexts, fallbackProtein: number): ManualTargetsFormResult {
  const errors: Partial<Record<ManualTargetKey, string>> = {};
  const values: Partial<Record<ManualTargetKey, number>> = {};
  for (const key of MANUAL_TARGET_KEYS) {
    const text = texts[key].trim();
    if (text.length === 0) continue;
    const parsed = parseStrictDecimal(text, MANUAL_TARGET_DECIMALS);
    if (parsed === null) errors[key] = MANUAL_TARGETS_INVALID_MESSAGE;
    else values[key] = parsed;
  }
  if (Object.keys(errors).length > 0) return { kind: 'invalid', errors };

  const parsed = manualTargetsSchema.safeParse(values);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as ManualTargetKey;
      if (!(key in errors)) errors[key] = issue.message;
    }
    return { kind: 'invalid', errors };
  }

  const completed = completePartialTargets(parsed.data, fallbackProtein);
  const allFilled = MANUAL_TARGET_KEYS.every(key => values[key] !== undefined);
  return {
    kind: 'ok',
    input: parsed.data,
    completed,
    // Só com os 4 informados (derivado sempre bate com a conta).
    mismatch: allFilled && completed !== null && hasMacroCalorieMismatch(completed),
  };
}

/** Os textos mudaram em relação ao gravado (mesma leitura numérica, ignora "0150" × "150"). */
export function manualTargetsChanged(texts: ManualTargetsTexts, saved: ManualTargetsTexts): boolean {
  return MANUAL_TARGET_KEYS.some(key => {
    const a = parseStrictDecimal(texts[key], MANUAL_TARGET_DECIMALS);
    const b = parseStrictDecimal(saved[key], MANUAL_TARGET_DECIMALS);
    return a !== b || (a === null && texts[key].trim() !== saved[key].trim());
  });
}
