// CP-N3.5 (Tarefa 3) — Refeição de EXEMPLO da prévia do editor (tutorial).
//
// Nada daqui vem da pessoa nem vai para lugar nenhum: os nomes vêm do i18n
// (diet.preview.example.*) e os números são só os do exemplo, aqui em um
// lugar só. Funções puras: a prévia monta a refeição em memória, sem
// rascunho (dietDraftStore), sem MMKV, sem React Query e sem API.
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_OPTION_LABELS,
  computeOptionTotals,
  type DietOptionTotals,
  type FoodUnit,
  type UserFoodBase,
  type UserFoodResponse,
} from '@blendi/shared';

import type { TranslationKey } from '../../../locales/i18n';
import type { DietDraftDayType, DietDraftMeal, DietDraftOption } from '../model/dietDraft';

/** Prefixo dos ids do exemplo: nunca colide com id do servidor (ObjectId). */
export const DIET_PREVIEW_ID_PREFIX = 'preview-';

interface ExampleFood {
  key: 'oats' | 'milk' | 'banana' | 'yogurt' | 'granola';
  base: UserFoodBase;
  /** Valores por base (100 g, 100 ml ou 1 unidade), como num rótulo. */
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  unitWeightGrams: number | null;
}

interface ExampleItem {
  food: ExampleFood['key'];
  quantity: number;
  unit: FoodUnit;
}

/** Os números do exemplo (estimativas de rótulo comuns, só para ilustrar). */
export const DIET_PREVIEW_EXAMPLE = {
  time: '07:30',
  foods: [
    { key: 'oats', base: 'per_100g', calories: 380, protein: 13, carbs: 67, fat: 7, unitWeightGrams: null },
    { key: 'milk', base: 'per_100ml', calories: 42, protein: 3.4, carbs: 5, fat: 1, unitWeightGrams: null },
    { key: 'banana', base: 'per_unit', calories: 105, protein: 1.3, carbs: 27, fat: 0.4, unitWeightGrams: 120 },
    { key: 'yogurt', base: 'per_100g', calories: 61, protein: 3.5, carbs: 4.7, fat: 3.3, unitWeightGrams: null },
    { key: 'granola', base: 'per_100g', calories: 471, protein: 10, carbs: 64, fat: 20, unitWeightGrams: null },
  ] satisfies ExampleFood[],
  /** Opção A (estrela, por alimentos). */
  optionA: [
    { food: 'oats', quantity: 40, unit: 'g' },
    { food: 'milk', quantity: 200, unit: 'ml' },
    { food: 'banana', quantity: 1, unit: 'unit' },
  ] satisfies ExampleItem[],
  /** Opção B (por totais). */
  optionBTotals: { calories: 320, protein: 22, carbs: 30, fat: 12 },
  /** Opção C (por alimentos; com cadeado no plano grátis). */
  optionC: [
    { food: 'yogurt', quantity: 170, unit: 'g' },
    { food: 'granola', quantity: 30, unit: 'g' },
  ] satisfies ExampleItem[],
} as const;

const FOOD_NAME_KEYS: Record<ExampleFood['key'], TranslationKey> = {
  oats: 'diet.preview.example.foods.oats',
  milk: 'diet.preview.example.foods.milk',
  banana: 'diet.preview.example.foods.banana',
  yogurt: 'diet.preview.example.foods.yogurt',
  granola: 'diet.preview.example.foods.granola',
};

export const DIET_PREVIEW_DAY_TYPE_IDS = {
  training: `${DIET_PREVIEW_ID_PREFIX}training`,
  rest: `${DIET_PREVIEW_ID_PREFIX}rest`,
} as const;

export interface DietMealPreviewExample {
  meal: DietDraftMeal;
  dayTypes: DietDraftDayType[];
  foods: ReadonlyMap<string, UserFoodResponse>;
  /** Total de cada opção (pelas funções do shared, como o editor de verdade). */
  optionTotals: ReadonlyMap<string, DietOptionTotals>;
}

const foodId = (key: ExampleFood['key']) => `${DIET_PREVIEW_ID_PREFIX}food-${key}`;
const optionId = (index: number) => `${DIET_PREVIEW_ID_PREFIX}option-${index}`;
/** Data fixa e neutra dos registros de exemplo (nunca é mostrada). */
const EXAMPLE_DATE = new Date(0).toISOString();

export function buildDietMealPreviewExample(t: (key: TranslationKey) => string): DietMealPreviewExample {
  const foods = new Map<string, UserFoodResponse>(
    DIET_PREVIEW_EXAMPLE.foods.map(food => [
      foodId(food.key),
      {
        id: foodId(food.key),
        name: t(FOOD_NAME_KEYS[food.key]),
        brand: null,
        base: food.base,
        calories: food.calories,
        protein: food.protein,
        carbs: food.carbs,
        fat: food.fat,
        unitWeightGrams: food.unitWeightGrams,
        densityGPerMl: null,
        servings: [],
        state: null,
        origin: 'manual',
        aiSuggested: false,
        archivedAt: null,
        createdAt: EXAMPLE_DATE,
        updatedAt: EXAMPLE_DATE,
      },
    ])
  );

  const foodItems = (items: ReadonlyArray<ExampleItem>, option: number) =>
    items.map((item, index) => ({
      kind: 'food' as const,
      id: `${optionId(option)}-item-${index}`,
      userFoodId: foodId(item.food),
      quantity: item.quantity,
      unit: item.unit,
    }));

  const [labelA, labelB, labelC] = DIET_OPTION_LABELS;
  const options: DietDraftOption[] = [
    { id: optionId(0), label: labelA, mode: 'foods', items: foodItems(DIET_PREVIEW_EXAMPLE.optionA, 0), totals: null },
    { id: optionId(1), label: labelB, mode: 'total', items: [], totals: { ...DIET_PREVIEW_EXAMPLE.optionBTotals } },
    { id: optionId(2), label: labelC, mode: 'foods', items: foodItems(DIET_PREVIEW_EXAMPLE.optionC, 2), totals: null },
  ];

  const meal: DietDraftMeal = {
    id: `${DIET_PREVIEW_ID_PREFIX}meal`,
    name: t('diet.preview.example.mealName'),
    time: DIET_PREVIEW_EXAMPLE.time,
    mealSlot: 'breakfast',
    dayTypeIds: [DIET_PREVIEW_DAY_TYPE_IDS.training],
    referenceOptionId: optionId(0),
    options,
  };

  const dayTypes: DietDraftDayType[] = [
    { id: DIET_DEFAULT_DAY_TYPE_ID, name: '', weekdays: [], declaredTargets: null },
    { id: DIET_PREVIEW_DAY_TYPE_IDS.training, name: t('diet.preview.example.dayTypes.training'), weekdays: [], declaredTargets: null },
    { id: DIET_PREVIEW_DAY_TYPE_IDS.rest, name: t('diet.preview.example.dayTypes.rest'), weekdays: [], declaredTargets: null },
  ];

  const optionTotals = new Map(
    options.map(option => [
      option.id,
      computeOptionTotals(
        { id: option.id, items: option.items, totals: option.mode === 'total' ? DIET_PREVIEW_EXAMPLE.optionBTotals : null },
        foods
      ),
    ])
  );

  return { meal, dayTypes, foods, optionTotals };
}
