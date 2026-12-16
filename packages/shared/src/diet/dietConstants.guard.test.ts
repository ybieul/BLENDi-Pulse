// CP-N3.1 — Fonte única da dieta (decisão 8: nada hardcoded): valores atuais,
// invariantes entre limites e um guarda que falha se uma conversão ou um
// limite da dieta aparecer como número solto fora de diet/dietConstants.ts.
// Rodar com: pnpm --filter @blendi/shared test
//
// ── O que é varrido ──────────────────────────────────────────────────────────
// Código (sem comentários) de apps/api/src, apps/mobile/src e
// packages/shared/src; ficam fora *.test.ts(x) (testes de tabela usam valores
// LITERAIS conferidos à mão de propósito — pegam regressão melhor que
// recalcular com as constantes), *.d.ts, node_modules e dist.
// 1. Em TODO arquivo: as conversões (onça 28,3…, fl oz 29,57…, xícara
//    americana 236,…, colheres americanas 14,78…/4,92…, ml→fl oz 0,0338…,
//    "× 240"/"÷ 240") e redeclaração de constante de conversão com número.
// 2. Em ARQUIVO DE DIETA (caminho com diet/, dietPlan, userFood, savedMeal,
//    user-food, saved-meal, diet-plan — ou que importa símbolo da dieta):
//    .max()/.min() com número ≥ 2, constante local de limite/tamanho com
//    número, .default() com número ≥ 2, mapa unidade → número (cup: 240) e
//    "× 100"/"÷ 100" (base por 100 g/ml).
// Números como 4, 5, 10, 12, 30 são comuns demais para varrer no app inteiro:
// por isso os limites só são procurados em arquivos de dieta.
//
// ── Exceções justificadas (código que já existia, CP aditivo) ───────────────
// • packages/shared/src/blenderLimits.ts — FONTE do fl oz (ML_PER_US_FLUID_OUNCE).
// • packages/shared/src/diet/dietConstants.ts — a fonte da dieta.
// • apps/api/src/utils/recipeVolume.utils.ts — parser das receitas da IA
//   (CP-B3): medidas americanas EXATAS (cup 236,6, tbsp 14,787, tsp 4,929,
//   oz 28,35), outro domínio que a "xícara de rótulo" de 240 ml da dieta.
// • apps/api/src/utils/recipeText.utils.ts — ML_PER_US_CUP 236,6, mesmo parser.
// • apps/api/src/services/notificationContent.service.ts — ml → fl oz das
//   notificações de água (0,033814), anterior ao CP.
// • Os 240 de MeScreen (atraso), FavoriteCard/RecipeCard (timeout),
//   AchievementShareCard (largura), ShareFormatSheet (mola) e
//   dailyRecipes.data (kcal) não são conversão e não casam com os padrões.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_ITEMS_PER_OPTION_MAX,
  DIET_LIMITS,
  DIET_OPTIONS_PER_MEAL_MAX,
  DIET_OPTION_LABELS,
  DIET_RESOLVED_AMOUNT_MIN,
  DIET_UNIT_CONVERSIONS,
  FREE_SAVED_MEALS,
  FREE_USER_FOODS,
  MEAL_OPTIONS,
  NUTRIENT_LIMITS,
  SAVED_MEALS_TOTAL_MAX,
  SAVED_MEAL_ITEMS_MAX,
  USER_FOODS_TOTAL_MAX,
  USER_FOOD_NAME_MAX_LENGTH,
  WEEKDAYS,
  reservedIdSchema,
  roundNutrient,
} from '../index';

const REPO = join(__dirname, '..', '..', '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist') return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

/** Código sem os comentários (um comentário pode citar o número). */
function withoutComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

const files = ['apps/api/src', 'apps/mobile/src', 'packages/shared/src'].flatMap(dir =>
  sourceFiles(join(REPO, dir)).map(path => ({
    path: relative(REPO, path),
    code: withoutComments(readFileSync(path, 'utf8')),
  }))
);

const SOURCE = 'packages/shared/src/diet/dietConstants.ts';

type Rule = { label: string; pattern: RegExp; except?: string[] };

const CONVERSION_RULES: Rule[] = [
  { label: 'onça em gramas (28,3…)', pattern: /\b28\.3\d*\b/, except: [SOURCE, 'apps/api/src/utils/recipeVolume.utils.ts'] },
  { label: 'fl oz em ml (29,57…)', pattern: /\b29\.57\d*\b/, except: [SOURCE, 'packages/shared/src/blenderLimits.ts'] },
  {
    label: 'xícara americana (236,…)',
    pattern: /\b236\.\d+\b/,
    except: ['apps/api/src/utils/recipeVolume.utils.ts', 'apps/api/src/utils/recipeText.utils.ts'],
  },
  { label: 'colher americana (14,78… / 4,92…)', pattern: /\b(14\.78\d*|4\.92\d*)\b/, except: ['apps/api/src/utils/recipeVolume.utils.ts'] },
  { label: 'ml → fl oz (0,0338…)', pattern: /\b0\.0338\d*\b/, except: ['apps/api/src/services/notificationContent.service.ts'] },
  { label: 'conta com 240 (xícara)', pattern: /[*/]\s*240\b|\b240\s*[*/]/, except: [SOURCE] },
  {
    label: 'constante de conversão redeclarada com número',
    pattern: /\b(GRAMS_PER_OUNCE|ML_PER_CUP|ML_PER_TABLESPOON|ML_PER_TEASPOON|ML_PER_US_FLUID_OUNCE|ML_PER_US_CUP|FLUID_OUNCES_PER_MILLILITER)\s*[:=]\s*\d/,
    except: [
      SOURCE,
      'packages/shared/src/blenderLimits.ts',
      'apps/api/src/utils/recipeText.utils.ts',
      'apps/api/src/services/notificationContent.service.ts',
    ],
  },
];

const DIET_FILE_RULES: Rule[] = [
  { label: '.max()/.min() com número (use DIET_LIMITS)', pattern: /\.(max|min)\(\s*(?![01]\b)\d/ },
  { label: 'constante local de limite/tamanho com número', pattern: /\b\w*(MAX|MIN|LIMIT|Max|Min|Limit|LENGTH|Length|SIZE|Size)\w*\s*[:=]\s*\d/ },
  { label: '.default() com número', pattern: /\.default\(\s*(?![01]\b)\d/ },
  { label: 'mapa unidade → número', pattern: /\b(cup|tbsp|tsp|oz|fl_oz)['"]?\s*:\s*\d|case\s+['"](cup|tbsp|tsp|oz|fl_oz)['"]\s*:\s*return\s+\d/ },
  { label: 'conta com 100 (use USER_FOOD_BASE_AMOUNT)', pattern: /[*/]\s*100\b/ },
];

const DIET_PATH = /(^|\/)diet\/|dietPlan|DietPlan|userFood|UserFood|savedMeal|SavedMeal|user-food|saved-meal|diet-plan/;
const DIET_SYMBOLS =
  /\b(DIET_LIMITS|DIET_UNIT_CONVERSIONS|resolveAmount|computeItemNutrients|computeOptionTotals|computeMealTotals|computeDietPlanTotals|putDietPlanSchema|createUserFoodSchema|updateUserFoodSchema|createSavedMealSchema|updateSavedMealSchema)\b/;

function isDietFile(file: { path: string; code: string }): boolean {
  return file.path !== SOURCE && (DIET_PATH.test(file.path) || DIET_SYMBOLS.test(file.code));
}

function hits(rules: Rule[], list: Array<{ path: string; code: string }>): string[] {
  return list.flatMap(({ path, code }) =>
    rules.filter(({ pattern, except }) => !(except ?? []).includes(path) && pattern.test(code)).map(({ label }) => `${path}: ${label}`)
  );
}

describe('CP-N3.1 — constantes da dieta', () => {
  it('valores atuais (mudar aqui muda o que a dieta aceita)', () => {
    assert.deepEqual(DIET_UNIT_CONVERSIONS, {
      gramsPerOunce: 28.3495,
      mlPerUsFluidOunce: 29.5735,
      mlPerCup: 240,
      mlPerTablespoon: 15,
      mlPerTeaspoon: 5,
    });
    assert.deepEqual(DIET_LIMITS, {
      mealsMax: 12,
      optionsPerMealMax: 3,
      itemsPerOptionMax: 30,
      savedMealItemsMax: 30,
      userFoodServingsMax: 10,
      dayTypesMax: 4,
      userFoodsTotalMax: 2000,
      savedMealsTotalMax: 500,
      planBodyMaxBytes: 524_288,
      listMinLength: 1,
      textMinLength: 1,
      userFoodNameMaxLength: 80,
      userFoodBrandMaxLength: 60,
      userFoodServingLabelMaxLength: 40,
      mealNameMaxLength: 40,
      dayTypeNameMaxLength: 30,
      savedMealNameMaxLength: 60,
      userFoodSearchMaxLength: 80,
      userFoodMacroPer100Max: 100,
      userFoodCaloriesPer100Max: 900,
      userFoodMacroPer100MlMax: 300,
      userFoodCaloriesPer100MlMax: 2700,
      userFoodMacroSumToleranceGrams: 2,
      userFoodPerUnitCaloriesMax: 5000,
      userFoodPerUnitMacroGramsMax: 500,
      userFoodUnitWeightMaxGrams: 5000,
      userFoodServingAmountMax: 5000,
      userFoodDensityMinGPerMl: 0.1,
      userFoodDensityMaxGPerMl: 3,
      itemQuantityMax: 10_000,
      resolvedAmountMin: 0.1,
      resolvedAmountMax: 100_000,
      idMaxLength: 64,
      optionCaloriesMax: 5000,
      optionMacroGramsMax: 500,
      listFirstPage: 1,
      listPageSizeDefault: 20,
      listPageSizeMax: 50,
      userFoodBaseAmount: 100,
    });
    assert.deepEqual([...WEEKDAYS], [1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual([...DIET_OPTION_LABELS], ['a', 'b', 'c']);
  });

  it('invariantes entre limites', () => {
    // Opções: cada uma tem rótulo próprio (decisão 7 pede 5 — pendente com o Gabriel).
    assert.ok(DIET_OPTIONS_PER_MEAL_MAX <= DIET_OPTION_LABELS.length);
    for (const label of DIET_OPTION_LABELS) assert.ok((MEAL_OPTIONS as readonly string[]).includes(label), label);
    // Uma opção / refeição salva vira UM registro no FoodLog.
    assert.ok(DIET_ITEMS_PER_OPTION_MAX <= NUTRIENT_LIMITS.itemsPerLogMax);
    assert.ok(SAVED_MEAL_ITEMS_MAX <= NUTRIENT_LIMITS.itemsPerLogMax);
    // O nome do alimento vira o nome do item do FoodLog.
    assert.ok(USER_FOOD_NAME_MAX_LENGTH <= NUTRIENT_LIMITS.itemNameMaxLength);
    // O mínimo resolvido sobrevive ao arredondamento (FoodLog exige > 0).
    assert.equal(roundNutrient(DIET_RESOLVED_AMOUNT_MIN), DIET_RESOLVED_AMOUNT_MIN);
    assert.ok(DIET_RESOLVED_AMOUNT_MIN > 0);
    // O teto geral nunca corta antes do grátis.
    assert.ok(FREE_USER_FOODS <= USER_FOODS_TOTAL_MAX);
    assert.ok(FREE_SAVED_MEALS <= SAVED_MEALS_TOTAL_MAX);
    assert.ok(DIET_LIMITS.listPageSizeDefault <= DIET_LIMITS.listPageSizeMax);
    assert.ok(reservedIdSchema.safeParse(DIET_DEFAULT_DAY_TYPE_ID).success);
  });
});

describe('CP-N3.1 — guarda contra número solto da dieta', () => {
  it('o guarda enxerga a API, o app e o shared (e acha os arquivos de dieta)', () => {
    assert.ok(files.some(file => file.path.startsWith('apps/api/src/controllers/')));
    assert.ok(files.some(file => file.path.startsWith('apps/mobile/src/screens/')));
    assert.ok(files.some(file => file.path === SOURCE));
    const dietFiles = files.filter(isDietFile).map(file => file.path);
    assert.ok(dietFiles.includes('packages/shared/src/diet/dietMath.ts'));
    assert.ok(dietFiles.includes('packages/shared/src/schemas/diet.ts'));
    assert.ok(!dietFiles.includes('apps/mobile/src/screens/onboarding/OnboardingDietScreen.tsx'));
  });

  it('o guarda pega os padrões', () => {
    const conversions = [
      'const grams = ounces * 28.3495;',
      'const ml = flOz * 29.5735;',
      'const ml = cups * 240;',
      'const GRAMS_PER_OUNCE = 28;',
    ];
    for (const code of conversions) {
      assert.ok(hits(CONVERSION_RULES, [{ path: 'apps/api/src/x.ts', code }]).length > 0, code);
    }
    const dietCode = [
      "meals: z.array(meal).max(12, 'errors.validation.too_long')",
      'const MAX_SERVINGS = 10;',
      'limit: z.number().default(20)',
      'const ML = { cup: 240, tbsp: 15 };',
      "case 'tbsp': return 15;",
      'const factor = grams / 100;',
    ];
    for (const code of dietCode) {
      assert.ok(hits(DIET_FILE_RULES, [{ path: 'apps/api/src/models/UserFood.ts', code }]).length > 0, code);
    }
    assert.deepEqual(hits(DIET_FILE_RULES, [{ path: 'apps/api/src/models/UserFood.ts', code: ".min(1, 'x').max(DIET_MEALS_MAX)" }]), []);
  });

  it('nenhuma conversão solta em lugar nenhum', () => {
    assert.deepEqual(hits(CONVERSION_RULES, files), []);
  });

  it('nenhum limite solto nos arquivos de dieta', () => {
    assert.deepEqual(hits(DIET_FILE_RULES, files.filter(isDietFile)), []);
  });

  it('o shared usa a fonte única', () => {
    // CP-N3.1 — a API (modelos, serviços, controllers e o parser de corpo de
    // /user-foods, /saved-meals, /diet-plan) também, como em planLimits.test.ts.
    const uses: Record<string, string[]> = {
      'apps/api/src/models/UserFood.ts': ['USER_FOOD_SERVINGS_MAX', 'USER_FOOD_NAME_MAX_LENGTH', 'USER_FOOD_BASES'],
      'apps/api/src/models/SavedMeal.ts': ['SAVED_MEAL_ITEMS_MAX', 'SAVED_MEAL_NAME_MAX_LENGTH'],
      'apps/api/src/models/DietPlan.ts': [
        'DIET_MEALS_MAX',
        'DIET_OPTIONS_PER_MEAL_MAX',
        'DIET_ITEMS_PER_OPTION_MAX',
        'DIET_DAY_TYPES_MAX',
        'DIET_PLAN_STATUSES',
      ],
      'apps/api/src/models/dietItemSchema.ts': ['DIET_ITEM_QUANTITY_MAX', 'DIET_ID_MAX_LENGTH'],
      'apps/api/src/middlewares/dietPlanBody.ts': ['DIET_PLAN_BODY_MAX_BYTES'],
      'apps/api/src/services/userFood.service.ts': ['USER_FOODS_TOTAL_MAX', 'userFoodConsistencyIssues', 'normalizeFoodName'],
      'apps/api/src/services/savedMeal.service.ts': ['SAVED_MEALS_TOTAL_MAX', 'computeOptionTotals', 'buildDietItemResponse'],
      'apps/api/src/services/dietPlan.service.ts': ['computeDietPlanTotals', 'buildDietItemResponse', 'FUTURE_DATE_SLACK_DAYS'],
      'apps/api/src/controllers/userFood.controller.ts': ['createUserFoodSchema', 'updateUserFoodSchema', 'userFoodListQuerySchema'],
      'apps/api/src/controllers/savedMeal.controller.ts': ['createSavedMealSchema', 'updateSavedMealSchema', 'savedMealListQuerySchema'],
      'apps/api/src/controllers/dietPlan.controller.ts': ['putDietPlanSchema', 'dietPlanQuerySchema'],
      'packages/shared/src/diet/dietMath.ts': ['DIET_UNIT_CONVERSIONS', 'USER_FOOD_BASE_AMOUNT', 'DIET_RESOLVED_AMOUNT_MAX'],
      'packages/shared/src/schemas/diet.ts': [
        'DIET_MEALS_MAX',
        'DIET_OPTIONS_PER_MEAL_MAX',
        'DIET_ITEMS_PER_OPTION_MAX',
        'USER_FOOD_SERVINGS_MAX',
        'DIET_DAY_TYPES_MAX',
      ],
    };
    for (const [path, names] of Object.entries(uses)) {
      const file = files.find(item => item.path === path);
      assert.ok(file, path);
      for (const name of names) assert.match(file.code, new RegExp(`\\b${name}\\b`), `${path} não usa ${name}`);
    }
  });
});
