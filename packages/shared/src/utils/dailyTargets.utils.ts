// packages/shared/src/utils/dailyTargets.utils.ts
// CP-N1.3 — Função ÚNICA das metas diárias (calorias, proteína, carboidrato,
// gordura e água). Toda resposta da API que devolve meta passa por aqui, para
// o app ver a mesma meta em qualquer tela (antes: carbo 200 inventado em 8
// respostas e no default do User, água 2500 repetida em 5 lugares).
//
// Regras (decisão do Gabriel, 08/12):
// • gordura ausente = 30% das kcal ÷ 9 (a mesma fórmula de sempre);
// • carboidrato ausente = o que sobra das kcal: (kcal − proteína×4 −
//   gordura×9) ÷ 4, nunca negativo, dentro de DAILY_CARB_TARGET_MIN/MAX. Usa
//   a gordura FINAL (salva ou derivada), por isso é resolvida antes;
// • água ausente = DEFAULT_DAILY_HYDRATION_TARGET_ML;
// • valor salvo nunca é trocado.

import { KCAL_PER_GRAM_CARBS, KCAL_PER_GRAM_FAT, KCAL_PER_GRAM_PROTEIN } from '../diet/dietConstants';
import { DAILY_CARB_TARGET_MAX, DAILY_CARB_TARGET_MIN } from '../schemas/user';

/** Meta de água padrão (ml). A ÚNICA fonte do número na API e no app. */
export const DEFAULT_DAILY_HYDRATION_TARGET_ML = 2500;

/**
 * CP-N3.4 (decisão 11) — fração das kcal que vira gordura quando a meta de
 * gordura não foi informada (30%). Fonte única; o teste-guarda fixa o valor.
 */
export const DEFAULT_FAT_CALORIE_SHARE = 0.3;

/** Gordura (g) a partir das kcal: 30% das calorias ÷ 9 kcal/g. */
export function deriveFatTarget(dailyCalorieTarget: number): number {
  return Math.round((dailyCalorieTarget * DEFAULT_FAT_CALORIE_SHARE) / KCAL_PER_GRAM_FAT);
}

/** Carboidrato (g) = o que sobra das kcal depois de proteína e gordura, nunca negativo. */
export function deriveCarbTarget(dailyCalorieTarget: number, protein: number, fat: number): number {
  const remainder = Math.round(
    (dailyCalorieTarget - protein * KCAL_PER_GRAM_PROTEIN - fat * KCAL_PER_GRAM_FAT) / KCAL_PER_GRAM_CARBS
  );
  // Math.max também tira o -0 de um resto que arredonda para zero.
  return Math.min(Math.max(remainder, DAILY_CARB_TARGET_MIN, 0), DAILY_CARB_TARGET_MAX);
}

export interface DailyTargetsInput {
  dailyCalorieTarget: number;
  dailyProteinTarget: number;
  dailyCarbTarget?: number | null;
  dailyFatTarget?: number | null;
  dailyHydrationTarget?: number | null;
}

export interface ResolvedDailyTargets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  hydrationMl: number;
  /** true onde o valor NÃO estava salvo e foi derivado aqui. */
  derived: { carbs: boolean; fat: boolean; hydration: boolean };
}

const isStoredNumber = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Metas sempre preenchidas: as salvas ficam como estão; as ausentes são derivadas. */
export function resolveDailyTargets(input: DailyTargetsInput): ResolvedDailyTargets {
  const calories = input.dailyCalorieTarget;
  const protein = input.dailyProteinTarget;

  const hasFat = isStoredNumber(input.dailyFatTarget);
  const fat = hasFat ? (input.dailyFatTarget as number) : deriveFatTarget(calories);

  const hasCarbs = isStoredNumber(input.dailyCarbTarget);
  const carbs = hasCarbs ? (input.dailyCarbTarget as number) : deriveCarbTarget(calories, protein, fat);

  const hasHydration = isStoredNumber(input.dailyHydrationTarget);
  const hydrationMl = hasHydration ? (input.dailyHydrationTarget as number) : DEFAULT_DAILY_HYDRATION_TARGET_ML;

  return {
    calories,
    protein,
    carbs,
    fat,
    hydrationMl,
    derived: { carbs: !hasCarbs, fat: !hasFat, hydration: !hasHydration },
  };
}
