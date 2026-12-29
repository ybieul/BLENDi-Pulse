// CP-N4.1 (decisão 6) — Nada escrito à mão no Progresso. Dois níveis:
// • arquivos NOVOS: nenhum número além de 0, 1 e 2 e nenhuma cor;
// • arquivos ALTERADOS do Diário e do ⓘ: nenhuma medida de layout nem cor.
// Medidas, cores, limites e tempos moram em datavizTokens.ts, tokens.ts e
// progressConstants.ts.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const ROOT = join(__dirname, '..', '..', '..', '..');
const MOBILE = 'apps/mobile/src';

const NEW_DIRS = [
  `${MOBILE}/components/charts`,
  `${MOBILE}/components/dataviz`,
  `${MOBILE}/features/progress`,
  // CP-N4.4
  `${MOBILE}/features/weeklyReport`,
];
const NEW_FILES = [
  `${MOBILE}/screens/HistoryScreen.tsx`,
  `${MOBILE}/utils/localDateFormat.ts`,
  'packages/shared/src/progress/progressRules.ts',
  // CP-N4.2
  'packages/shared/src/progress/progressSeries.ts',
  `${MOBILE}/features/diary/supplementQueue.utils.ts`,
  'apps/api/src/services/supplementStackHistory.service.ts',
  // CP-N4.4 — relatório semanal no redesign.
  `${MOBILE}/screens/WeeklyReportScreen.tsx`,
  'packages/shared/src/weeklyReport/weeklyReportRules.ts',
  'packages/shared/src/weeklyReport/weeklyHeadlines.ts',
  'apps/api/src/services/weeklyReportStore.service.ts',
  // CP-N4.5 — hora do toque.
  'packages/shared/src/dates/loggedAt.ts',
  `${MOBILE}/utils/loggedAt.utils.ts`,
];
const CHANGED_FILES = [
  `${MOBILE}/screens/DiaryScreen.tsx`,
  `${MOBILE}/components/diary/DiaryDayView.tsx`,
  `${MOBILE}/components/diary/DiaryDateNavigator.tsx`,
  `${MOBILE}/components/diary/DiaryMealsSection.tsx`,
  `${MOBILE}/components/diary/DiaryWaterEntries.tsx`,
  `${MOBILE}/components/ui/InfoButton.tsx`,
  `${MOBILE}/features/diary/diaryDay.utils.ts`,
  `${MOBILE}/features/diet/marking/useDiaryDietPlan.tsx`,
  `${MOBILE}/config/cache.config.ts`,
  `${MOBILE}/config/queryClient.ts`,
  `${MOBILE}/config/persistedQueryValidation.ts`,
  'apps/api/src/controllers/nutrition.controller.ts',
  'apps/api/src/routes/nutrition.ts',
  'apps/api/src/services/nutrition.service.ts',
  'apps/api/src/utils/planHistory.utils.ts',
  'apps/api/src/controllers/blendLog.controller.ts',
  'apps/api/src/controllers/hydration.controller.ts',
  'apps/api/src/controllers/supplementLog.controller.ts',
  'apps/api/src/controllers/foodLog.controller.ts',
  'apps/api/src/services/foodLog.service.ts',
  'apps/api/src/services/hydration.service.ts',
  'apps/api/src/services/blendFoodLog.service.ts',
  'packages/shared/src/schemas/nutrition.ts',
  'packages/shared/src/analytics/events.ts',
  // CP-N4.2 — check de suplemento pela fila, histórico do stack, Minha dieta.
  `${MOBILE}/components/track/SupplementCheckItem.tsx`,
  `${MOBILE}/services/supplementStack.service.ts`,
  `${MOBILE}/utils/pendingBlends.utils.ts`,
  `${MOBILE}/utils/offlineSubmit.utils.ts`,
  `${MOBILE}/utils/reconnectSync.utils.ts`,
  `${MOBILE}/utils/queueErrors.utils.ts`,
  `${MOBILE}/utils/diaryServerDelete.utils.ts`,
  'apps/api/src/controllers/supplementStack.controller.ts',
  'apps/api/src/models/User.ts',
  'apps/api/src/models/SupplementLog.ts',
  'apps/api/src/services/dietMealLog.service.ts',
  'apps/api/src/services/demoSeed/applyScenario.ts',
  'apps/api/src/services/demoSeed/accountData.ts',
  'packages/shared/src/schemas/supplementStack.ts',
  'packages/shared/src/dates/streak.ts',
  'packages/shared/src/progress/progressConstants.ts',
  // CP-N4.4 — relatório semanal.
  `${MOBILE}/utils/localDateFormat.ts`,
  `${MOBILE}/services/weeklyReport.service.ts`,
  `${MOBILE}/config/cacheSchemaVersion.test.ts`,
  'apps/api/src/controllers/weeklyReport.controller.ts',
  'apps/api/src/jobs/notifications.jobs.ts',
  'apps/api/src/models/WeeklyReport.ts',
  'apps/api/src/services/weeklyReportGenerator.service.ts',
  'apps/api/src/services/notificationContent.service.ts',
  'packages/shared/src/schemas/weeklyReport.ts',
  'packages/shared/src/weeklyReport/weeklyReportConstants.ts',
  // CP-N4.5 — fechamento do bloco 4: as duas telas que tinham ficado de fora
  // (medidas antigas) e os arquivos alterados pela comparação, pelo loggedAt e
  // pela consulta única do dia da dieta.
  `${MOBILE}/screens/MeScreen.tsx`,
  `${MOBILE}/components/queue/PendingQueueNotice.tsx`,
  `${MOBILE}/services/hydration.service.ts`,
  `${MOBILE}/features/diet/marking/dietLogActions.ts`,
  'packages/shared/src/schemas/hydration.ts',
  'packages/shared/src/schemas/dietMarking.ts',
  'packages/shared/src/diet/dietAdherence.ts',
  'apps/api/src/models/FoodLog.ts',
  'apps/api/src/models/HydrationLog.ts',
  'apps/api/src/services/userFoodLog.service.ts',
  'apps/api/src/services/savedMeal.service.ts',
];

/** Tira comentários e textos (datas, chaves e testIDs têm dígitos legítimos). */
function codeOf(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    .replace(/'[^'\n]*'/g, "''");
}

const COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/;
const LOOSE_NUMBER = /(?<![\w.$[\]])(\d+(?:\.\d+)?)(?![\w.])/g;
const LAYOUT_NUMBER =
  /\b(?:width|height|min(?:Width|Height)|max(?:Width|Height)|fontSize|lineHeight|letterSpacing|border(?:Radius|Width)|padding\w*|margin\w*|gap|opacity|size|hitSlop|duration|delay)(?::\s*|=\{)-?(?:[1-9]|0\.)/;

function looseNumbers(code: string): string[] {
  return [...code.matchAll(LOOSE_NUMBER)].map(match => match[1] as string).filter(value => !['0', '1', '2'].includes(value));
}

function newFiles(): string[] {
  const inDirs = NEW_DIRS.flatMap(dir =>
    readdirSync(join(ROOT, dir))
      .filter(name => /\.tsx?$/.test(name) && !name.includes('.test.'))
      .map(name => `${dir}/${name}`)
  );
  return [...inDirs, ...NEW_FILES];
}

const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('CP-N4.1 — guarda contra valor escrito à mão', () => {
  it('a lista aponta para arquivos que existem', () => {
    for (const path of [...newFiles(), ...CHANGED_FILES]) assert.ok(existsSync(join(ROOT, path)), path);
    assert.ok(newFiles().length > NEW_FILES.length);
  });

  it('o guarda pega o que deve pegar', () => {
    assert.deepEqual(looseNumbers(codeOf('const a = 7; const b = x * 0.9; const c = 1;')), ['7', '0.9']);
    assert.deepEqual(looseNumbers(codeOf("const d = 'T12:00'; // 30 dias")), []);
    assert.match(codeOf('fill="#ff00aa"'), COLOR);
    assert.match('minHeight: 44,', LAYOUT_NUMBER);
    assert.match('size={18}', LAYOUT_NUMBER);
  });

  it('arquivos novos: nenhum número solto nem cor', () => {
    const found = newFiles().flatMap(path => {
      const source = read(path);
      const numbers = looseNumbers(codeOf(source)).map(value => `${path}: ${value}`);
      return COLOR.test(source.replace(/\/\/.*$/gm, '')) ? [...numbers, `${path}: cor`] : numbers;
    });
    assert.deepEqual(found, []);
  });

  it('arquivos alterados: nenhuma medida de layout nem cor', () => {
    const found = CHANGED_FILES.flatMap(path =>
      codeOf(read(path))
        .split('\n')
        .filter(line => LAYOUT_NUMBER.test(line) || COLOR.test(line))
        .map(line => `${path}: ${line.trim()}`)
    );
    assert.deepEqual(found, []);
  });

  it('a API usa as regras do shared, sem copiar limite', () => {
    const service = read('apps/api/src/services/nutrition.service.ts');
    for (const name of ['completenessLevel', 'buildMealRhythm', 'planHistoryWindow']) assert.match(service, new RegExp(`\\b${name}\\(`));
    // Um corte só para os quatro históricos (o do /nutrition/history e os antigos).
    assert.match(read('apps/api/src/utils/planHistory.utils.ts'), /\boldestFreeHistoryDate\(/);
    for (const path of ['blendLog', 'hydration', 'supplementLog'].map(name => `apps/api/src/controllers/${name}.controller.ts`)) {
      assert.match(read(path), /\bplanHistoryWindow\(/, path);
      assert.doesNotMatch(read(path), /\bFREE_HISTORY_DAYS\b/, path);
    }
    assert.match(read('apps/api/src/controllers/nutrition.controller.ts'), /\bcanReadDay\(/);
  });

  it('CP-N4.5 — a hora de um registro sai de uma função só, e o dia da dieta não consulta por refeição', () => {
    for (const path of ['nutrition', 'hydration', 'foodLog'].map(name => `apps/api/src/services/${name}.service.ts`)) {
      assert.match(read(path), /\beffectiveLoggedAt\(/, path);
    }
    assert.match(read('packages/shared/src/progress/progressRules.ts'), /\beffectiveLoggedAt\(/);
    assert.match(read('packages/shared/src/diet/dietAdherence.ts'), /\beffectiveLoggedAt\(/);
    // Ninguém volta a escolher a hora à mão (clientMarkedAt ?? createdAt).
    for (const path of ['packages/shared/src/progress/progressRules.ts', 'apps/api/src/services/nutrition.service.ts']) {
      assert.doesNotMatch(codeOf(read(path)), /clientMarkedAt\s*\?\?\s*\w*\.?createdAt/, path);
    }
    const dietDay = read('apps/api/src/services/dietMealLog.service.ts');
    assert.match(dietDay, /\bfindLastEatenOptionIds\(/);
    assert.doesNotMatch(dietDay, /Promise\.all\([^)]*findLastEatenOptionId\(/);
  });
});
