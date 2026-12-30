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
//    CP-N3.3: também marcar refeição (dietMeal…, dietMark…, dietDay…,
//    userFoodLog) e quem importa as funções/constantes da marcação (cópia
//    com vínculo, FoodLog, app). No app, delayLongPress com número também
//    é pego (use o padrão do Pressable ou uma constante).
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
  BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES,
  BLEND_PORTION_FRACTIONS,
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_DEFAULT_UNITS_BY_SYSTEM,
  DIET_DEVIATION_ITEMS_MAX,
  DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES,
  DIET_MARK_REQUEST_IDS_MAX,
  DIET_MEALS_MAX,
  DIET_PORTION_FRACTIONS,
  DIET_PORTION_FULL,
  HOME_TODAY_CARD_MAX_MEALS,
  MEAL_ON_TIME_WINDOW_MINUTES,
  DIET_MACRO_DECIMALS,
  DIET_PLAN_SAVE_TIMEOUT_MS,
  DIET_QUANTITY_DECIMALS,
  DIET_SEARCH_DEBOUNCE_MS,
  DIET_UNIT_BLOCKING_ERROR_CODES,
  KCAL_PER_GRAM_CARBS,
  KCAL_PER_GRAM_FAT,
  KCAL_PER_GRAM_PROTEIN,
  PERCENT_SCALE,
  DIET_ITEMS_PER_OPTION_MAX,
  DIET_LIMITS,
  DIET_OPTIONS_PER_MEAL_MAX,
  DIET_OPTION_LABELS,
  DIET_RESOLVED_AMOUNT_MIN,
  DIET_UNIT_CONVERSIONS,
  DIET_UNIT_SYSTEMS,
  FREE_SAVED_MEALS,
  FREE_USER_FOODS,
  MEAL_OPTIONS,
  NUTRIENT_LIMITS,
  SAVED_MEALS_TOTAL_MAX,
  SAVED_MEAL_ITEMS_MAX,
  USER_FOODS_TOTAL_MAX,
  USER_FOOD_NAME_MAX_LENGTH,
  USER_UNIT_SYSTEMS,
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
  {
    label: 'colher americana (14,78… / 4,92…)',
    pattern: /\b(14\.78\d*|4\.92\d*)\b/,
    // CP-R3: o "G" oficial do Google (caminhos do SVG da marca) tem
    // coordenadas como 14.78 — desenho, não conversão de medida.
    except: ['apps/api/src/utils/recipeVolume.utils.ts', 'apps/mobile/src/components/ui/GoogleSignInButton.tsx'],
  },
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

// CP-N3.2 — Telas da dieta no app: medida de layout com número solto
// (minHeight: 44, size={20}, padding: 12, opacity: 0.45…) — use os tokens do
// tema (sizes, spacing, borderRadius, opacities). 0 e flex não contam.
const MOBILE_DIET_LAYOUT_RULES: Rule[] = [
  {
    label: 'medida de layout com número (use os tokens do tema)',
    pattern:
      /\b(width|height|minWidth|minHeight|maxWidth|maxHeight|padding\w*|margin\w*|gap|rowGap|columnGap|borderRadius|border\w*Width|lineHeight|letterSpacing|top|left|right|bottom|size|opacity|elevation)\s*[:=]\s*\{?\s*(?!0(?![.\d]))\d/,
  },
  // CP-N3.2 (correções da auditoria) — buracos que a regra acima deixava passar.
  {
    label: 'medida de layout com número (traço, sombra, camada)',
    pattern: /\b(stroke\w*|shadow\w*|zIndex)\s*[:=]\s*\{?\s*-?(?!0(?![.\d]))\d/,
  },
  { label: 'flex/flexBasis/flexGrow/flexShrink com número diferente de 0 e 1', pattern: /\bflex(Grow|Shrink|Basis)?\s*[:=]\s*\{?\s*(?![01](?![.\d]))\d/ },
  { label: 'porcentagem em texto (use layoutFractions)', pattern: /['"`]-?\d+(\.\d+)?%['"`]/ },
  { label: 'numberOfLines com número (use textLines)', pattern: /\bnumberOfLines\s*[:=]\s*\{?\s*\d/ },
  { label: 'maxLength com número (use as constantes DIET_*/USER_FOOD_*)', pattern: /\bmaxLength\s*=\s*\{\s*\d/ },
  // CP-N3.3 — toque longo da marcação: sem número solto (padrão do Pressable ou constante).
  { label: 'delayLongPress com número (use o padrão do Pressable ou uma constante)', pattern: /\bdelayLongPress\s*[:=]\s*\{?\s*\d/ },
  { label: 'hitSlop com número (use os tokens)', pattern: /\bhitSlop\s*[:=]\s*\{?\s*(\{[^}]*?\b\w+\s*:\s*)?\d/ },
  {
    label: 'tempo com número solto (setTimeout/setInterval, duration, delay)',
    pattern:
      /\bset(Timeout|Interval)\(\s*\w+\s*,\s*\d|\bset(Timeout|Interval)\((?:(?!\bset(?:Timeout|Interval)\()[\s\S])*?[)}]\s*,\s*\d[\d_]*\s*\)|\b(duration|delay)\s*[:=]\s*\{?\s*\d/,
  },
];

// CP-N3.3 (Tarefa 6) — arquivos FORA de features/diet/ que o N3.3 tocou e que
// passam a seguir as mesmas regras de layout (sem número solto).
const N33_MOBILE_LAYOUT_PATHS = [
  'apps/mobile/src/features/register/RegisterMenu.tsx',
  'apps/mobile/src/features/register/RegisterSheet.tsx',
  'apps/mobile/src/features/register/RegisterProvider.tsx',
  'apps/mobile/src/components/diary/DiaryMealsSection.tsx',
];

// CP-N3.5 — arquivos novos/tocados pelo N3.5 fora de features/diet/ (folha de
// horário, botão ⓘ, página Tutoriais, prévia do editor): mesmas regras de
// layout e mais as de N35_EXTRA_LAYOUT_RULES (fonte, número negativo, mola).
export const N35_MOBILE_LAYOUT_PATHS = [
  'apps/mobile/src/components/ui/TimeWheelSheet.tsx',
  'apps/mobile/src/components/ui/InfoButton.tsx',
  'apps/mobile/src/components/ui/infoTopics.tsx',
  'apps/mobile/src/features/tutorial/TutorialsScreen.tsx',
  'apps/mobile/src/features/diet/screens/DietMealPreviewScreen.tsx',
  'apps/mobile/src/features/diet/preview/dietMealPreviewExample.ts',
];

// Buracos da regra geral que o N3.5 fecha nos arquivos dele (as telas antigas
// da dieta ainda não foram auditadas para estas).
const N35_EXTRA_LAYOUT_RULES: Rule[] = [
  { label: 'fontSize com número (use fontSizes ou um token)', pattern: /\bfontSize\s*[:=]\s*\{?\s*\d/ },
  { label: 'medida de layout negativa com número (use um token)', pattern: /\b(letterSpacing|margin\w*|top|left|right|bottom)\s*[:=]\s*\{?\s*-\s*\d/ },
  { label: 'mola/animação com número (use sheetMotion)', pattern: /\b(stiffness|damping|mass)\s*:\s*\d|\btoValue\s*:\s*-?(?![01](?![.\d]))\d/ },
  { label: 'scrollEventThrottle/snapToInterval com número', pattern: /\b(scrollEventThrottle|snapToInterval)\s*=\s*\{\s*\d/ },
  { label: 'zIndex com número', pattern: /\bzIndex\s*:\s*-?[1-9]/ },
];

function isMobileDietFile(file: { path: string; code: string }): boolean {
  return (
    file.path.startsWith('apps/mobile/src/') &&
    (isDietFile(file) || N33_MOBILE_LAYOUT_PATHS.includes(file.path) || N35_MOBILE_LAYOUT_PATHS.includes(file.path))
  );
}

// CP-N3.3 — + marcar refeição (dietMeal…/dietMark…/dietDay…) e registrar
// alimento (userFoodLog já casa com userFood).
const DIET_PATH =
  /(^|\/)diet\/|dietPlan|DietPlan|userFood|UserFood|savedMeal|SavedMeal|user-food|saved-meal|diet-plan|dietMeal|DietMeal|dietMark|DietMark|dietDay|DietDay/;
const DIET_SYMBOLS =
  /\b(DIET_LIMITS|DIET_UNIT_CONVERSIONS|resolveAmount|computeItemNutrients|computeOptionTotals|computeMealTotals|computeDietPlanTotals|putDietPlanSchema|createUserFoodSchema|updateUserFoodSchema|createSavedMealSchema|updateSavedMealSchema|buildDietMealLogSnapshot|resolveTapOption|freeMarkableOption|isOptionMarkable|isDietPortionFraction|isMealMarkedOnTime|selectTodayCardMeals|markDietMealSchema|dietDayResponseSchema|userFoodLogSchema|logSavedMealSchema|findDietPlanVersionFor|DIET_PORTION_FRACTIONS|DIET_MARK_REQUEST_IDS_MAX|HOME_TODAY_CARD_MAX_MEALS|MEAL_ON_TIME_WINDOW_MINUTES)\b/;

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

  it('CP-N3.2 — constantes das telas (valores fixados)', () => {
    assert.deepEqual([KCAL_PER_GRAM_PROTEIN, KCAL_PER_GRAM_CARBS, KCAL_PER_GRAM_FAT], [4, 4, 9]);
    assert.equal(DIET_SEARCH_DEBOUNCE_MS, 300);
    assert.equal(DIET_PLAN_SAVE_TIMEOUT_MS, 30_000);
    assert.equal(PERCENT_SCALE, 100);
    assert.deepEqual(DIET_DEFAULT_UNITS_BY_SYSTEM, { metric: ['g', 'ml'], imperial: ['oz', 'fl_oz'] });
    // CP-N3.2 (correções) — casas decimais das telas (vieram do app para cá).
    assert.equal(DIET_QUANTITY_DECIMALS, 2);
    assert.equal(DIET_MACRO_DECIMALS, 1);
    // A precisão dos macros na tela é a mesma com que a API grava (roundNutrient).
    assert.equal(roundNutrient(1.25), 1.3);
    assert.equal(Number((1.25).toFixed(DIET_MACRO_DECIMALS)), 1.3);
    // A lista de sistemas de unidade da dieta é a MESMA do unitSystem da conta.
    assert.equal(DIET_UNIT_SYSTEMS, USER_UNIT_SYSTEMS);
    assert.deepEqual([...DIET_UNIT_SYSTEMS], ['metric', 'imperial']);
    assert.deepEqual(Object.keys(DIET_DEFAULT_UNITS_BY_SYSTEM).sort(), [...DIET_UNIT_SYSTEMS].sort());
    assert.deepEqual(
      [...DIET_UNIT_BLOCKING_ERROR_CODES],
      ['unit_not_applicable', 'needs_density', 'needs_unit_weight', 'serving_not_found', 'invalid_food']
    );
  });

  it('CP-N3.3 — constantes da marcação (valores fixados)', () => {
    assert.equal(HOME_TODAY_CARD_MAX_MEALS, 4);
    assert.equal(MEAL_ON_TIME_WINDOW_MINUTES, 60);
    assert.equal(DIET_MARK_REQUEST_IDS_MAX, 20);
    assert.equal(DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES, 5);
    assert.equal(DIET_DEVIATION_ITEMS_MAX, 30);
    assert.equal(DIET_PORTION_FULL, 1);
    assert.deepEqual([...DIET_PORTION_FRACTIONS], [0.25, 0.5, 0.75, 1]);
    // As porções da dieta SÃO as do blend (uma lista só) e a folga do relógio é a do blend.
    assert.equal(DIET_PORTION_FRACTIONS, BLEND_PORTION_FRACTIONS);
    assert.equal(DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES, BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES);
    assert.ok((DIET_PORTION_FRACTIONS as readonly number[]).includes(DIET_PORTION_FULL));
    // "Comi diferente" vira UM registro; o card nunca pede mais que a dieta tem.
    assert.ok(DIET_DEVIATION_ITEMS_MAX <= NUTRIENT_LIMITS.itemsPerLogMax);
    assert.ok(HOME_TODAY_CARD_MAX_MEALS <= DIET_MEALS_MAX);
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
    // CP-N3.2 — os arquivos novos de diet/ também.
    for (const path of ['dietUnits.ts', 'dietMappers.ts', 'dietErrorCodes.ts']) {
      assert.ok(dietFiles.includes(`packages/shared/src/diet/${path}`), path);
    }
    assert.ok(!dietFiles.includes('apps/mobile/src/screens/onboarding/OnboardingDietScreen.tsx'));
    // CP-N3.3 — os arquivos da marcação também (pelo caminho ou pelo que importam).
    for (const path of [
      'packages/shared/src/diet/dietMarking.ts',
      'packages/shared/src/schemas/dietMarking.ts',
      'apps/api/src/services/dietMealLog.service.ts',
      'apps/api/src/controllers/dietMealLog.controller.ts',
      'apps/api/src/services/userFoodLog.service.ts',
      'apps/api/src/services/foodLogCopy.service.ts',
      'apps/api/src/models/FoodLog.ts',
      'apps/api/src/controllers/foodLog.controller.ts',
      // CP-N3.3 — app: marcação, card "Hoje", "Comi algo diferente" e a fila da dieta.
      'apps/mobile/src/features/diet/api/dietMealLog.service.ts',
      'apps/mobile/src/features/diet/marking/dietDayView.ts',
      'apps/mobile/src/features/diet/marking/dietMarkActions.ts',
      'apps/mobile/src/features/diet/marking/dietMarkPreview.ts',
      'apps/mobile/src/features/diet/marking/dietLogActions.ts',
      'apps/mobile/src/features/diet/marking/DietMarkSheet.tsx',
      'apps/mobile/src/features/diet/marking/useDiaryDietPlan.tsx',
      'apps/mobile/src/features/diet/today/TodayCard.tsx',
      'apps/mobile/src/features/diet/today/todayInvite.ts',
      'apps/mobile/src/features/diet/model/deviationDraft.ts',
      'apps/mobile/src/features/diet/screens/DietDeviationScreen.tsx',
      // CP-N3.3 (Tarefa 6) — os passos do "+" (Meus alimentos, Refeições salvas).
      'apps/mobile/src/features/diet/register/useRegisterDietMeal.ts',
      'apps/mobile/src/features/diet/register/useRegisterLogSubmit.ts',
      'apps/mobile/src/features/diet/register/RegisterMealSlotPicker.tsx',
      'apps/mobile/src/features/diet/register/UserFoodLogStep.tsx',
      'apps/mobile/src/features/diet/register/SavedMealLogStep.tsx',
    ]) {
      assert.ok(dietFiles.includes(path), path);
    }
    // CP-N3.3 (Tarefa 6) — o "+" (fora de features/diet/) também passa pelas regras de layout.
    const mobileLayout = files.filter(isMobileDietFile).map(file => file.path);
    for (const path of N33_MOBILE_LAYOUT_PATHS) assert.ok(mobileLayout.includes(path), path);
    // CP-N3.5 — todo caminho da lista existe (renomear sem atualizar quebra aqui).
    for (const path of N35_MOBILE_LAYOUT_PATHS) assert.ok(mobileLayout.includes(path), path);
  });

  it('CP-N3.5 — arquivos do N3.5 sem fonte, número negativo, mola ou camada soltos', () => {
    for (const code of ['fontSize: 28,', 'letterSpacing: -0.5,', 'stiffness: 230,', 'scrollEventThrottle={16}', 'zIndex: 1,']) {
      assert.ok(hits(N35_EXTRA_LAYOUT_RULES, [{ path: 'x.tsx', code }]).length > 0, code);
    }
    for (const code of ['fontSize: fontSizes.lg,', 'letterSpacing: timeWheel.digitLetterSpacing,', '...sheetMotion.spring,', 'toValue: 0,', 'toValue: 1,']) {
      assert.deepEqual(hits(N35_EXTRA_LAYOUT_RULES, [{ path: 'x.tsx', code }]), [], code);
    }
    const n35 = files.filter(file => N35_MOBILE_LAYOUT_PATHS.includes(file.path));
    assert.equal(n35.length, N35_MOBILE_LAYOUT_PATHS.length);
    assert.deepEqual(hits(N35_EXTRA_LAYOUT_RULES, n35), []);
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

  it('CP-N3.2 — as telas da dieta do app (features/diet/) são arquivos de dieta, sem medida de layout solta', () => {
    const mobileDiet = files.filter(isMobileDietFile).map(file => file.path);
    const feature = files.filter(file => file.path.startsWith('apps/mobile/src/features/diet/')).map(file => file.path);
    assert.ok(feature.length > 0, 'apps/mobile/src/features/diet/ existe');
    for (const path of feature) assert.ok(mobileDiet.includes(path), path);
    for (const code of ['minHeight: 44,', '<Ionicons size={20} />', 'padding: 12,', 'opacity: 0.45,', 'fontSize: 16,']) {
      assert.ok(hits([...DIET_FILE_RULES, ...MOBILE_DIET_LAYOUT_RULES], [{ path: 'apps/mobile/src/features/diet/x.tsx', code }]).length > 0, code);
    }
    for (const code of ['flex: 1,', 'gap: spacing.md,', '<Ionicons size={sizes.iconMd} />', 'margin: 0,', 'opacity: opacities.disabled,']) {
      assert.deepEqual(hits(MOBILE_DIET_LAYOUT_RULES, [{ path: 'apps/mobile/src/features/diet/x.tsx', code }]), [], code);
    }
    // CP-N3.2 (correções) — os buracos achados na auditoria agora são pegos…
    for (const code of [
      '<TextInput maxLength={40} />',
      'flex: 2,',
      "flexBasis: '45%',",
      'flexGrow: 3,',
      "height: '90%',",
      "maxHeight: `90%`,",
      '<Text numberOfLines={2}>',
      'numberOfLines: 1,',
      'zIndex: 10,',
      'hitSlop={8}',
      'hitSlop={{ top: 8, bottom: 8 }}',
      'strokeWidth: 2,',
      'shadowOpacity: 0.2,',
      'setTimeout(flush, 500);',
      'setTimeout(() => setOpen(false), 450);',
      'const timer = setTimeout(() => {\n  run();\n}, 3_000);',
      'Animated.timing(value, { toValue: 1, duration: 3000 })',
      'withDelay({ delay: 200 })',
      '<Pressable delayLongPress={400} />',
      'delayLongPress: 300,',
    ]) {
      assert.ok(hits(MOBILE_DIET_LAYOUT_RULES, [{ path: 'apps/mobile/src/features/diet/x.tsx', code }]).length > 0, code);
    }
    // …e o que usa token/constante continua passando.
    for (const code of [
      '<TextInput maxLength={USER_FOOD_NAME_MAX_LENGTH} />',
      'flex: 1,',
      'flexGrow: 1,',
      'flexShrink: 0,',
      'flexBasis: layoutFractions.halfColumn,',
      'maxHeight: layoutFractions.sheetMaxHeight,',
      '<Text numberOfLines={textLines.double}>',
      'zIndex: 0,',
      'hitSlop={sizes.hitSlop}',
      'setTimeout(flush, SHEET_CLOSE_MS);',
      'const timer = setTimeout(() => {\n  run(1, 2);\n}, UNDO_WINDOW_MS);',
      'showToast({ message, duration: UNDO_WINDOW_MS });',
      "t('diet.plan.diff', { value: 5 })",
      '<Pressable delayLongPress={MEAL_LONG_PRESS_MS} />',
      '<Pressable onLongPress={openSheet} />',
    ]) {
      assert.deepEqual(hits(MOBILE_DIET_LAYOUT_RULES, [{ path: 'apps/mobile/src/features/diet/x.tsx', code }]), [], code);
    }
    assert.deepEqual(hits(MOBILE_DIET_LAYOUT_RULES, files.filter(isMobileDietFile)), []);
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
      'apps/api/src/services/userFood.service.ts': [
        'USER_FOODS_TOTAL_MAX',
        'userFoodConsistencyIssues',
        'normalizeFoodName',
        'USER_FOOD_ERROR_CODES',
        'DIET_QUOTA_LIMIT_KEYS',
      ],
      'apps/api/src/services/savedMeal.service.ts': [
        'SAVED_MEALS_TOTAL_MAX',
        'computeOptionTotals',
        'buildDietItemResponse',
        'SAVED_MEAL_ERROR_CODES',
        'DIET_QUOTA_LIMIT_KEYS',
      ],
      'apps/api/src/services/dietPlan.service.ts': [
        'computeDietPlanTotals',
        'buildDietItemResponse',
        'FUTURE_DATE_SLACK_DAYS',
        'DIET_PLAN_ERROR_CODES',
      ],
      'apps/api/src/controllers/userFood.controller.ts': ['createUserFoodSchema', 'updateUserFoodSchema', 'userFoodListQuerySchema'],
      'apps/api/src/controllers/savedMeal.controller.ts': ['createSavedMealSchema', 'updateSavedMealSchema', 'savedMealListQuerySchema'],
      'apps/api/src/controllers/dietPlan.controller.ts': ['putDietPlanSchema', 'dietPlanQuerySchema'],
      'packages/shared/src/diet/dietMath.ts': [
        'DIET_UNIT_CONVERSIONS',
        'USER_FOOD_BASE_AMOUNT',
        'DIET_RESOLVED_AMOUNT_MAX',
        'KCAL_PER_GRAM_PROTEIN',
        'KCAL_PER_GRAM_CARBS',
        'KCAL_PER_GRAM_FAT',
      ],
      'packages/shared/src/diet/dietUnits.ts': ['resolveAmount', 'DIET_DEFAULT_UNITS_BY_SYSTEM', 'DIET_UNIT_BLOCKING_ERROR_CODES'],
      'packages/shared/src/utils/percent.utils.ts': ['PERCENT_SCALE'],
      // CP-N3.2 (correções) — casas decimais e frações de layout vêm do shared.
      'apps/mobile/src/features/diet/hooks/useDietFormat.ts': ['DIET_QUANTITY_DECIMALS', 'DIET_MACRO_DECIMALS'],
      'apps/mobile/src/features/diet/components/DietSheet.tsx': ['layoutFractions'],
      'apps/mobile/src/features/diet/components/useDietFormStyles.ts': ['layoutFractions'],
      // CP-N3.3 — marcar refeição, registrar alimento/refeição salva e a cópia com vínculo.
      'apps/api/src/models/FoodLog.ts': ['DIET_MARK_REQUEST_IDS_MAX', 'DIET_ID_MAX_LENGTH', 'isDietPortionFraction'],
      'apps/api/src/services/dietMealLog.service.ts': [
        'DIET_MARK_REQUEST_IDS_MAX',
        'DIET_PORTION_FULL',
        'buildDietMealLogSnapshot',
        'resolveTapOption',
        'isOptionMarkable',
        'resolveClientMarkedAt',
        'DIET_PLAN_ERROR_CODES',
        'DIET_PRO_FEATURE_KEYS',
      ],
      'apps/api/src/controllers/dietMealLog.controller.ts': ['markDietMealSchema', 'dietDayQuerySchema', 'dietMealIdParamSchema'],
      'apps/api/src/services/userFoodLog.service.ts': ['buildDietMealLogSnapshot', 'dietItemsToLogSource'],
      'apps/api/src/services/foodLogCopy.service.ts': ['findDietPlanVersionFor'],
      'packages/shared/src/schemas/dietMarking.ts': ['DIET_MARK_STATUSES', 'DIET_DEVIATION_ITEMS_MAX', 'DIET_ITEM_QUANTITY_MAX'],
      'packages/shared/src/diet/dietMarking.ts': [
        'FREE_DIET_OPTIONS_PER_MEAL',
        'DIET_QUANTITY_DECIMALS',
        'MEAL_ON_TIME_WINDOW_MINUTES',
        'HOME_TODAY_CARD_MAX_MEALS',
        'DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES',
      ],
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
