// packages/shared/src/diet/dietFixtures.ts
// CP-N3.1 — A MAIOR dieta que o PUT /diet-plan aceita (todos os limites da
// decisão 7 e todos os textos no teto). Serve para o teste do shared e o da
// API conferirem que o corpo cabe em DIET_PLAN_BODY_MAX_BYTES (o limite de
// corpo da rota). Feita só com constantes: se um limite mudar, ela acompanha.

import type { PutDietPlanInput } from '../schemas/diet';
import { NUTRIENT_LIMITS } from '../schemas/nutrition';
import {
  DIET_DAY_TYPES_MAX,
  DIET_DAY_TYPE_NAME_MAX_LENGTH,
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_ID_MAX_LENGTH,
  DIET_ITEMS_PER_OPTION_MAX,
  DIET_MEALS_MAX,
  DIET_MEAL_NAME_MAX_LENGTH,
  DIET_OPTIONS_PER_MEAL_MAX,
  DIET_OPTION_LABELS,
  DIET_TARGET_RANGES,
  WEEKDAYS,
} from './dietConstants';

/** Id estável no tamanho máximo, único pelo prefixo. */
function maxId(prefix: string): string {
  return prefix.padEnd(DIET_ID_MAX_LENGTH, 'x');
}

function maxText(prefix: string, length: number): string {
  return prefix.padEnd(length, 'n');
}

/**
 * Dieta máxima: DIET_DAY_TYPES_MAX tipos de dia, DIET_MEALS_MAX refeições,
 * min(DIET_OPTIONS_PER_MEAL_MAX, rótulos) opções e DIET_ITEMS_PER_OPTION_MAX
 * itens "só total" por opção (o item mais longo), com metas em cada tipo.
 */
export function buildLargestDietPlanInput(): PutDietPlanInput {
  const targets = {
    calories: DIET_TARGET_RANGES.calories.max,
    protein: DIET_TARGET_RANGES.protein.max,
    carbs: DIET_TARGET_RANGES.carbs.max,
    fat: DIET_TARGET_RANGES.fat.max,
  };
  const extraTypes = DIET_DAY_TYPES_MAX - 1;
  const dayTypes: PutDietPlanInput['dayTypes'] = [
    { id: DIET_DEFAULT_DAY_TYPE_ID, name: maxText('d', DIET_DAY_TYPE_NAME_MAX_LENGTH), weekdays: [], declaredTargets: targets },
    ...Array.from({ length: extraTypes }, (_, index) => ({
      id: maxId(`t${index}`),
      name: maxText(`t${index}`, DIET_DAY_TYPE_NAME_MAX_LENGTH),
      weekdays: [WEEKDAYS[index]],
      declaredTargets: targets,
    })),
  ];
  const optionCount = Math.min(DIET_OPTIONS_PER_MEAL_MAX, DIET_OPTION_LABELS.length);
  const meals: NonNullable<PutDietPlanInput['meals']> = Array.from({ length: DIET_MEALS_MAX }, (_, mealIndex) => {
    const options = Array.from({ length: optionCount }, (_, optionIndex) => ({
      id: maxId(`m${mealIndex}o${optionIndex}`),
      label: DIET_OPTION_LABELS[optionIndex],
      items: Array.from({ length: DIET_ITEMS_PER_OPTION_MAX }, (_, itemIndex) => ({
        kind: 'total' as const,
        id: maxId(`m${mealIndex}o${optionIndex}i${itemIndex}`),
        name: maxText(`i${itemIndex}`, NUTRIENT_LIMITS.itemNameMaxLength),
        calories: NUTRIENT_LIMITS.itemCaloriesMax,
        protein: NUTRIENT_LIMITS.itemMacroGramsMax,
        carbs: NUTRIENT_LIMITS.itemMacroGramsMax,
        fat: NUTRIENT_LIMITS.itemMacroGramsMax,
      })),
    }));
    return {
      id: maxId(`m${mealIndex}`),
      name: maxText(`m${mealIndex}`, DIET_MEAL_NAME_MAX_LENGTH),
      time: '23:59',
      mealSlot: 'other' as const,
      dayTypeIds: dayTypes.map(type => type.id),
      referenceOptionId: options[0].id,
      options,
    };
  });
  return { author: 'nutritionist', source: 'manual', declaredTargets: targets, dayTypes, meals, baseRevision: 0 };
}
