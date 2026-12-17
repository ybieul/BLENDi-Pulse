// packages/shared/src/diet/dietConstants.ts
// CP-N3.1 — Dieta, Meus alimentos e refeições salvas: FONTE ÚNICA de toda
// conversão de unidade, limite, tamanho de texto, valor padrão e lista
// fechada (decisão 8 do Gabriel, 16/12: nada hardcoded).
//
// Por que uma pasta própria (diet/) e não planLimits.ts: planLimits guarda a
// política COMERCIAL (o que muda com o plano grátis/Pro); aqui ficam regras
// de FORMATO da dieta, que valem para todos os planos (como NUTRIENT_LIMITS
// em schemas/nutrition.ts). As contas que usam estes números ficam ao lado,
// em dietMath.ts. Os limites do plano grátis (FREE_USER_FOODS,
// FREE_SAVED_MEALS, FREE_DIET_OPTIONS_PER_MEAL) continuam em planLimits.ts.
//
// O guarda dietConstants.guard.test.ts quebra se um destes números aparecer
// solto na API, no app ou no resto do shared.

import { ML_PER_US_FLUID_OUNCE } from '../blenderLimits';
import { BLEND_PORTION_FRACTIONS, FOOD_LOG_STATUSES, type FoodUnit, type MealOption } from '../calorieCounter';
import { BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES } from '../planLimits';
import { NUTRIENT_LIMITS } from '../schemas/nutrition';
import { USER_UNIT_SYSTEMS } from '../schemas/user';
import {
  DAILY_CALORIE_TARGET_MAX,
  DAILY_CALORIE_TARGET_MIN,
  DAILY_CARB_TARGET_MAX,
  DAILY_CARB_TARGET_MIN,
  DAILY_FAT_TARGET_MAX,
  DAILY_FAT_TARGET_MIN,
  DAILY_PROTEIN_TARGET_VALIDATION_MAX,
  DAILY_PROTEIN_TARGET_VALIDATION_MIN,
} from '../schemas/user';

// ─── Conversões de unidade ────────────────────────────────────────────────────
// Medidas da DIETA (decisão 6: xícara = 240 ml, a "xícara de rótulo"). Não são
// as medidas americanas exatas que o parser de receitas da IA usa
// (apps/api/src/utils/recipeVolume.utils.ts, CP-B3): lá "1 cup" de uma
// receita é 236,6 ml. Outras medidas caseiras viram PORÇÃO do alimento
// ("1 xícara de arroz = 160 g").

/** 1 onça (avoirdupois) em gramas. */
export const GRAMS_PER_OUNCE = 28.3495;

/** 1 xícara em ml (decisão 6). */
export const ML_PER_CUP = 240;

/** 1 colher de sopa em ml. */
export const ML_PER_TABLESPOON = 15;

/** 1 colher de chá em ml. */
export const ML_PER_TEASPOON = 5;

/**
 * Todas as conversões fixas numa tabela. O fl oz NÃO é redeclarado: vem de
 * blenderLimits.ts (ML_PER_US_FLUID_OUNCE, fonte única do fl oz).
 */
export const DIET_UNIT_CONVERSIONS = {
  gramsPerOunce: GRAMS_PER_OUNCE,
  mlPerUsFluidOunce: ML_PER_US_FLUID_OUNCE,
  mlPerCup: ML_PER_CUP,
  mlPerTablespoon: ML_PER_TABLESPOON,
  mlPerTeaspoon: ML_PER_TEASPOON,
} as const;

// ─── Limites da decisão 7 ─────────────────────────────────────────────────────

/** Refeições numa dieta. */
export const DIET_MEALS_MAX = 12;

/**
 * Opções (A/B/C) numa refeição. A decisão 7 pedia 5, mas os rótulos são só
 * DIET_OPTION_LABELS (a, b, c) e não se repetem na refeição: o Gabriel
 * decidiu (16/12) pelo teto 3, sem mexer em MEAL_OPTIONS nem no evento
 * meal_marked. O teste garante DIET_OPTIONS_PER_MEAL_MAX ≤ DIET_OPTION_LABELS.length.
 */
export const DIET_OPTIONS_PER_MEAL_MAX = 3;

/** Itens numa opção de refeição da dieta (≤ NUTRIENT_LIMITS.itemsPerLogMax: a opção vira UM registro). */
export const DIET_ITEMS_PER_OPTION_MAX = 30;

/** Itens numa refeição salva (o mesmo teto de uma opção da dieta). */
export const SAVED_MEAL_ITEMS_MAX = DIET_ITEMS_PER_OPTION_MAX;

/** Porções cadastradas num alimento. */
export const USER_FOOD_SERVINGS_MAX = 10;

/** Tipos de dia numa dieta (o padrão "todos os dias" conta). */
export const DIET_DAY_TYPES_MAX = 4;

/**
 * Teto de alimentos por conta, para TODOS os planos e contando os
 * arquivados: só segura crescimento sem fim (o grátis para antes, em
 * FREE_USER_FOODS ativos).
 */
export const USER_FOODS_TOTAL_MAX = 2_000;

/** Teto de refeições salvas por conta, para todos os planos (grátis: FREE_SAVED_MEALS). */
export const SAVED_MEALS_TOTAL_MAX = 500;

/**
 * Tamanho máximo do corpo do PUT /diet-plan. A dieta máxima (12 refeições ×
 * 3 opções × 30 itens, todos os textos no teto) passa de 250 KB e não cabe
 * no limite padrão de 50 kb da API; 512 KB dá folga
 * (buildLargestDietPlanInput monta essa dieta para o teste).
 */
export const DIET_PLAN_BODY_MAX_BYTES = 512 * 1024;

// ─── Textos ───────────────────────────────────────────────────────────────────

/** Mínimo de itens de toda lista obrigatória (opções, itens, tipos de dia). */
export const DIET_LIST_MIN_LENGTH = 1;

/** Mínimo de todo texto obrigatório da dieta (depois de sanear). */
export const DIET_TEXT_MIN_LENGTH = NUTRIENT_LIMITS.itemNameMinLength;

/**
 * Nome do alimento: o mesmo teto do nome de um item do FoodLog, porque o nome
 * do alimento vira o nome do item quando ele é registrado.
 */
export const USER_FOOD_NAME_MAX_LENGTH = NUTRIENT_LIMITS.itemNameMaxLength;
export const USER_FOOD_BRAND_MAX_LENGTH = 60;
export const USER_FOOD_SERVING_LABEL_MAX_LENGTH = 40;
export const DIET_MEAL_NAME_MAX_LENGTH = 40;
export const DIET_DAY_TYPE_NAME_MAX_LENGTH = 30;
export const SAVED_MEAL_NAME_MAX_LENGTH = 60;
/** Termo de busca de GET /user-foods (não passa do maior nome possível). */
export const USER_FOOD_SEARCH_MAX_LENGTH = USER_FOOD_NAME_MAX_LENGTH;

// ─── Números ──────────────────────────────────────────────────────────────────

/** "por 100 g" / "por 100 ml": o divisor das bases por quantidade. */
export const USER_FOOD_BASE_AMOUNT = 100;

/**
 * Macros por 100 g: nenhum macro passa da própria massa (100 g), e as kcal não
 * passam de 100 g de gordura pura (100 × 9 = 900; o óleo tem ≈ 884).
 */
export const USER_FOOD_MACRO_PER_100_MAX = USER_FOOD_BASE_AMOUNT;
export const KCAL_PER_GRAM_FAT = 9;
/**
 * CP-N3.2 — kcal por grama de proteína e de carboidrato (Atwater 4/4/9, com
 * KCAL_PER_GRAM_FAT): "kcal vazio = calculado pelos macros" no formulário de
 * alimento e no total da opção (caloriesFromMacros, dietMath.ts), igual ao
 * registro rápido.
 */
export const KCAL_PER_GRAM_PROTEIN = 4;
export const KCAL_PER_GRAM_CARBS = 4;
export const USER_FOOD_CALORIES_PER_100_MAX = USER_FOOD_MACRO_PER_100_MAX * KCAL_PER_GRAM_FAT;

/**
 * Por 100 g, P + C + G ≤ 100 + esta folga (rótulos arredondam cada macro
 * para cima/baixo; 2 g cobrem o arredondamento dos três).
 */
export const USER_FOOD_MACRO_SUM_TOLERANCE_GRAMS = 2;

/** Macros de alimento POR UNIDADE: o teto de um item do FoodLog. */
export const USER_FOOD_PER_UNIT_CALORIES_MAX = NUTRIENT_LIMITS.itemCaloriesMax;
export const USER_FOOD_PER_UNIT_MACRO_GRAMS_MAX = NUTRIENT_LIMITS.itemMacroGramsMax;

/** Peso de uma unidade/fatia (g, > 0). Uma melancia inteira cabe. */
export const USER_FOOD_UNIT_WEIGHT_MAX_GRAMS = 5_000;

/** Quantidade de uma porção cadastrada (g ou ml, > 0). */
export const USER_FOOD_SERVING_AMOUNT_MAX = USER_FOOD_UNIT_WEIGHT_MAX_GRAMS;

/**
 * Densidade (g/ml) aceita: do pó mais leve (≈ 0,1, pipoca/flocos) a bem
 * acima do mel (≈ 1,4) e do xarope de glicose (≈ 1,5).
 */
export const USER_FOOD_DENSITY_MIN_G_PER_ML = 0.1;
export const USER_FOOD_DENSITY_MAX_G_PER_ML = 3;

/**
 * Macros por 100 ml: 100 ml pesam no máximo 100 × densidade máxima, então o
 * teto é o de 100 g vezes USER_FOOD_DENSITY_MAX_G_PER_ML (o mel tem ≈ 115 g
 * de carbo em 100 ml). Com densidade informada, P + C + G ≤ 100 × densidade
 * (+ a folga).
 */
export const USER_FOOD_MACRO_PER_100ML_MAX = USER_FOOD_MACRO_PER_100_MAX * USER_FOOD_DENSITY_MAX_G_PER_ML;
export const USER_FOOD_CALORIES_PER_100ML_MAX = USER_FOOD_CALORIES_PER_100_MAX * USER_FOOD_DENSITY_MAX_G_PER_ML;

/** Quantidade de um item (> 0): a mesma do item do FoodLog. */
export const DIET_ITEM_QUANTITY_MAX = NUTRIENT_LIMITS.quantityMax;

/** Gramas/ml resolvidos de um item (> 0): o mesmo teto do FoodLog. */
export const DIET_RESOLVED_AMOUNT_MAX = NUTRIENT_LIMITS.resolvedAmountMax;

/**
 * Menor quantidade resolvida (g ou ml) aceita: a menor que sobrevive a
 * roundNutrient (1 casa) sem virar 0 — o FoodLog exige resolvedGrams/ml > 0.
 */
export const DIET_RESOLVED_AMOUNT_MIN = 0.1;

/** Tamanho dos ids estáveis da dieta (refeição, opção, item, tipo de dia, porção). */
export const DIET_ID_MAX_LENGTH = NUTRIENT_LIMITS.reservedIdMaxLength;

/**
 * Totais informados de uma opção (formato 2) e itens "só total": o teto de um
 * item do FoodLog — a opção vira um registro com esses valores.
 */
export const DIET_OPTION_CALORIES_MAX = NUTRIENT_LIMITS.itemCaloriesMax;
export const DIET_OPTION_MACRO_GRAMS_MAX = NUTRIENT_LIMITS.itemMacroGramsMax;

/**
 * Metas declaradas da dieta (formato 1): as MESMAS faixas de validação das
 * metas do perfil (schemas/user.ts), para a meta da dieta poder virar a meta
 * do dia sem cair fora da faixa (N3.4).
 */
export const DIET_TARGET_RANGES = {
  calories: { min: DAILY_CALORIE_TARGET_MIN, max: DAILY_CALORIE_TARGET_MAX },
  protein: { min: DAILY_PROTEIN_TARGET_VALIDATION_MIN, max: DAILY_PROTEIN_TARGET_VALIDATION_MAX },
  carbs: { min: DAILY_CARB_TARGET_MIN, max: DAILY_CARB_TARGET_MAX },
  fat: { min: DAILY_FAT_TARGET_MIN, max: DAILY_FAT_TARGET_MAX },
} as const;

// ─── Paginação (GET /user-foods e GET /saved-meals) ──────────────────────────

/** Primeira página (page começa em 1, como nos históricos). */
export const DIET_LIST_FIRST_PAGE = 1;
export const DIET_LIST_PAGE_SIZE_DEFAULT = 20;
export const DIET_LIST_PAGE_SIZE_MAX = 50;

// ─── Tempos das telas (CP-N3.2) ───────────────────────────────────────────────

/**
 * Espera depois da última tecla antes de buscar em GET /user-foods (FoodPicker
 * e Meus alimentos). 300 ms: digitação contínua (≈ 150–250 ms entre teclas)
 * não dispara uma busca por letra (limite de 120 req/min por pessoa na API),
 * e a lista ainda parece responder na hora.
 */
export const DIET_SEARCH_DEBOUNCE_MS = 300;

/**
 * Timeout do app no PUT /diet-plan (as outras rotas usam DEFAULT_API_TIMEOUT_MS
 * = 10 s no app). O corpo pode chegar a DIET_PLAN_BODY_MAX_BYTES (512 KB: em
 * rede móvel lenta o envio sozinho leva vários segundos) e o servidor carrega
 * os alimentos, recalcula a dieta inteira e grava numa transação que pode ser
 * repetida (WriteConflict). Não chama IA, então fica abaixo do timeout das
 * rotas de IA (AI_CLIENT_TIMEOUT_MS, 45–100 s): 30 s = 3× o padrão. Um
 * timeout que chegou ao servidor é tratado no app (C1: GET e comparar antes
 * de mostrar conflito).
 */
export const DIET_PLAN_SAVE_TIMEOUT_MS = 30_000;

// ─── Exibição (CP-N3.2) ───────────────────────────────────────────────────────

/**
 * Casas decimais da QUANTIDADE de um item nas telas e campos (risco G1: nunca
 * 3+). A quantidade é o que a pessoa digita (1,25 xícara); 2 casas cobrem
 * frações comuns (¼ = 0,25) sem mostrar ruído de ponto flutuante.
 */
export const DIET_QUANTITY_DECIMALS = 2;

/**
 * Casas decimais dos macros em gramas nas telas. Igual à precisão com que a
 * API arredonda e grava os nutrientes (roundNutrient: 1 casa), para a tela não
 * mostrar um dígito que o servidor não guarda.
 */
export const DIET_MACRO_DECIMALS = 1;

// ─── Marcar refeição da dieta (CP-N3.3) ───────────────────────────────────────

/**
 * Card "Hoje" da Home: quantas refeições do tipo de dia de hoje ele mostra
 * (pendentes primeiro, por horário). O resto fica no "Ver todas" (Diário).
 */
export const HOME_TODAY_CARD_MAX_MEALS = 4;

/**
 * Decisão 7 do CP-N3.3 — o evento meal_marked manda on_time = true quando a
 * refeição é marcada até este tanto de minutos DEPOIS do horário dela
 * (isMealMarkedOnTime, dietMarking.ts).
 */
export const MEAL_ON_TIME_WINDOW_MINUTES = 60;

/**
 * Porções da marcação (¼ ½ ¾ inteira). São os MESMOS valores da parte bebida
 * do blend: a mesma lista (mesmo objeto), não uma cópia — o teste confere.
 */
export const DIET_PORTION_FRACTIONS = BLEND_PORTION_FRACTIONS;
export type DietPortionFraction = (typeof DIET_PORTION_FRACTIONS)[number];

/** A porção inteira (o padrão da marcação sem portionFraction). */
export const DIET_PORTION_FULL: DietPortionFraction = 1;

/** Status de uma marcação: comi (eaten), pulei (skipped), comi diferente (deviated). */
export const DIET_MARK_STATUSES = FOOD_LOG_STATUSES;
export type DietMarkStatus = (typeof DIET_MARK_STATUSES)[number];

/**
 * Decisão 1 do CP-N3.3 — uma marcação por refeição por dia: marcar de novo
 * SUBSTITUI o registro, cujo clientRequestId fica o da 1ª marcação. Os ids
 * das marcações seguintes ficam em FoodLog.markRequestIds (o reenvio de
 * qualquer um deles devolve o estado atual sem aplicar nada), guardando só os
 * últimos DIET_MARK_REQUEST_IDS_MAX ($push com $slice). Um id mais antigo que
 * isso ainda é barrado pelo clientMarkedAt (marcação mais velha que a
 * gravada não se aplica). 20 cobre um dia de trocas de porção/opção com
 * folga sem deixar o documento crescer sem fim.
 */
export const DIET_MARK_REQUEST_IDS_MAX = 20;

/**
 * Folga do relógio do aparelho para clientMarkedAt (instante do toque): no
 * futuro além disto, vale a hora do servidor. A MESMA folga do completedAt do
 * blend (BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES, planLimits.ts).
 */
export const DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES = BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES;

/** Itens de "Comi algo diferente": o mesmo teto de uma opção da dieta (vira UM registro). */
export const DIET_DEVIATION_ITEMS_MAX = DIET_ITEMS_PER_OPTION_MAX;

// ─── Listas fechadas ──────────────────────────────────────────────────────────

/** Base dos macros de um alimento (decisão: informados UMA vez, numa base). */
export const USER_FOOD_BASES = ['per_100g', 'per_100ml', 'per_unit'] as const;
export type UserFoodBase = (typeof USER_FOOD_BASES)[number];

/** Estado do alimento (cru, cozido, seco, pronto). Opcional. */
export const USER_FOOD_STATES = ['raw', 'cooked', 'dry', 'ready'] as const;
export type UserFoodState = (typeof USER_FOOD_STATES)[number];

/** De onde vieram os macros do alimento. */
export const USER_FOOD_ORIGINS = ['manual', 'label', 'ai', 'import'] as const;
export type UserFoodOrigin = (typeof USER_FOOD_ORIGINS)[number];

/** Quem montou a dieta. */
export const DIET_AUTHORS = ['nutritionist', 'self'] as const;
export type DietAuthor = (typeof DIET_AUTHORS)[number];

/**
 * Situação de uma VERSÃO da dieta: 'active' (a que vale hoje), 'superseded'
 * (trocada por uma versão nova), 'deactivated' (a pessoa ficou sem dieta).
 */
export const DIET_PLAN_STATUSES = ['active', 'superseded', 'deactivated'] as const;
export type DietPlanStatus = (typeof DIET_PLAN_STATUSES)[number];

/**
 * Item de uma opção da dieta ou de uma refeição salva:
 * 'food' = alimento de Meus alimentos + quantidade + unidade (formato 3);
 * 'total' = nome + macros já somados ("Frango grelhado: 300 kcal…").
 */
export const DIET_ITEM_KINDS = ['food', 'total'] as const;
export type DietItemKind = (typeof DIET_ITEM_KINDS)[number];

/**
 * Rótulos de opção da dieta. Lista PRÓPRIA (MEAL_OPTIONS e o evento
 * meal_marked ficam como estão): hoje é MEAL_OPTIONS sem 'other'. O
 * `satisfies` garante que todo rótulo também existe em MEAL_OPTIONS.
 */
export const DIET_OPTION_LABELS = ['a', 'b', 'c'] as const satisfies readonly Exclude<MealOption, 'other'>[];
export type DietOptionLabel = (typeof DIET_OPTION_LABELS)[number];

/**
 * Id do tipo de dia PADRÃO ("todos os dias"). Toda dieta tem um, sempre com
 * weekdays vazio: ele cobre os dias da semana que nenhum outro tipo cobre.
 */
export const DIET_DEFAULT_DAY_TYPE_ID = 'all_days';

/**
 * Dias da semana na convenção ISO 8601: 1 = segunda … 7 = domingo.
 * ATENÇÃO: DIFERENTE do Date.getDay()/getUTCDay() (0 = domingo). Use sempre
 * localDateWeekday (dates/) para tirar o dia da semana de um LocalDate.
 */
export const ISO_WEEKDAY_MONDAY = 1;
export const ISO_WEEKDAY_SUNDAY = 7;
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * Por que uma quantidade não vira gramas/ml (resolveAmount):
 * • invalid_quantity — não finita, ≤ 0 ou acima de DIET_ITEM_QUANTITY_MAX;
 * • unit_not_applicable — unidade fora de FOOD_UNITS;
 * • needs_density — precisa passar de ml para g (ou de g para ml) e o
 *   alimento não tem densidade (NUNCA 1:1);
 * • needs_unit_weight — unidade/fatia (ou g/ml num alimento por unidade) sem
 *   o peso da unidade;
 * • serving_not_found — unidade 'serving' sem porção com esse id;
 * • invalid_food — macros da base não finitos ou negativos, ou base desconhecida;
 * • amount_out_of_range — gramas/ml resolvidos fora de
 *   [DIET_RESOLVED_AMOUNT_MIN, DIET_RESOLVED_AMOUNT_MAX];
 * • exceeds_item_limits — o item calculado passa dos tetos de um item do
 *   FoodLog (NUTRIENT_LIMITS.itemCaloriesMax / itemMacroGramsMax): não daria
 *   para marcar (N3.3). A API recusa no PUT/POST.
 */
export const DIET_AMOUNT_ERROR_CODES = [
  'invalid_quantity',
  'unit_not_applicable',
  'needs_density',
  'needs_unit_weight',
  'serving_not_found',
  'invalid_food',
  'amount_out_of_range',
  'exceeds_item_limits',
] as const;
export type DietAmountErrorCode = (typeof DIET_AMOUNT_ERROR_CODES)[number];

/**
 * CP-N3.2 — Erros de resolveAmount que dizem que a UNIDADE não serve para o
 * alimento (o seletor esconde a unidade). Os outros (invalid_quantity,
 * amount_out_of_range, exceeds_item_limits) dependem da QUANTIDADE digitada:
 * a unidade aparece e o campo de quantidade mostra o motivo.
 */
export const DIET_UNIT_BLOCKING_ERROR_CODES = [
  'unit_not_applicable',
  'needs_density',
  'needs_unit_weight',
  'serving_not_found',
  'invalid_food',
] as const satisfies readonly DietAmountErrorCode[];

/** Sistema de unidades da conta: a MESMA lista do unitSystem de schemas/user.ts. */
export const DIET_UNIT_SYSTEMS = USER_UNIT_SYSTEMS;
export type DietUnitSystem = (typeof DIET_UNIT_SYSTEMS)[number];

/**
 * CP-N3.2 (decisão 4) — Unidade padrão ao adicionar um alimento, pela conta:
 * métrico → g, imperial → oz. Se a de massa não resolve (por 100 ml sem
 * densidade), a de volume do mesmo sistema (ml / fl oz); senão, a primeira de
 * FOOD_UNITS que resolve (defaultUnitFor, dietUnits.ts).
 */
export const DIET_DEFAULT_UNITS_BY_SYSTEM = {
  metric: ['g', 'ml'],
  imperial: ['oz', 'fl_oz'],
} as const satisfies Record<DietUnitSystem, readonly FoodUnit[]>;

/**
 * Por que um item ficou SEM CONTA (campo `unresolved`): os da conta + alimento
 * que não existe mais. O alimento pode ter mudado depois (densidade
 * removida, porção apagada): o item fica fora da soma, nunca lança.
 */
export const DIET_ITEM_PROBLEM_CODES = [...DIET_AMOUNT_ERROR_CODES, 'food_missing'] as const;
export type DietItemProblemCode = (typeof DIET_ITEM_PROBLEM_CODES)[number];

/** De onde vem o total de uma opção. */
export const DIET_OPTION_TOTAL_SOURCES = ['items', 'totals', 'empty'] as const;
export type DietOptionTotalSource = (typeof DIET_OPTION_TOTAL_SOURCES)[number];

/** De onde vem o total do dia de um tipo de dia. */
export const DIET_DAY_TOTAL_SOURCES = ['meals', 'declared_targets', 'none'] as const;
export type DietDayTotalSource = (typeof DIET_DAY_TOTAL_SOURCES)[number];

// ─── Tudo junto (como PLAN_LIMITS) ────────────────────────────────────────────

export const DIET_LIMITS = {
  mealsMax: DIET_MEALS_MAX,
  optionsPerMealMax: DIET_OPTIONS_PER_MEAL_MAX,
  itemsPerOptionMax: DIET_ITEMS_PER_OPTION_MAX,
  savedMealItemsMax: SAVED_MEAL_ITEMS_MAX,
  userFoodServingsMax: USER_FOOD_SERVINGS_MAX,
  dayTypesMax: DIET_DAY_TYPES_MAX,
  userFoodsTotalMax: USER_FOODS_TOTAL_MAX,
  savedMealsTotalMax: SAVED_MEALS_TOTAL_MAX,
  planBodyMaxBytes: DIET_PLAN_BODY_MAX_BYTES,
  listMinLength: DIET_LIST_MIN_LENGTH,
  textMinLength: DIET_TEXT_MIN_LENGTH,
  userFoodNameMaxLength: USER_FOOD_NAME_MAX_LENGTH,
  userFoodBrandMaxLength: USER_FOOD_BRAND_MAX_LENGTH,
  userFoodServingLabelMaxLength: USER_FOOD_SERVING_LABEL_MAX_LENGTH,
  mealNameMaxLength: DIET_MEAL_NAME_MAX_LENGTH,
  dayTypeNameMaxLength: DIET_DAY_TYPE_NAME_MAX_LENGTH,
  savedMealNameMaxLength: SAVED_MEAL_NAME_MAX_LENGTH,
  userFoodSearchMaxLength: USER_FOOD_SEARCH_MAX_LENGTH,
  userFoodMacroPer100Max: USER_FOOD_MACRO_PER_100_MAX,
  userFoodCaloriesPer100Max: USER_FOOD_CALORIES_PER_100_MAX,
  userFoodMacroPer100MlMax: USER_FOOD_MACRO_PER_100ML_MAX,
  userFoodCaloriesPer100MlMax: USER_FOOD_CALORIES_PER_100ML_MAX,
  userFoodMacroSumToleranceGrams: USER_FOOD_MACRO_SUM_TOLERANCE_GRAMS,
  userFoodPerUnitCaloriesMax: USER_FOOD_PER_UNIT_CALORIES_MAX,
  userFoodPerUnitMacroGramsMax: USER_FOOD_PER_UNIT_MACRO_GRAMS_MAX,
  userFoodUnitWeightMaxGrams: USER_FOOD_UNIT_WEIGHT_MAX_GRAMS,
  userFoodServingAmountMax: USER_FOOD_SERVING_AMOUNT_MAX,
  userFoodDensityMinGPerMl: USER_FOOD_DENSITY_MIN_G_PER_ML,
  userFoodDensityMaxGPerMl: USER_FOOD_DENSITY_MAX_G_PER_ML,
  itemQuantityMax: DIET_ITEM_QUANTITY_MAX,
  resolvedAmountMin: DIET_RESOLVED_AMOUNT_MIN,
  resolvedAmountMax: DIET_RESOLVED_AMOUNT_MAX,
  idMaxLength: DIET_ID_MAX_LENGTH,
  optionCaloriesMax: DIET_OPTION_CALORIES_MAX,
  optionMacroGramsMax: DIET_OPTION_MACRO_GRAMS_MAX,
  listFirstPage: DIET_LIST_FIRST_PAGE,
  listPageSizeDefault: DIET_LIST_PAGE_SIZE_DEFAULT,
  listPageSizeMax: DIET_LIST_PAGE_SIZE_MAX,
  userFoodBaseAmount: USER_FOOD_BASE_AMOUNT,
} as const;
