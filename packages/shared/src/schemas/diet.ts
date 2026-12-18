// packages/shared/src/schemas/diet.ts
// CP-N3.1 — Formatos de Meus alimentos (/user-foods), refeições salvas
// (/saved-meals) e dieta com versões (/diet-plan): entrada (app → API) e
// RESPOSTA (API → app). Um arquivo só porque os três dividem o item
// (alimento + quantidade OU "só total") e a resposta calculada do item.
//
// Regras que valem para API e app:
// • Todo limite vem de diet/dietConstants.ts (nada de número solto).
// • Textos com sanitizeSingleLineText (uma linha, sem marcação).
// • Mensagens são CHAVES de i18n já existentes (errors.validation.*):
//   required, too_long, number_range, integer, invalid_option. Repetição
//   (id, rótulo, dia da semana) usa invalid_option.
// • Ids estáveis da dieta (refeição, opção, item, tipo de dia, porção) são
//   mandados pelo app e validados com reservedIdSchema; os mesmos ids passam
//   de uma versão para a outra.
// • Totais NUNCA vêm do app: o servidor calcula com diet/dietMath.ts. O que
//   o app manda como `totals` de uma opção é o total INFORMADO (formato 2).
// • Formato da dieta é DERIVADO pelo servidor (deriveDietFormat).

import { z } from 'zod';

import { DIET_FORMATS, DIET_SOURCES, FOOD_UNITS } from '../calorieCounter';
import { localDateSchema } from '../dates';
import {
  DIET_AUTHORS,
  DIET_DAY_TOTAL_SOURCES,
  DIET_DAY_TYPES_MAX,
  DIET_DAY_TYPE_NAME_MAX_LENGTH,
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_ITEMS_PER_OPTION_MAX,
  DIET_ITEM_PROBLEM_CODES,
  DIET_ITEM_QUANTITY_MAX,
  DIET_LIST_FIRST_PAGE,
  DIET_LIST_MIN_LENGTH,
  DIET_LIST_PAGE_SIZE_DEFAULT,
  DIET_LIST_PAGE_SIZE_MAX,
  DIET_MEALS_MAX,
  DIET_MEAL_NAME_MAX_LENGTH,
  DIET_OPTIONS_PER_MEAL_MAX,
  DIET_OPTION_CALORIES_MAX,
  DIET_OPTION_LABELS,
  DIET_OPTION_MACRO_GRAMS_MAX,
  DIET_OPTION_TOTAL_SOURCES,
  DIET_PLAN_STATUSES,
  DIET_TARGET_RANGES,
  DIET_TEXT_MIN_LENGTH,
  SAVED_MEALS_TOTAL_MAX,
  SAVED_MEAL_ITEMS_MAX,
  SAVED_MEAL_NAME_MAX_LENGTH,
  USER_FOODS_TOTAL_MAX,
  USER_FOOD_BASES,
  USER_FOOD_BASE_AMOUNT,
  USER_FOOD_BRAND_MAX_LENGTH,
  USER_FOOD_CALORIES_PER_100ML_MAX,
  USER_FOOD_CALORIES_PER_100_MAX,
  USER_FOOD_DENSITY_MAX_G_PER_ML,
  USER_FOOD_DENSITY_MIN_G_PER_ML,
  USER_FOOD_MACRO_PER_100ML_MAX,
  USER_FOOD_MACRO_PER_100_MAX,
  USER_FOOD_MACRO_SUM_TOLERANCE_GRAMS,
  USER_FOOD_NAME_MAX_LENGTH,
  USER_FOOD_ORIGINS,
  USER_FOOD_PER_UNIT_CALORIES_MAX,
  USER_FOOD_PER_UNIT_MACRO_GRAMS_MAX,
  USER_FOOD_SEARCH_MAX_LENGTH,
  USER_FOOD_SERVINGS_MAX,
  USER_FOOD_SERVING_AMOUNT_MAX,
  USER_FOOD_SERVING_LABEL_MAX_LENGTH,
  USER_FOOD_STATES,
  USER_FOOD_UNIT_WEIGHT_MAX_GRAMS,
  WEEKDAYS,
  type UserFoodBase,
} from '../diet/dietConstants';
import {
  findUnresolvableServings,
  type DietFood,
  type DietFoodServing,
  type DietItemEvaluation,
  type DietItemLike,
} from '../diet/dietMath';
import { normalizeFoodName, sanitizeSingleLineText } from '../utils/textMatching';
import { rangeErrorMessage } from '../utils/validationRange.utils';
import {
  NUTRIENT_LIMITS,
  boundedNumber,
  clientRequestIdSchema,
  mealSlotSchema,
  nutrientTotalsSchema,
  objectIdSchema,
  reservedIdSchema,
} from './nutrition';

const INVALID = 'errors.validation.invalid_option';
const REQUIRED = 'errors.validation.required';
const TOO_LONG = 'errors.validation.too_long';

/**
 * CP-N3.2 (D9) — Nome de alimento sem NENHUMA letra ou número em escrita
 * alguma (só emoji, só pontuação): normalizeFoodName dá vazio e o alimento
 * não teria como ser achado na busca. O schema recusa no campo `name` com
 * esta chave de i18n (antes virava um 400 sem campo do Mongoose).
 */
export const USER_FOOD_NAME_NOT_SEARCHABLE_MESSAGE = 'errors.validation.name_not_searchable';

/**
 * CP-N3.2 (D9) — Chave de unicidade de rótulo de porção e de nome de tipo de
 * dia: normalizeFoodName (Unicode: "xícara" ≠ "½ xícara", "训练" ≠ "休息",
 * "Café" = "cafe"). Texto que normaliza vazio (só emoji: "🏋️" × "😴") é
 * comparado como foi escrito (já saneado), para não virar "repetido" à toa.
 */
export function dietTextUniquenessKey(value: string): string {
  return normalizeFoodName(value) || sanitizeSingleLineText(value);
}

/** Nome de Meus alimentos: texto obrigatório que precisa normalizar não vazio. */
function userFoodNameSchema() {
  // Vazio já é 'required' (requiredText): não repetir o aviso.
  return requiredText(USER_FOOD_NAME_MAX_LENGTH).refine(value => value === '' || normalizeFoodName(value) !== '', {
    message: USER_FOOD_NAME_NOT_SEARCHABLE_MESSAGE,
  });
}

/** Hora da refeição 'HH:MM' (00:00–23:59). */
export const DIET_MEAL_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// ─── Peças ────────────────────────────────────────────────────────────────────

/** Texto obrigatório de uma linha, saneado, entre DIET_TEXT_MIN_LENGTH e `max`. */
function requiredText(max: number) {
  return z
    .string({ required_error: REQUIRED, invalid_type_error: REQUIRED })
    .transform(sanitizeSingleLineText)
    .pipe(z.string().min(DIET_TEXT_MIN_LENGTH, REQUIRED).max(max, TOO_LONG));
}

/** Texto opcional: vazio depois de sanear (ou null) vira null — "apagar". */
function optionalText(max: number) {
  return z
    .string({ invalid_type_error: INVALID })
    .transform(sanitizeSingleLineText)
    .pipe(z.string().max(max, TOO_LONG))
    .transform(value => (value === '' ? null : value))
    .nullable()
    .optional();
}

/** Inteiro vindo da query string ('2' → 2), com padrão. */
function queryInt(min: number, max: number, fallback: number) {
  const message = rangeErrorMessage(min, max);
  return z.preprocess(
    value => {
      if (value === undefined || value === '') return undefined;
      if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
      return value;
    },
    z
      .number({ invalid_type_error: message })
      .int('errors.validation.integer')
      .min(min, message)
      .max(max, message)
      .default(fallback)
  );
}

const weekdaySchema = z
  .number({ required_error: REQUIRED, invalid_type_error: INVALID })
  .refine(value => (WEEKDAYS as readonly number[]).includes(value), { message: INVALID });

const userFoodBaseSchema = z.enum(USER_FOOD_BASES, { message: INVALID });
const foodUnitSchema = z.enum(FOOD_UNITS, { message: INVALID });

/** Teto de cada campo independente da base; o teto POR BASE é conferido depois. */
const USER_FOOD_FIELD_CALORIES_MAX = Math.max(
  USER_FOOD_CALORIES_PER_100_MAX,
  USER_FOOD_CALORIES_PER_100ML_MAX,
  USER_FOOD_PER_UNIT_CALORIES_MAX
);
const USER_FOOD_FIELD_MACRO_MAX = Math.max(
  USER_FOOD_MACRO_PER_100_MAX,
  USER_FOOD_MACRO_PER_100ML_MAX,
  USER_FOOD_PER_UNIT_MACRO_GRAMS_MAX
);

/** Tetos dos macros de um alimento conforme a base (decisão do CP-N3.1). */
export function userFoodMacroLimits(base: UserFoodBase): { caloriesMax: number; macroGramsMax: number } {
  if (base === 'per_100g') return { caloriesMax: USER_FOOD_CALORIES_PER_100_MAX, macroGramsMax: USER_FOOD_MACRO_PER_100_MAX };
  if (base === 'per_100ml') {
    return { caloriesMax: USER_FOOD_CALORIES_PER_100ML_MAX, macroGramsMax: USER_FOOD_MACRO_PER_100ML_MAX };
  }
  return { caloriesMax: USER_FOOD_PER_UNIT_CALORIES_MAX, macroGramsMax: USER_FOOD_PER_UNIT_MACRO_GRAMS_MAX };
}

// ─── Meus alimentos (/user-foods) ─────────────────────────────────────────────

/** Porção do alimento: grams OU ml (nunca os dois, nunca nenhum). */
export const userFoodServingSchema = z
  .object({
    id: reservedIdSchema,
    label: requiredText(USER_FOOD_SERVING_LABEL_MAX_LENGTH),
    grams: boundedNumber(0, USER_FOOD_SERVING_AMOUNT_MAX, { exclusiveMin: true }).optional(),
    ml: boundedNumber(0, USER_FOOD_SERVING_AMOUNT_MAX, { exclusiveMin: true }).optional(),
  })
  .superRefine((value, ctx) => {
    if ((value.grams === undefined) === (value.ml === undefined)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['grams'], message: INVALID });
    }
  });
export type UserFoodServingInput = z.input<typeof userFoodServingSchema>;

/** Lista de porções: até USER_FOOD_SERVINGS_MAX, ids e rótulos sem repetir. */
const userFoodServingsSchema = z
  .array(userFoodServingSchema, { invalid_type_error: INVALID })
  .max(USER_FOOD_SERVINGS_MAX, TOO_LONG)
  .superRefine((servings, ctx) => {
    const ids = new Set<string>();
    const labels = new Set<string>();
    servings.forEach((serving, index) => {
      if (ids.has(serving.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'id'], message: INVALID });
      ids.add(serving.id);
      const label = dietTextUniquenessKey(serving.label);
      if (labels.has(label)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'label'], message: INVALID });
      labels.add(label);
    });
  });

const userFoodCaloriesSchema = boundedNumber(0, USER_FOOD_FIELD_CALORIES_MAX);
const userFoodMacroSchema = boundedNumber(0, USER_FOOD_FIELD_MACRO_MAX);
const unitWeightSchema = boundedNumber(0, USER_FOOD_UNIT_WEIGHT_MAX_GRAMS, { exclusiveMin: true }).nullable();
const densitySchema = boundedNumber(USER_FOOD_DENSITY_MIN_G_PER_ML, USER_FOOD_DENSITY_MAX_G_PER_ML).nullable();

/** O que a checagem de coerência de um alimento precisa (POST ou documento mesclado no PATCH). */
export type UserFoodConsistencyInput = Pick<DietFood, 'base' | 'calories' | 'protein' | 'carbs' | 'fat'> & {
  unitWeightGrams?: number | null;
  densityGPerMl?: number | null;
  servings?: ReadonlyArray<DietFoodServing> | null;
};

export interface UserFoodConsistencyIssue {
  path: Array<string | number>;
  message: string;
}

/**
 * Coerência de um alimento INTEIRO. O POST usa no schema; o PATCH (que só vê
 * a mudança) precisa chamar de novo sobre o documento já mesclado:
 * • macros dentro do teto da base (userFoodMacroLimits);
 * • per_100g: P + C + G ≤ 100 + USER_FOOD_MACRO_SUM_TOLERANCE_GRAMS;
 *   per_100ml com densidade: P + C + G ≤ 100 × densidade + a folga;
 * • toda porção dá conta (porção em ml de per_100g precisa de densidade,
 *   porção de per_unit precisa do peso da unidade...).
 * per_100ml NÃO exige densidade: sem ela o alimento só aceita medidas de
 * volume (ml, fl oz, xícara, colher, porção em ml).
 */
export function userFoodConsistencyIssues(food: UserFoodConsistencyInput): UserFoodConsistencyIssue[] {
  const issues: UserFoodConsistencyIssue[] = [];
  const { caloriesMax, macroGramsMax } = userFoodMacroLimits(food.base);
  if (food.calories > caloriesMax) issues.push({ path: ['calories'], message: rangeErrorMessage(0, caloriesMax) });
  for (const key of ['protein', 'carbs', 'fat'] as const) {
    if (food[key] > macroGramsMax) issues.push({ path: [key], message: rangeErrorMessage(0, macroGramsMax) });
  }
  const macroSum = food.protein + food.carbs + food.fat;
  const density = food.densityGPerMl ?? undefined;
  const massOfBase =
    food.base === 'per_100g'
      ? USER_FOOD_BASE_AMOUNT
      : food.base === 'per_100ml' && density !== undefined
        ? USER_FOOD_BASE_AMOUNT * density
        : undefined;
  if (massOfBase !== undefined && macroSum > massOfBase + USER_FOOD_MACRO_SUM_TOLERANCE_GRAMS) {
    issues.push({ path: ['protein'], message: INVALID });
  }
  for (const { servingIndex } of findUnresolvableServings({ ...food, servings: food.servings ?? [] })) {
    issues.push({ path: ['servings', servingIndex], message: INVALID });
  }
  return issues;
}

/** POST /user-foods. aiSuggested/aiModel/aiPromptVersion são do servidor (reservados). */
export const createUserFoodSchema = z
  .object({
    name: userFoodNameSchema(),
    brand: optionalText(USER_FOOD_BRAND_MAX_LENGTH),
    base: userFoodBaseSchema,
    calories: userFoodCaloriesSchema,
    protein: userFoodMacroSchema,
    carbs: userFoodMacroSchema,
    fat: userFoodMacroSchema,
    unitWeightGrams: unitWeightSchema.optional(),
    densityGPerMl: densitySchema.optional(),
    servings: userFoodServingsSchema.default([]),
    state: z.enum(USER_FOOD_STATES, { message: INVALID }).nullable().optional(),
    origin: z.enum(USER_FOOD_ORIGINS, { message: INVALID }).default('manual'),
    /** Reenvio com o mesmo id não cria outro alimento (CP-N2.3, fila offline). */
    clientRequestId: clientRequestIdSchema.optional(),
  })
  .superRefine((value, ctx) => {
    for (const issue of userFoodConsistencyIssues(value)) ctx.addIssue({ code: z.ZodIssueCode.custom, ...issue });
  });
export type CreateUserFoodInput = z.input<typeof createUserFoodSchema>;
export type CreateUserFoodData = z.output<typeof createUserFoodSchema>;

/**
 * PATCH /user-foods/:id. Parcial; pelo menos um campo. `servings` substitui a
 * lista inteira (o app manda os ids das porções que ficam: ids estáveis).
 * null apaga brand/state/unitWeightGrams/densityGPerMl.
 *
 * NÃO muda: `base` (mudaria o sentido dos macros e de toda quantidade da
 * dieta que usa o alimento — para trocar de base, crie outro alimento) nem
 * `origin`. Por isso o objeto é strict: campo fora da lista → invalid_option.
 * O schema não vê o documento: a API confere userFoodConsistencyIssues sobre
 * o alimento JÁ mesclado. Mudar macros/densidade/porções vale daqui para
 * frente (decisão 3): item da dieta que deixar de dar conta aparece com
 * `unresolved` no GET.
 */
export const updateUserFoodSchema = z
  .object({
    name: userFoodNameSchema().optional(),
    brand: optionalText(USER_FOOD_BRAND_MAX_LENGTH),
    calories: userFoodCaloriesSchema.optional(),
    protein: userFoodMacroSchema.optional(),
    carbs: userFoodMacroSchema.optional(),
    fat: userFoodMacroSchema.optional(),
    unitWeightGrams: unitWeightSchema.optional(),
    densityGPerMl: densitySchema.optional(),
    servings: userFoodServingsSchema.optional(),
    state: z.enum(USER_FOOD_STATES, { message: INVALID }).nullable().optional(),
  })
  .strict(INVALID)
  .refine(value => Object.values(value).some(field => field !== undefined), { message: REQUIRED });
export type UpdateUserFoodInput = z.input<typeof updateUserFoodSchema>;
export type UpdateUserFoodData = z.output<typeof updateUserFoodSchema>;

/**
 * GET /user-foods?search=&page=&limit=. Só ativos (a API filtra archivedAt).
 * `search` sai JÁ NORMALIZADO (normalizeFoodName): compare com normalizedName
 * (prefixo e "contém"). Vazio depois de normalizar = sem busca.
 */
export const userFoodListQuerySchema = z.object({
  search: z
    .string({ invalid_type_error: INVALID })
    .transform(sanitizeSingleLineText)
    .pipe(z.string().max(USER_FOOD_SEARCH_MAX_LENGTH, TOO_LONG))
    .transform(value => normalizeFoodName(value) || undefined)
    .optional(),
  page: queryInt(DIET_LIST_FIRST_PAGE, USER_FOODS_TOTAL_MAX, DIET_LIST_FIRST_PAGE),
  limit: queryInt(DIET_LIST_MIN_LENGTH, DIET_LIST_PAGE_SIZE_MAX, DIET_LIST_PAGE_SIZE_DEFAULT),
});
export type UserFoodListQuery = z.output<typeof userFoodListQuerySchema>;

const isoDateTimeSchema = z.string().datetime({ offset: true });

export const userFoodSchema = z.object({
  id: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  base: z.enum(USER_FOOD_BASES),
  calories: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  unitWeightGrams: z.number().nullable(),
  densityGPerMl: z.number().nullable(),
  servings: z.array(
    z.object({ id: z.string(), label: z.string(), grams: z.number().nullable(), ml: z.number().nullable() })
  ),
  state: z.enum(USER_FOOD_STATES).nullable(),
  origin: z.enum(USER_FOOD_ORIGINS),
  aiSuggested: z.boolean(),
  /** Arquivado (DELETE): some da lista, mas a dieta que o usa continua valendo. */
  archivedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type UserFoodResponse = z.infer<typeof userFoodSchema>;

/** POST (201), GET /:id e PATCH. */
export const userFoodResponseSchema = z.object({ userFood: userFoodSchema });

const pageInfoShape = {
  page: z.number().int().min(DIET_LIST_FIRST_PAGE),
  limit: z.number().int().min(DIET_LIST_MIN_LENGTH),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
};

export const userFoodListResponseSchema = z.object({ userFoods: z.array(userFoodSchema), ...pageInfoShape });
export type UserFoodListResponse = z.infer<typeof userFoodListResponseSchema>;

// ─── Item (refeição salva e opção da dieta) ───────────────────────────────────

const foodItemShape = {
  kind: z.literal('food'),
  userFoodId: objectIdSchema,
  quantity: boundedNumber(0, DIET_ITEM_QUANTITY_MAX, { exclusiveMin: true }),
  unit: foodUnitSchema,
  /** Obrigatório com unit = 'serving'; proibido nas outras unidades. */
  servingId: reservedIdSchema.optional(),
};

const totalItemShape = {
  kind: z.literal('total'),
  name: requiredText(NUTRIENT_LIMITS.itemNameMaxLength),
  calories: boundedNumber(0, NUTRIENT_LIMITS.itemCaloriesMax),
  protein: boundedNumber(0, NUTRIENT_LIMITS.itemMacroGramsMax),
  carbs: boundedNumber(0, NUTRIENT_LIMITS.itemMacroGramsMax),
  fat: boundedNumber(0, NUTRIENT_LIMITS.itemMacroGramsMax),
};

function checkServingId(value: { kind: string; unit?: string; servingId?: string }, ctx: z.RefinementCtx): void {
  if (value.kind !== 'food') return;
  if (value.unit === 'serving' && value.servingId === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['servingId'], message: REQUIRED });
  }
  if (value.unit !== 'serving' && value.servingId !== undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['servingId'], message: INVALID });
  }
}

/**
 * Item de refeição salva: alimento (kind 'food') OU "só total" (kind
 * 'total'), nunca os dois — objetos strict, campo do outro tipo é recusado.
 */
export const savedMealItemSchema = z
  .discriminatedUnion('kind', [z.object(foodItemShape).strict(INVALID), z.object(totalItemShape).strict(INVALID)], {
    errorMap: () => ({ message: INVALID }),
  })
  .superRefine(checkServingId);
export type SavedMealItemInput = z.input<typeof savedMealItemSchema>;

/** Item de opção da dieta: o mesmo, com id estável. */
export const dietItemSchema = z
  .discriminatedUnion(
    'kind',
    [
      z.object({ id: reservedIdSchema, ...foodItemShape }).strict(INVALID),
      z.object({ id: reservedIdSchema, ...totalItemShape }).strict(INVALID),
    ],
    { errorMap: () => ({ message: INVALID }) }
  )
  .superRefine(checkServingId);
export type DietItemInput = z.input<typeof dietItemSchema>;

/** Resposta de um item, com a conta feita (ou o motivo de não ter conta). */
export const dietItemResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('food'),
    id: z.string().nullable(),
    userFoodId: z.string(),
    quantity: z.number(),
    unit: z.enum(FOOD_UNITS),
    servingId: z.string().nullable(),
    /** null = o alimento não existe mais (unresolved 'food_missing'). */
    food: z
      .object({ name: z.string(), brand: z.string().nullable(), base: z.enum(USER_FOOD_BASES), archived: z.boolean() })
      .nullable(),
    /**
     * CP-N3.3 (Tarefa 0) — rótulo da porção ("1 xícara") quando unit =
     * 'serving'; null se a porção (ou o alimento) não existe mais. Ausente nas
     * outras unidades e nas respostas de antes (o app cai no texto genérico).
     */
    servingLabel: z.string().nullable().optional(),
    /** null quando unresolved. */
    nutrients: nutrientTotalsSchema.nullable(),
    resolvedGrams: z.number().nullable(),
    resolvedMl: z.number().nullable(),
    /** Motivo do item ficar FORA da soma; null = somou. */
    unresolved: z.enum(DIET_ITEM_PROBLEM_CODES).nullable(),
  }),
  z.object({
    kind: z.literal('total'),
    id: z.string().nullable(),
    name: z.string(),
    calories: z.number(),
    protein: z.number(),
    carbs: z.number(),
    fat: z.number(),
    unresolved: z.enum(DIET_ITEM_PROBLEM_CODES).nullable(),
  }),
]);
export type DietItemResponse = z.infer<typeof dietItemResponseSchema>;

/** Alimento com o que a resposta mostra (documento do Mongo ou resposta da API). */
export type DietFoodWithLabel = DietFood & { name: string; brand?: string | null };

/**
 * Monta a resposta de um item a partir do item gravado, da avaliação
 * (evaluateDietItem / computeOptionTotals().items) e do alimento (undefined
 * se não existe). A API usa nas respostas de /saved-meals e /diet-plan.
 */
export function buildDietItemResponse(
  item: DietItemLike,
  evaluation: DietItemEvaluation,
  food: DietFoodWithLabel | undefined
): DietItemResponse {
  const unresolved = evaluation.ok ? null : evaluation.unresolved;
  if (item.kind === 'total') {
    return {
      kind: 'total',
      id: item.id ?? null,
      name: item.name ?? '',
      calories: item.calories,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      unresolved,
    };
  }
  const servingLabel =
    item.unit === 'serving'
      ? ((food?.servings ?? []).find(serving => serving.id === item.servingId)?.label ?? null)
      : undefined;
  return {
    kind: 'food',
    id: item.id ?? null,
    userFoodId: String(item.userFoodId),
    quantity: item.quantity,
    unit: item.unit,
    servingId: item.servingId ?? null,
    ...(servingLabel !== undefined && { servingLabel }),
    food: food
      ? { name: food.name, brand: food.brand ?? null, base: food.base, archived: evaluation.foodArchived }
      : null,
    nutrients: evaluation.ok
      ? { calories: evaluation.calories, protein: evaluation.protein, carbs: evaluation.carbs, fat: evaluation.fat }
      : null,
    resolvedGrams: evaluation.ok ? (evaluation.resolvedGrams ?? null) : null,
    resolvedMl: evaluation.ok ? (evaluation.resolvedMl ?? null) : null,
    unresolved,
  };
}

// ─── Refeições salvas (/saved-meals) ──────────────────────────────────────────

const savedMealItemsSchema = z
  .array(savedMealItemSchema, { required_error: REQUIRED, invalid_type_error: INVALID })
  .min(DIET_LIST_MIN_LENGTH, REQUIRED)
  .max(SAVED_MEAL_ITEMS_MAX, TOO_LONG);

/** POST /saved-meals. Totais são do servidor (computeOptionTotals). */
export const createSavedMealSchema = z.object({
  name: requiredText(SAVED_MEAL_NAME_MAX_LENGTH),
  mealSlot: mealSlotSchema.optional(),
  items: savedMealItemsSchema,
  clientRequestId: clientRequestIdSchema.optional(),
});
export type CreateSavedMealInput = z.input<typeof createSavedMealSchema>;
export type CreateSavedMealData = z.output<typeof createSavedMealSchema>;

/** PATCH /saved-meals/:id. items substitui a lista; mealSlot null apaga. Pelo menos um campo. */
export const updateSavedMealSchema = z
  .object({
    name: requiredText(SAVED_MEAL_NAME_MAX_LENGTH).optional(),
    mealSlot: mealSlotSchema.nullable().optional(),
    items: savedMealItemsSchema.optional(),
  })
  .refine(value => value.name !== undefined || value.mealSlot !== undefined || value.items !== undefined, {
    message: REQUIRED,
  });
export type UpdateSavedMealInput = z.input<typeof updateSavedMealSchema>;
export type UpdateSavedMealData = z.output<typeof updateSavedMealSchema>;

/** GET /saved-meals?page=&limit=. */
export const savedMealListQuerySchema = z.object({
  page: queryInt(DIET_LIST_FIRST_PAGE, SAVED_MEALS_TOTAL_MAX, DIET_LIST_FIRST_PAGE),
  limit: queryInt(DIET_LIST_MIN_LENGTH, DIET_LIST_PAGE_SIZE_MAX, DIET_LIST_PAGE_SIZE_DEFAULT),
});
export type SavedMealListQuery = z.output<typeof savedMealListQuerySchema>;

export const savedMealSchema = z.object({
  id: z.string(),
  name: z.string(),
  mealSlot: mealSlotSchema.nullable(),
  items: z.array(dietItemResponseSchema),
  /** Soma dos itens que deram conta (sumNutrients). */
  totals: nutrientTotalsSchema,
  /** Itens fora da soma (unresolved ≠ null). */
  unresolvedCount: z.number().int().min(0),
  /** Algum item usa alimento arquivado (continua somando — decisão 4). */
  hasArchivedFood: z.boolean(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type SavedMealResponse = z.infer<typeof savedMealSchema>;

export const savedMealResponseSchema = z.object({ savedMeal: savedMealSchema });
export const savedMealListResponseSchema = z.object({ savedMeals: z.array(savedMealSchema), ...pageInfoShape });
export type SavedMealListResponse = z.infer<typeof savedMealListResponseSchema>;

// ─── Dieta (/diet-plan) ───────────────────────────────────────────────────────

/**
 * Metas diárias declaradas (formato 1): as faixas das metas do perfil.
 * CP-N3.4 — parciais: só as kcal são obrigatórias (D12 do N3.2 exigia as 4).
 * A resposta traz as 4 COMPLETADAS (completePartialTargets) e, em
 * declaredTargetsDerived, quais foram derivadas.
 */
export const dietDeclaredTargetsSchema = z.object({
  calories: boundedNumber(DIET_TARGET_RANGES.calories.min, DIET_TARGET_RANGES.calories.max),
  protein: boundedNumber(DIET_TARGET_RANGES.protein.min, DIET_TARGET_RANGES.protein.max).optional(),
  carbs: boundedNumber(DIET_TARGET_RANGES.carbs.min, DIET_TARGET_RANGES.carbs.max).optional(),
  fat: boundedNumber(DIET_TARGET_RANGES.fat.min, DIET_TARGET_RANGES.fat.max).optional(),
});
export type DietDeclaredTargetsInput = z.input<typeof dietDeclaredTargetsSchema>;

/** CP-N3.4 — quais metas declaradas foram derivadas (não informadas). */
export const dietDeclaredTargetsDerivedSchema = z.object({
  protein: z.boolean(),
  carbs: z.boolean(),
  fat: z.boolean(),
});
export type DietDeclaredTargetsDerived = z.infer<typeof dietDeclaredTargetsDerivedSchema>;

/** Totais INFORMADOS de uma opção (formato 2): cabem num item do FoodLog. */
export const dietOptionTotalsSchema = z.object({
  calories: boundedNumber(0, DIET_OPTION_CALORIES_MAX),
  protein: boundedNumber(0, DIET_OPTION_MACRO_GRAMS_MAX),
  carbs: boundedNumber(0, DIET_OPTION_MACRO_GRAMS_MAX),
  fat: boundedNumber(0, DIET_OPTION_MACRO_GRAMS_MAX),
});

/**
 * Tipo de dia. weekdays ISO (1 = segunda … 7 = domingo). O tipo padrão
 * (DIET_DEFAULT_DAY_TYPE_ID) manda weekdays VAZIO: ele cobre os dias que
 * nenhum outro tipo lista. Os outros listam pelo menos um dia, e um dia da
 * semana está em no máximo um deles — assim cada dia cai em EXATAMENTE um
 * tipo. declaredTargets do tipo substituem as da dieta nesse tipo de dia.
 */
export const dietDayTypeSchema = z.object({
  id: reservedIdSchema,
  name: requiredText(DIET_DAY_TYPE_NAME_MAX_LENGTH),
  weekdays: z.array(weekdaySchema, { invalid_type_error: INVALID }).max(WEEKDAYS.length, TOO_LONG).default([]),
  declaredTargets: dietDeclaredTargetsSchema.optional(),
});

/** Opção (A/B/C): itens OU totais informados OU vazia (só horário/nome). */
export const dietOptionSchema = z.object({
  id: reservedIdSchema,
  label: z.enum(DIET_OPTION_LABELS, { message: INVALID }),
  items: z
    .array(dietItemSchema, { invalid_type_error: INVALID })
    .min(DIET_LIST_MIN_LENGTH, REQUIRED)
    .max(DIET_ITEMS_PER_OPTION_MAX, TOO_LONG)
    .optional(),
  totals: dietOptionTotalsSchema.optional(),
});

/**
 * Refeição. dayTypeIds vazio = vale em todos os tipos de dia (é o ÚNICO jeito
 * de prender a refeição a dias — não existe weekdays na refeição). mealSlot
 * é o que o FoodLog grava ao marcar (N3.3).
 */
export const dietMealSchema = z.object({
  id: reservedIdSchema,
  name: requiredText(DIET_MEAL_NAME_MAX_LENGTH),
  time: z.string({ invalid_type_error: INVALID }).regex(DIET_MEAL_TIME_PATTERN, INVALID).optional(),
  mealSlot: mealSlotSchema.optional(),
  dayTypeIds: z.array(reservedIdSchema, { invalid_type_error: INVALID }).max(DIET_DAY_TYPES_MAX, TOO_LONG).default([]),
  referenceOptionId: reservedIdSchema,
  options: z
    .array(dietOptionSchema, { required_error: REQUIRED, invalid_type_error: INVALID })
    .min(DIET_LIST_MIN_LENGTH, REQUIRED)
    .max(DIET_OPTIONS_PER_MEAL_MAX, TOO_LONG),
});

type PlanForIntegrity = {
  declaredTargets?: unknown;
  dayTypes: Array<{ id: string; name: string; weekdays: number[]; declaredTargets?: unknown }>;
  meals: Array<{
    id: string;
    dayTypeIds: string[];
    referenceOptionId: string;
    options: Array<{ id: string; label: string; items?: Array<{ id: string }>; totals?: unknown }>;
  }>;
};

function addIssue(ctx: z.RefinementCtx, path: Array<string | number>, message = INVALID): void {
  ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
}

/** Repetidos de uma lista (índices a partir da 2ª ocorrência). */
function duplicateIndexes<T>(values: readonly T[]): number[] {
  const seen = new Set<T>();
  return values.flatMap((value, index) => {
    if (seen.has(value)) return [index];
    seen.add(value);
    return [];
  });
}

function checkDietPlanIntegrity(plan: PlanForIntegrity, ctx: z.RefinementCtx): void {
  // Tipos de dia.
  const dayTypeIds = plan.dayTypes.map(type => type.id);
  for (const index of duplicateIndexes(dayTypeIds)) addIssue(ctx, ['dayTypes', index, 'id']);
  for (const index of duplicateIndexes(plan.dayTypes.map(type => dietTextUniquenessKey(type.name)))) {
    addIssue(ctx, ['dayTypes', index, 'name']);
  }
  if (!dayTypeIds.includes(DIET_DEFAULT_DAY_TYPE_ID)) addIssue(ctx, ['dayTypes'], REQUIRED);
  const taken = new Set<number>();
  plan.dayTypes.forEach((type, index) => {
    const isDefault = type.id === DIET_DEFAULT_DAY_TYPE_ID;
    if (isDefault && type.weekdays.length > 0) addIssue(ctx, ['dayTypes', index, 'weekdays']);
    if (!isDefault && type.weekdays.length === 0) addIssue(ctx, ['dayTypes', index, 'weekdays'], REQUIRED);
    type.weekdays.forEach((weekday, weekdayIndex) => {
      // Repetido no mesmo tipo ou já listado por outro tipo.
      if (taken.has(weekday)) addIssue(ctx, ['dayTypes', index, 'weekdays', weekdayIndex]);
      taken.add(weekday);
    });
  });

  // Refeições.
  const knownDayTypes = new Set(dayTypeIds);
  for (const index of duplicateIndexes(plan.meals.map(meal => meal.id))) addIssue(ctx, ['meals', index, 'id']);
  let hasContent = false;
  plan.meals.forEach((meal, mealIndex) => {
    const base = ['meals', mealIndex];
    for (const index of duplicateIndexes(meal.dayTypeIds)) addIssue(ctx, [...base, 'dayTypeIds', index]);
    meal.dayTypeIds.forEach((id, index) => {
      if (!knownDayTypes.has(id)) addIssue(ctx, [...base, 'dayTypeIds', index]);
    });
    for (const index of duplicateIndexes(meal.options.map(option => option.id))) addIssue(ctx, [...base, 'options', index, 'id']);
    for (const index of duplicateIndexes(meal.options.map(option => option.label))) {
      addIssue(ctx, [...base, 'options', index, 'label']);
    }
    if (!meal.options.some(option => option.id === meal.referenceOptionId)) addIssue(ctx, [...base, 'referenceOptionId']);
    meal.options.forEach((option, optionIndex) => {
      const optionPath = [...base, 'options', optionIndex];
      if (option.items !== undefined && option.totals !== undefined) addIssue(ctx, [...optionPath, 'totals']);
      if (option.items !== undefined || option.totals !== undefined) hasContent = true;
      for (const index of duplicateIndexes((option.items ?? []).map(item => item.id))) {
        addIssue(ctx, [...optionPath, 'items', index, 'id']);
      }
    });
  });

  // A dieta precisa dizer ALGUMA coisa: metas (da dieta ou de um tipo de dia)
  // ou pelo menos uma opção com itens/totais.
  const hasTargets = plan.declaredTargets !== undefined || plan.dayTypes.some(type => type.declaredTargets !== undefined);
  if (!hasTargets && !hasContent) addIssue(ctx, ['meals'], REQUIRED);
}

/**
 * PUT /diet-plan — a dieta INTEIRA (substitui). O servidor deriva o formato,
 * grava como versão de hoje (decisão 1) e calcula os totais.
 * baseRevision: a `revision` que o app tinha ao abrir a edição; diferente da
 * atual → a API responde 409 (edição concorrente entre aparelhos). Ausente =
 * sem conferência (primeira dieta, build antigo).
 * Limites: DIET_MEALS_MAX refeições, DIET_OPTIONS_PER_MEAL_MAX opções,
 * DIET_ITEMS_PER_OPTION_MAX itens, DIET_DAY_TYPES_MAX tipos de dia. Opção
 * B/C e tipos de dia são GUARDADOS para todos os planos (decisão 2); o
 * limite do grátis vale no uso (N3.3/N3.4).
 * O schema não vê os alimentos: a API confere os itens com
 * computeDietPlanTotals e recusa unresolved ('food_missing', 'needs_density',
 * 'exceeds_item_limits'...).
 */
export const putDietPlanSchema = z
  .object({
    author: z.enum(DIET_AUTHORS, { message: INVALID }),
    source: z.enum(DIET_SOURCES, { message: INVALID }),
    declaredTargets: dietDeclaredTargetsSchema.optional(),
    dayTypes: z
      .array(dietDayTypeSchema, { required_error: REQUIRED, invalid_type_error: INVALID })
      .min(DIET_LIST_MIN_LENGTH, REQUIRED)
      .max(DIET_DAY_TYPES_MAX, TOO_LONG),
    meals: z.array(dietMealSchema, { invalid_type_error: INVALID }).max(DIET_MEALS_MAX, TOO_LONG).default([]),
    baseRevision: z
      .number({ invalid_type_error: 'errors.validation.integer' })
      .int('errors.validation.integer')
      .min(0, 'errors.validation.integer')
      .optional(),
  })
  .superRefine(checkDietPlanIntegrity);
export type PutDietPlanInput = z.input<typeof putDietPlanSchema>;
export type PutDietPlanData = z.output<typeof putDietPlanSchema>;

/** GET /diet-plan?date=YYYY-MM-DD (sem date = a ativa hoje). */
export const dietPlanQuerySchema = z.object({ date: localDateSchema.optional() });
export type DietPlanQuery = z.output<typeof dietPlanQuerySchema>;

export const dietOptionResponseSchema = z.object({
  id: z.string(),
  label: z.enum(DIET_OPTION_LABELS),
  /** null quando a opção não tem itens. */
  items: z.array(dietItemResponseSchema).nullable(),
  /** Totais INFORMADOS (formato 2); null quando não há. */
  declaredTotals: nutrientTotalsSchema.nullable(),
  /** Total calculado (computeOptionTotals); null em opção vazia. */
  totals: nutrientTotalsSchema.nullable(),
  totalsSource: z.enum(DIET_OPTION_TOTAL_SOURCES),
});

export const dietMealResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  time: z.string().nullable(),
  mealSlot: mealSlotSchema.nullable(),
  dayTypeIds: z.array(z.string()),
  referenceOptionId: z.string(),
  options: z.array(dietOptionResponseSchema),
  /** Total da opção de referência; null se vazia. */
  totals: nutrientTotalsSchema.nullable(),
});

export const dietDayTypeResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Como gravado (o padrão vem vazio). */
  weekdays: z.array(z.number().int()),
  /** Dias que o tipo cobre de fato (resolveDayTypeWeekdays). */
  effectiveWeekdays: z.array(z.number().int()),
  declaredTargets: nutrientTotalsSchema.nullable(),
  /** CP-N3.4 — opcional (respostas de antes não têm). */
  declaredTargetsDerived: dietDeclaredTargetsDerivedSchema.nullable().optional(),
});

export const dietDayTotalsResponseSchema = z.object({
  dayTypeId: z.string(),
  mealIds: z.array(z.string()),
  mealsTotals: nutrientTotalsSchema.nullable(),
  /** CP-N3.4 — todas as refeições do tipo de dia com conteúdo (decisão 6). Opcional no cache antigo. */
  mealsComplete: z.boolean().optional(),
  declaredTargets: nutrientTotalsSchema.nullable(),
  totals: nutrientTotalsSchema.nullable(),
  source: z.enum(DIET_DAY_TOTAL_SOURCES),
});

export const dietUnresolvedItemSchema = z.object({
  mealId: z.string(),
  optionId: z.string(),
  itemIndex: z.number().int().min(0),
  itemId: z.string().nullable(),
  userFoodId: z.string().nullable(),
  unresolved: z.enum(DIET_ITEM_PROBLEM_CODES),
});

export const dietPlanSchema = z.object({
  id: z.string(),
  /** Número da versão (1, 2, …); salvar de novo no mesmo dia mantém o número. */
  version: z.number().int().min(1),
  /** Conta cada gravação (inclusive a do mesmo dia): o baseRevision do próximo PUT. */
  revision: z.number().int().min(0),
  activeFrom: localDateSchema,
  /** Exclusivo; null enquanto vale. */
  activeTo: localDateSchema.nullable(),
  status: z.enum(DIET_PLAN_STATUSES),
  author: z.enum(DIET_AUTHORS),
  source: z.enum(DIET_SOURCES),
  format: z.enum(DIET_FORMATS),
  declaredTargets: nutrientTotalsSchema.nullable(),
  /** CP-N3.4 — quais metas declaradas da dieta foram derivadas. Opcional. */
  declaredTargetsDerived: dietDeclaredTargetsDerivedSchema.nullable().optional(),
  dayTypes: z.array(dietDayTypeResponseSchema),
  meals: z.array(dietMealResponseSchema),
  dayTotals: z.array(dietDayTotalsResponseSchema),
  unresolvedItems: z.array(dietUnresolvedItemSchema),
  hasArchivedFood: z.boolean(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type DietPlanResponse = z.infer<typeof dietPlanSchema>;

/** GET e PUT /diet-plan. */
export const dietPlanResponseSchema = z.object({ dietPlan: dietPlanSchema });
