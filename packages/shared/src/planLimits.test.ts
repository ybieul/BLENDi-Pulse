// CP-C2a / CP-L1 — Fonte única dos limites do plano (e do bônus de XP das
// missões, XP_EVENTS.missionBonus): valores atuais e um guarda que
// falha se alguém voltar a escrever um destes números numa cópia local na
// API ou no app (constante própria, padrão de parâmetro, literal no lugar).
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

import {
  BACKDATE_MAX_DAYS,
  DAILY_MISSIONS_PER_DAY,
  DAILY_RECIPE_OPTIONS_PER_DAY,
  BLEND_COMPLETED_AT_MAX_AGE_HOURS,
  BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES,
  DATE_RULES,
  FREE_CLOSE_DAY_SHAKES_PER_WEEK,
  FREE_DIET_IMPORTS_TOTAL,
  FREE_DIET_OPTIONS_PER_MEAL,
  FREE_FOOD_AI_PER_DAY,
  FREE_HISTORY_DAYS,
  FREE_MEAL_REMINDERS,
  FREE_PANTRY_PREVIEWS_PER_CYCLE,
  FREE_PANTRY_SCANS_PER_MONTH,
  FREE_PHOTO_AI_PER_WEEK,
  FREE_PULSE_AI_MESSAGES_PER_DAY,
  FREE_PULSE_AI_PREVIEWS_PER_DAY,
  FREE_SAVED_MEALS,
  FREE_STREAK_FREEZES_PER_WEEK,
  FREE_TEXT_AI_PER_DAY,
  FREE_USER_FOODS,
  FUTURE_DATE_SLACK_DAYS,
  PLAN_LIMITS,
  PRO_STREAK_FREEZES_PER_WEEK,
  QUICK_WATER_GLASS_ML,
  STREAK_GRACE_HOUR,
} from './planLimits';

const REPO = join(__dirname, '..', '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist') return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

const files = ['apps/api/src', 'apps/mobile/src'].flatMap(dir =>
  sourceFiles(join(REPO, dir)).map(path => ({ path: relative(REPO, path), code: readFileSync(path, 'utf8') }))
);

/** Padrões das cópias que existiam antes do CP-C2a (e variações óbvias). */
const FORBIDDEN: Array<{ label: string; pattern: RegExp }> = [
  {
    label: 'constante local de limite com número',
    pattern:
      /\b(DAILY_FREE_LIMIT|DAILY_FREE_PREVIEW_LIMIT|DAILY_QUERY_LIMIT|FREE_MONTHLY_SCAN_LIMIT|FREE_MONTHLY_SCAN_PREVIEW_LIMIT|FREE_TIER_SCAN_LIMIT|PANTRY_SCAN_LIMIT_FREE|PANTRY_SCANNER_MONTHLY_LIMIT|WATER_CONFIRMATION_AMOUNT_ML|DEFAULT_HYDRATION_AMOUNT_ML|MISSIONS_PER_DAY)\s*[:=]\s*\d/,
  },
  { label: 'logWater com número', pattern: /logWater\(\s*\d/ },
  { label: 'padrão de amountMl com número', pattern: /amountMl(\??:\s*number)?\s*=\s*\d/ },
  { label: 'missões contadas com número', pattern: /(selectedTypes\.length|selectedTypeSet\.size|missions\.length)\s*[<>=!]+\s*\d/ },
  { label: 'contador de missões com número', pattern: /completedCount\}\/\d/ },
  { label: 'padrão de hidratação com número no modelo', pattern: /amountMl:\s*\{[^}]*default:\s*\d/s },
  // CP-L1: bônus de completar as missões do dia (XP_EVENTS.missionBonus).
  { label: 'bônus de XP das missões com número', pattern: /bonusAwarded\s*\?\s*0\s*:\s*\d/ },
  { label: 'XP das missões somado com número', pattern: /xpAvailable\w*\s*[+=][^;]*\+\s*\d/ },
];

describe('CP-C2a — limites do plano', () => {
  it('valores atuais (mudar aqui muda a política comercial)', () => {
    assert.deepEqual(PLAN_LIMITS, {
      freePulseAiMessagesPerDay: 3,
      freePulseAiPreviewsPerDay: 1,
      freePantryScansPerMonth: 3,
      freePantryPreviewsPerCycle: 1,
      dailyMissionsPerDay: 3,
      dailyRecipeOptionsPerDay: 3,
      quickWaterGlassMl: 250,
      // CP-N0.3 — contador de calorias
      freeDietOptionsPerMeal: 1,
      freeUserFoods: 50,
      freeMealReminders: 2,
      freeSavedMeals: 5,
      freeHistoryDays: 30,
      freeFoodAiPerDay: 5,
      freeTextAiPerDay: 5,
      freePhotoAiPerWeek: 3,
      freeDietImportsTotal: 1,
      freeCloseDayShakesPerWeek: 1,
      freeStreakFreezesPerWeek: 1,
      proStreakFreezesPerWeek: 2,
    });
    assert.deepEqual(DATE_RULES, {
      backdateMaxDays: 30,
      futureDateSlackDays: 1,
      streakGraceHour: 12,
      blendCompletedAtMaxAgeHours: 36,
      blendCompletedAtMaxFutureMinutes: 5,
    });
    // Cada constante nomeada é a mesma do objeto (ninguém "desliga" uma só).
    const named: Array<[number, number]> = [
      [FREE_DIET_OPTIONS_PER_MEAL, PLAN_LIMITS.freeDietOptionsPerMeal],
      [FREE_USER_FOODS, PLAN_LIMITS.freeUserFoods],
      [FREE_MEAL_REMINDERS, PLAN_LIMITS.freeMealReminders],
      [FREE_SAVED_MEALS, PLAN_LIMITS.freeSavedMeals],
      [FREE_HISTORY_DAYS, PLAN_LIMITS.freeHistoryDays],
      [FREE_FOOD_AI_PER_DAY, PLAN_LIMITS.freeFoodAiPerDay],
      [FREE_TEXT_AI_PER_DAY, PLAN_LIMITS.freeTextAiPerDay],
      [FREE_PHOTO_AI_PER_WEEK, PLAN_LIMITS.freePhotoAiPerWeek],
      [FREE_DIET_IMPORTS_TOTAL, PLAN_LIMITS.freeDietImportsTotal],
      [FREE_CLOSE_DAY_SHAKES_PER_WEEK, PLAN_LIMITS.freeCloseDayShakesPerWeek],
      [FREE_STREAK_FREEZES_PER_WEEK, PLAN_LIMITS.freeStreakFreezesPerWeek],
      [PRO_STREAK_FREEZES_PER_WEEK, PLAN_LIMITS.proStreakFreezesPerWeek],
      [BACKDATE_MAX_DAYS, DATE_RULES.backdateMaxDays],
      [FUTURE_DATE_SLACK_DAYS, DATE_RULES.futureDateSlackDays],
      [STREAK_GRACE_HOUR, DATE_RULES.streakGraceHour],
      [BLEND_COMPLETED_AT_MAX_AGE_HOURS, DATE_RULES.blendCompletedAtMaxAgeHours],
      [BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES, DATE_RULES.blendCompletedAtMaxFutureMinutes],
    ];
    for (const [constant, inObject] of named) assert.equal(constant, inObject);
    assert.equal(FREE_PULSE_AI_MESSAGES_PER_DAY, PLAN_LIMITS.freePulseAiMessagesPerDay);
    assert.equal(FREE_PULSE_AI_PREVIEWS_PER_DAY, PLAN_LIMITS.freePulseAiPreviewsPerDay);
    assert.equal(FREE_PANTRY_SCANS_PER_MONTH, PLAN_LIMITS.freePantryScansPerMonth);
    assert.equal(FREE_PANTRY_PREVIEWS_PER_CYCLE, PLAN_LIMITS.freePantryPreviewsPerCycle);
    assert.equal(DAILY_MISSIONS_PER_DAY, PLAN_LIMITS.dailyMissionsPerDay);
    assert.equal(DAILY_RECIPE_OPTIONS_PER_DAY, PLAN_LIMITS.dailyRecipeOptionsPerDay);
    assert.equal(QUICK_WATER_GLASS_ML, PLAN_LIMITS.quickWaterGlassMl);
  });

  it('o guarda enxerga os dois apps', () => {
    assert.ok(files.some(file => file.path.startsWith('apps/api/src/controllers/')));
    assert.ok(files.some(file => file.path.startsWith('apps/mobile/src/screens/')));
  });

  it('nenhuma cópia local dos limites na API nem no app', () => {
    const hits = files.flatMap(({ path, code }) =>
      FORBIDDEN.filter(({ pattern }) => pattern.test(code)).map(({ label }) => `${path}: ${label}`)
    );
    assert.deepEqual(hits, []);
  });

  it('API e app usam a fonte única nos lugares que controlam os limites', () => {
    const uses: Record<string, string[]> = {
      'apps/api/src/controllers/pulseAi.controller.ts': ['FREE_PULSE_AI_MESSAGES_PER_DAY', 'FREE_PULSE_AI_PREVIEWS_PER_DAY'],
      'apps/api/src/controllers/pantryScanner.controller.ts': ['FREE_PANTRY_SCANS_PER_MONTH', 'FREE_PANTRY_PREVIEWS_PER_CYCLE'],
      'apps/api/src/services/missionProgress.service.ts': ['FREE_PANTRY_SCANS_PER_MONTH', 'DAILY_MISSIONS_PER_DAY'],
      'apps/api/src/models/DailyMission.ts': ['DAILY_MISSIONS_PER_DAY'],
      // CP-N3.1 — cota do grátis de Meus alimentos e refeições salvas.
      'apps/api/src/services/userFood.service.ts': ['FREE_USER_FOODS'],
      'apps/api/src/services/savedMeal.service.ts': ['FREE_SAVED_MEALS'],
      // CP-N1.3: o padrão do copo saiu do controller para createHydrationLogSchema
      // (shared, default QUICK_WATER_GLASS_ML — testado em schemas/hydration.test.ts).
      'apps/api/src/controllers/hydration.controller.ts': ['createHydrationLogSchema'],
      'apps/api/src/models/HydrationLog.ts': ['QUICK_WATER_GLASS_ML'],
      // CP-D2: o saldo do Pantry saiu do cabeçalho do chat; o limite vem do
      // GET /users/me (pantryScanCycle.utils) e da resposta da leitura.
      'apps/mobile/src/screens/PulseAIScreen.tsx': ['FREE_PULSE_AI_MESSAGES_PER_DAY'],
      'apps/api/src/utils/pantryScanCycle.utils.ts': ['FREE_PANTRY_SCANS_PER_MONTH'],
      'apps/mobile/src/components/home/dailyRecipeSelection.ts': ['DAILY_RECIPE_OPTIONS_PER_DAY'],
      'apps/mobile/src/components/pulseAi/UsageIndicator.tsx': ['FREE_PULSE_AI_MESSAGES_PER_DAY'],
      'apps/mobile/src/screens/PantryScannerScreen.tsx': ['FREE_PANTRY_SCANS_PER_MONTH'],
      'apps/mobile/src/components/home/QuickActionTrigger.tsx': ['QUICK_WATER_GLASS_ML'],
      'apps/mobile/src/components/track/HydrationSection.tsx': ['QUICK_WATER_GLASS_ML'],
      'apps/mobile/src/services/hydration.service.ts': ['QUICK_WATER_GLASS_ML'],
      // CP-N2.1: a aba Track virou o Diário; o copo sai do Dia.
      'apps/mobile/src/components/diary/DiaryDayView.tsx': ['QUICK_WATER_GLASS_ML'],
      'apps/mobile/src/screens/HomeScreen.tsx': ['DAILY_MISSIONS_PER_DAY'],
      'apps/api/src/controllers/dailyMission.controller.ts': ['XP_EVENTS'],
    };
    for (const [path, names] of Object.entries(uses)) {
      const file = files.find(item => item.path === path);
      assert.ok(file, path);
      for (const name of names) {
        assert.match(file.code, new RegExp(`\\b${name}\\b`), `${path} não usa ${name}`);
      }
    }
  });
});
