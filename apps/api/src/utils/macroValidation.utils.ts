// apps/api/src/utils/macroValidation.utils.ts
// Camada 3 do refinamento de qualidade do Pulse AI: verifica se as calorias
// declaradas pela IA batem com as calorias derivadas matematicamente dos
// macros (protein x4 + carbs x4 + fat x9). Nunca bloqueia o usuário — apenas
// sinaliza a inconsistência para o handler decidir se vale um retry.

import { ALCOHOL_KCAL_PER_GRAM, MACRO_CALORIE_TOLERANCE_PERCENT, type PulseAiRecipe } from '@blendi/shared';

// Tolerância deliberadamente mais folgada que a checagem de 10% pedida ao
// modelo no prompt (ver promptBuilder.service.ts) — esta é a rede de
// segurança no backend, não a autoavaliação do modelo. CP-N1.1: o valor mora
// no shared (o macroMismatch do contador de calorias usa o mesmo).
export { MACRO_CALORIE_TOLERANCE_PERCENT };

export interface MacroConsistencyDiscrepancy {
  declaredCalories: number;
  derivedCalories: number;
  differencePercent: number;
}

export type MacroConsistencyResult =
  | { macrosValidated: true }
  | { macrosValidated: false; discrepancy: MacroConsistencyDiscrepancy };

function getCalorieDifferencePercent(declaredCalories: number, derivedCalories: number): number {
  const referenceCalories = Math.max(declaredCalories, derivedCalories);

  if (referenceCalories <= 0) {
    return 0;
  }

  return (Math.abs(declaredCalories - derivedCalories) / referenceCalories) * 100;
}

// CP-B5: o álcool (7 kcal/g) não é proteína, carboidrato nem gordura. Sem o
// campo alcoholGrams, a conta é a mesma de antes.
function alcoholGramsOf(recipe: Pick<PulseAiRecipe, 'alcoholGrams'>): number {
  const grams = recipe.alcoholGrams;
  return typeof grams === 'number' && Number.isFinite(grams) && grams > 0 ? grams : 0;
}

export function validateMacroConsistency(
  recipe: Pick<PulseAiRecipe, 'macros' | 'alcoholGrams'>
): MacroConsistencyResult {
  const { protein, carbs, fat, calories } = recipe.macros;
  const derivedCalories =
    protein * 4 + carbs * 4 + fat * 9 + alcoholGramsOf(recipe) * ALCOHOL_KCAL_PER_GRAM;
  const differencePercent = getCalorieDifferencePercent(calories, derivedCalories);

  if (differencePercent <= MACRO_CALORIE_TOLERANCE_PERCENT) {
    return { macrosValidated: true };
  }

  return {
    macrosValidated: false,
    discrepancy: {
      declaredCalories: calories,
      derivedCalories: Math.round(derivedCalories),
      differencePercent: Math.round(differencePercent * 100) / 100,
    },
  };
}

export function buildMacroInconsistencyRetryMessage(
  recipe: Pick<PulseAiRecipe, 'macros' | 'alcoholGrams'>,
  discrepancy: MacroConsistencyDiscrepancy
): string {
  const { protein, carbs, fat } = recipe.macros;
  const alcoholGrams = alcoholGramsOf(recipe);
  const alcoholTerm = alcoholGrams > 0 ? ` + alcohol (${alcoholGrams}g x ${ALCOHOL_KCAL_PER_GRAM})` : '';

  return [
    'Your previous response had inconsistent macros.',
    `You declared ${discrepancy.declaredCalories} kcal, but protein (${protein}g x 4) + carbs (${carbs}g x 4) + fat (${fat}g x 9)${alcoholTerm} = ${discrepancy.derivedCalories} kcal, a ${discrepancy.differencePercent}% difference.`,
    'Recalculate the macros and total calories using the exact ingredient quantities you listed, then return the corrected JSON.',
  ].join(' ');
}
