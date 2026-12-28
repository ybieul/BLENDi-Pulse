// apps/api/src/services/demoSeed/scenario.ts
// CP-N4.0 — Cenário de demonstração: TODOS os números (decisão 5 do Gabriel:
// nada hardcoded fora daqui). Textos em scenarioTexts.ts. A função pura que
// transforma isto em ações está em generateScenario.ts; quem grava é
// applyScenario.ts (pelos serviços reais).
//
// Valores nutricionais: aproximados de tabelas de composição (TACO) — é
// dado de demonstração, não recomendação. Metas da "nutricionista" (por tipo
// de dia) perto da soma das refeições, para o dia típico ficar entre 85% e
// 105% da meta; os dias acima de 110% e abaixo do piso vêm das categorias.

import {
  BLENDI_MODELS,
  DIET_DEFAULT_DAY_TYPE_ID,
  type DietAuthor,
  type DietSource,
  type DietTargetsBasis,
  type FoodUnit,
  type MealSlot,
  type TargetMode,
  type UserFoodBase,
} from '@blendi/shared';

import { DEMO_TEXTS } from './scenarioTexts';

/** Sobe quando o cenário muda (vai gravado no manifesto). */
export const DEMO_SCENARIO_VERSION = 1;

/** Semente fixa: o mesmo comando no mesmo dia gera os mesmos dados (decisão 2). */
export const DEMO_SCENARIO_SEED = 'blendi-demo-cp-n4-0';

/** Dias do período, até hoje inclusive. */
export const DEMO_PERIOD_DAYS = 90;

// ─── Alimentos (Meus alimentos) ──────────────────────────────────────────────

export type DemoFoodKey = keyof typeof DEMO_TEXTS.foods;

export interface DemoFood {
  key: DemoFoodKey;
  base: UserFoodBase;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  unitWeightGrams?: number;
}

/** Por 100 g, por 100 ml e por unidade (as três bases). */
export const DEMO_FOODS: readonly DemoFood[] = [
  { key: 'oats', base: 'per_100g', calories: 394, protein: 13.9, carbs: 66.6, fat: 8.5 },
  { key: 'skimMilk', base: 'per_100ml', calories: 35, protein: 3.4, carbs: 4.9, fat: 0.2 },
  { key: 'banana', base: 'per_unit', calories: 90, protein: 1.1, carbs: 23, fat: 0.3, unitWeightGrams: 100 },
  { key: 'egg', base: 'per_unit', calories: 70, protein: 6.3, carbs: 0.4, fat: 4.8, unitWeightGrams: 50 },
  { key: 'wholeBread', base: 'per_unit', calories: 70, protein: 3.5, carbs: 12, fat: 1, unitWeightGrams: 25 },
  { key: 'rice', base: 'per_100g', calories: 128, protein: 2.5, carbs: 28.1, fat: 0.2 },
  { key: 'beans', base: 'per_100g', calories: 76, protein: 4.8, carbs: 13.6, fat: 0.5 },
  { key: 'chicken', base: 'per_100g', calories: 159, protein: 32, carbs: 0, fat: 2.5 },
  { key: 'oliveOil', base: 'per_100ml', calories: 828, protein: 0, carbs: 0, fat: 92 },
  { key: 'sweetPotato', base: 'per_100g', calories: 77, protein: 0.6, carbs: 18.4, fat: 0.1 },
  { key: 'yogurt', base: 'per_100g', calories: 51, protein: 4.1, carbs: 1.9, fat: 3 },
  { key: 'whey', base: 'per_100g', calories: 400, protein: 80, carbs: 8, fat: 6 },
];

// ─── Itens (da dieta, da refeição salva e do "comi diferente") ───────────────

export type DemoItem =
  | { kind: 'food'; food: DemoFoodKey; quantity: number; unit: FoodUnit }
  | { kind: 'total'; name: string; calories: number; protein: number; carbs: number; fat: number };

const food = (key: DemoFoodKey, quantity: number, unit: FoodUnit): DemoItem => ({ kind: 'food', food: key, quantity, unit });

// ─── Dieta da nutricionista (2 versões) ──────────────────────────────────────

/** Treino às segundas, quartas e sextas (ISO: 1 = segunda … 7 = domingo). */
export const DEMO_TRAINING_WEEKDAYS: readonly number[] = [1, 3, 5];
/** Sábado e domingo (horários mais tarde). */
export const DEMO_WEEKEND_WEEKDAYS: readonly number[] = [6, 7];

/** Ids estáveis (o app manda e mantém entre versões). */
export const DEMO_DIET_IDS = {
  trainingDayType: 'demo_treino',
  restDayType: DIET_DEFAULT_DAY_TYPE_ID,
  meals: { breakfast: 'demo_cafe', lunch: 'demo_almoco', snack: 'demo_lanche', dinner: 'demo_jantar' },
  optionA: 'a',
  optionB: 'b',
} as const;

export type DemoMealKey = keyof typeof DEMO_DIET_IDS.meals;

/** Dieta da nutricionista, digitada no app. */
export const DEMO_DIET_AUTHOR: DietAuthor = 'nutritionist';
export const DEMO_DIET_SOURCE: DietSource = 'manual';
/** "Seguir minha dieta" com os totais da nutricionista. */
export const DEMO_TARGET_MODE: TargetMode = 'diet';
export const DEMO_TARGETS_BASIS: DietTargetsBasis = 'declared';
/** Doses por dia de cada suplemento do stack. */
export const DEMO_SUPPLEMENT_DAILY_COUNT = 1;
export type DemoOptionLabel = 'a' | 'b';

export interface DemoDietMeal {
  key: DemoMealKey;
  /** Horário da nutricionista ('HH:MM'). */
  time: string;
  mealSlot: MealSlot;
  /** Opção da estrela "usar na meta". */
  referenceOption: DemoOptionLabel;
  options: ReadonlyArray<{ label: DemoOptionLabel; items?: readonly DemoItem[]; totals?: DemoTotals }>;
}

export interface DemoTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface DemoDietVersion {
  /** Dias antes de hoje em que a versão começa (a 1ª: o início do período). */
  startsDaysAgo: number;
  /** Metas declaradas de cada tipo de dia. */
  targets: { training: DemoTotals; rest: DemoTotals };
  meals: readonly DemoDietMeal[];
}

const BREAKFAST: DemoDietMeal = {
  key: 'breakfast',
  time: '07:30',
  mealSlot: 'breakfast',
  referenceOption: 'a',
  options: [
    { label: 'a', items: [food('oats', 60, 'g'), food('skimMilk', 300, 'ml'), food('banana', 1, 'unit'), food('whey', 30, 'g')] },
    { label: 'b', items: [food('egg', 3, 'unit'), food('wholeBread', 3, 'unit'), food('yogurt', 170, 'g')] },
  ],
};

const LUNCH: DemoDietMeal = {
  key: 'lunch',
  time: '12:30',
  mealSlot: 'lunch',
  referenceOption: 'a',
  options: [
    { label: 'a', items: [food('rice', 200, 'g'), food('beans', 140, 'g'), food('chicken', 150, 'g'), food('oliveOil', 10, 'ml')] },
    { label: 'b', items: [food('sweetPotato', 300, 'g'), food('chicken', 170, 'g'), food('oliveOil', 10, 'ml')] },
  ],
};

/** A refeição "por totais" (formato 2). */
const SNACK: DemoDietMeal = {
  key: 'snack',
  time: '16:00',
  mealSlot: 'afternoon_snack',
  referenceOption: 'a',
  options: [{ label: 'a', totals: { calories: 380, protein: 30, carbs: 45, fat: 9 } }],
};

const DINNER_V1: DemoDietMeal = {
  key: 'dinner',
  time: '20:00',
  mealSlot: 'dinner',
  referenceOption: 'a',
  options: [
    { label: 'a', items: [food('chicken', 150, 'g'), food('rice', 150, 'g'), food('beans', 100, 'g'), food('oliveOil', 10, 'ml')] },
  ],
};

/** v2 troca o jantar (omelete com batata-doce). */
const DINNER_V2: DemoDietMeal = {
  key: 'dinner',
  time: '20:00',
  mealSlot: 'dinner',
  referenceOption: 'a',
  options: [
    { label: 'a', items: [food('egg', 3, 'unit'), food('sweetPotato', 250, 'g'), food('yogurt', 170, 'g'), food('oliveOil', 5, 'ml')] },
  ],
};

export const DEMO_DIET_VERSIONS: readonly DemoDietVersion[] = [
  {
    startsDaysAgo: DEMO_PERIOD_DAYS - 1,
    targets: {
      training: { calories: 2400, protein: 170, carbs: 280, fat: 70 },
      rest: { calories: 2100, protein: 160, carbs: 230, fat: 65 },
    },
    meals: [BREAKFAST, LUNCH, SNACK, DINNER_V1],
  },
  {
    startsDaysAgo: 30,
    targets: {
      training: { calories: 2300, protein: 175, carbs: 260, fat: 68 },
      rest: { calories: 2000, protein: 165, carbs: 215, fat: 62 },
    },
    meals: [BREAKFAST, LUNCH, SNACK, DINNER_V2],
  },
];

// ─── Refeição salva ──────────────────────────────────────────────────────────

export const DEMO_SAVED_MEAL = {
  key: 'yogurtBowl' as const,
  mealSlot: 'morning_snack' as MealSlot,
  time: '10:00',
  items: [food('yogurt', 170, 'g'), food('oats', 30, 'g'), food('banana', 1, 'unit')] as readonly DemoItem[],
};

/** "Alimento meu" registrado avulso (fora da dieta). */
export const DEMO_USER_FOOD_LOGS: ReadonlyArray<{ food: DemoFoodKey; quantity: number; unit: FoodUnit; mealSlot: MealSlot; time: string }> = [
  { food: 'banana', quantity: 1, unit: 'unit', mealSlot: 'morning_snack', time: '10:15' },
  { food: 'yogurt', quantity: 170, unit: 'g', mealSlot: 'supper', time: '22:00' },
  { food: 'egg', quantity: 2, unit: 'unit', mealSlot: 'supper', time: '21:45' },
];

// ─── Registro rápido ─────────────────────────────────────────────────────────

const total = (name: string, values: DemoTotals): DemoItem => ({ kind: 'total', name, ...values });

export const DEMO_QUICK_LOGS: ReadonlyArray<{ item: DemoItem; mealSlot: MealSlot; time: string }> = [
  { item: total(DEMO_TEXTS.quickLogs.cheeseBread, { calories: 260, protein: 6, carbs: 30, fat: 13 }), mealSlot: 'morning_snack', time: '10:30' },
  { item: total(DEMO_TEXTS.quickLogs.coffeeWithMilk, { calories: 90, protein: 4, carbs: 9, fat: 4 }), mealSlot: 'afternoon_snack', time: '15:00' },
  { item: total(DEMO_TEXTS.quickLogs.cerealBar, { calories: 90, protein: 1.5, carbs: 16, fat: 2.5 }), mealSlot: 'afternoon_snack', time: '17:30' },
  { item: total(DEMO_TEXTS.quickLogs.chocolate, { calories: 135, protein: 1.9, carbs: 14.6, fat: 7.6 }), mealSlot: 'supper', time: '21:30' },
];

/** O registro dos dias "acima de 110%" (fora da dieta). */
export const DEMO_OVER_TARGET_LOG = {
  item: total(DEMO_TEXTS.quickLogs.pizza, { calories: 570, protein: 24, carbs: 66, fat: 22 }),
  mealSlot: 'supper' as MealSlot,
  time: '22:15',
};

// ─── "Comi diferente" ────────────────────────────────────────────────────────

export const DEMO_DEVIATIONS: Readonly<Record<DemoMealKey, readonly DemoItem[]>> = {
  breakfast: [food('egg', 2, 'unit'), food('wholeBread', 2, 'unit'), total(DEMO_TEXTS.quickLogs.coffeeWithMilk, { calories: 90, protein: 4, carbs: 9, fat: 4 })],
  lunch: [total(DEMO_TEXTS.totals.feijoada, { calories: 750, protein: 40, carbs: 60, fat: 38 })],
  snack: [food('yogurt', 170, 'g'), food('banana', 1, 'unit')],
  dinner: [
    total(DEMO_TEXTS.totals.burger, { calories: 850, protein: 42, carbs: 60, fat: 48 }),
    total(DEMO_TEXTS.totals.salad, { calories: 40, protein: 2, carbs: 6, fat: 1 }),
  ],
};

// ─── Blends ──────────────────────────────────────────────────────────────────

export const DEMO_BLENDI_MODEL: (typeof BLENDI_MODELS)[number] = 'ProPlus';

export const DEMO_BLENDS: ReadonlyArray<{
  recipeName: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  durationSeconds: number;
  rating: number;
}> = [
  { recipeName: DEMO_TEXTS.blends.bananaWhey, calories: 420, protein: 35, carbs: 52, fat: 8, durationSeconds: 60, rating: 5 },
  { recipeName: DEMO_TEXTS.blends.berries, calories: 280, protein: 12, carbs: 48, fat: 4, durationSeconds: 45, rating: 4 },
  { recipeName: DEMO_TEXTS.blends.peanut, calories: 480, protein: 28, carbs: 40, fat: 22, durationSeconds: 75, rating: 4 },
  { recipeName: DEMO_TEXTS.blends.green, calories: 150, protein: 4, carbs: 30, fat: 1, durationSeconds: 50, rating: 3 },
];

/** Hora do blend (depois do treino / meio da tarde). */
export const DEMO_BLEND_TIMES: readonly string[] = ['09:30', '17:45', '18:30'];

// ─── Água ────────────────────────────────────────────────────────────────────

export const DEMO_WATER = {
  minDailyMl: 1400,
  maxDailyMl: 3000,
  /** Tamanhos de copo/garrafa de cada registro. */
  entrySizesMl: [200, 250, 300, 350, 500] as readonly number[],
  /** Janela do dia em que a água é registrada ('HH:MM'). */
  firstTime: '07:00',
  lastTime: '22:00',
};

// ─── Suplementos ─────────────────────────────────────────────────────────────

export type DemoSupplementKey = keyof typeof DEMO_TEXTS.supplements;

export const DEMO_SUPPLEMENTS: ReadonlyArray<{
  key: DemoSupplementKey;
  timing: 'morning' | 'postWorkout' | 'withMeal';
  /** Dias antes de hoje em que entra no stack (null = desde o início). */
  addedDaysAgo: number | null;
  /** Só nos dias de treino. */
  trainingDaysOnly: boolean;
  /** Chance de tomar num dia em que vale. */
  adherence: number;
  time: string;
}> = [
  { key: 'creatine', timing: 'morning', addedDaysAgo: null, trainingDaysOnly: false, adherence: 0.9, time: '08:00' },
  { key: 'whey', timing: 'postWorkout', addedDaysAgo: null, trainingDaysOnly: true, adherence: 0.85, time: '18:45' },
  { key: 'vitaminD', timing: 'withMeal', addedDaysAgo: 12, trainingDaysOnly: false, adherence: 0.85, time: '12:45' },
];

/** Hora (do dia em que muda) em que o stack/dieta é trocado: antes do primeiro registro. */
export const DEMO_CONFIG_CHANGE_TIME = '06:30';

// ─── Categorias de dia ───────────────────────────────────────────────────────

export const DEMO_DAY_CATEGORIES = {
  /** Dias SEM registro nenhum (o streak quebra uma vez; o gráfico mostra o buraco). Dias antes de hoje. */
  emptyDaysAgo: [52, 51] as readonly number[],
  /** Só água. */
  weakDays: 4,
  /** Comeu pouco: só café pela metade e almoço ¾; o resto pulado (abaixo do piso). */
  belowFloorDays: 2,
  /** Tudo da dieta + o registro extra + blend (acima de 110% da meta). */
  overTargetDays: 6,
  /** Fração dos dias (fora os vazios e fracos) com blend. */
  blendDayShare: 1 / 3,
};

/** Café pela metade e almoço ¾ nos dias abaixo do piso. */
export const DEMO_BELOW_FLOOR_MARKS: Readonly<Partial<Record<DemoMealKey, number>>> = { breakfast: 0.5, lunch: 0.75 };

// ─── Marcações da dieta (dia normal) ─────────────────────────────────────────

export const DEMO_MARK_SHARES = {
  /** "Comi" a porção inteira. */
  eatenFull: 0.72,
  /** "Comi" ¼, ½ ou ¾ (pesos abaixo). */
  eatenPartial: 0.12,
  /** "Comi diferente". */
  deviated: 0.07,
  /** "Pulei". */
  skipped: 0.09,
};

/** Pesos de cada fração no "comi" parcial. */
export const DEMO_PARTIAL_PORTION_WEIGHTS: ReadonlyArray<{ fraction: 0.25 | 0.5 | 0.75; weight: number }> = [
  { fraction: 0.25, weight: 0.2 },
  { fraction: 0.5, weight: 0.4 },
  { fraction: 0.75, weight: 0.4 },
];

/** Chance de marcar a opção B (só nas refeições que têm B). */
export const DEMO_OPTION_B_SHARE = 0.3;

/** Registros fora da dieta: chance por dia normal. */
export const DEMO_EXTRA_LOG_SHARES = { quickLog: 0.2, savedMeal: 0.1, userFood: 0.12 };

/** Fração do blend bebida (pesos). */
export const DEMO_BLEND_PORTION_WEIGHTS: ReadonlyArray<{ fraction: 0.5 | 0.75 | 1; weight: number }> = [
  { fraction: 1, weight: 0.8 },
  { fraction: 0.75, weight: 0.1 },
  { fraction: 0.5, weight: 0.1 },
];

// ─── Horários ────────────────────────────────────────────────────────────────

export const DEMO_TIMING = {
  /** Variação do toque em torno do horário da refeição (± minutos). */
  jitterMinutes: 25,
  /** Fim de semana: tudo mais tarde. */
  weekendDelayMinutes: 60,
  /** Nenhum registro passa deste horário local (o dia não vira). */
  latestTime: '23:30',
};
