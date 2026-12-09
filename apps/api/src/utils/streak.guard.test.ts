// CP-N1.4a — Guarda do streak:
// • LEITURA ÚNICA: ninguém lê `.currentStreak` (o valor gravado, que pode
//   estar velho) fora de resolveEffectiveStreak (utils/streak.utils.ts), do
//   ponto único que grava (services/dayEffects.service.ts), da lógica do
//   script de dados (services/activityBackfill.service.ts) e do model.
// • PONTO ÚNICO: todo arquivo que grava, edita ou apaga registro chama
//   onDayChanged/onDayChangedSafely; ninguém mais grava currentStreak.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

const API = join(__dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts') ? [path] : [];
  });
}

/** Código sem comentários (um comentário pode citar o campo). */
function withoutComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const files = ['src', 'scripts'].flatMap(dir =>
  sourceFiles(join(API, dir)).map(path => ({
    path: relative(API, path),
    code: withoutComments(readFileSync(path, 'utf8')),
  }))
);
const byPath = new Map(files.map(file => [file.path, file.code]));

const READ_ALLOWED = new Set([
  'src/utils/streak.utils.ts',
  'src/services/dayEffects.service.ts',
  'src/services/activityBackfill.service.ts',
  'src/models/User.ts',
]);
const READ_PATTERN = /\.currentStreak\b|\[\s*['"`]currentStreak['"`]\s*\]/;

describe('CP-N1.4a — guarda do streak', () => {
  it('o guarda enxerga a API e os scripts', () => {
    assert.ok(byPath.has('src/controllers/blendLog.controller.ts'));
    assert.ok(byPath.has('scripts/backfill-activity-days.ts'));
    for (const allowed of READ_ALLOWED) assert.ok(byPath.has(allowed), allowed);
  });

  it('o guarda pega os padrões de antes', () => {
    for (const before of ['currentStreak: user.currentStreak,', 'user?.currentStreak ?? 0', "user['currentStreak']"]) {
      assert.ok(READ_PATTERN.test(before), before);
    }
    assert.equal(READ_PATTERN.test('currentStreak: resolveEffectiveStreak(user),'), false);
  });

  it('nenhum `.currentStreak` lido direto fora da leitura única, do dayEffects, do script e do model', () => {
    const hits = files
      .filter(file => !READ_ALLOWED.has(file.path) && READ_PATTERN.test(file.code))
      .map(file => file.path);
    assert.deepEqual(hits, []);
  });

  it('quem devolve o streak usa resolveEffectiveStreak', () => {
    for (const path of [
      'src/utils/userProfile.utils.ts',
      'src/controllers/blendLog.controller.ts',
      'src/jobs/notifications.jobs.ts',
      'src/services/weeklyReportGenerator.service.ts',
    ]) {
      assert.match(byPath.get(path) ?? '', /resolveEffectiveStreak\(/, path);
    }
  });

  it('todo ponto que grava/edita/apaga registro chama o ponto único de efeitos', () => {
    for (const path of [
      'src/controllers/foodLog.controller.ts',
      'src/controllers/blendLog.controller.ts',
      'src/controllers/hydration.controller.ts',
      'src/controllers/supplementStack.controller.ts',
      'src/services/blendFoodLog.service.ts',
    ]) {
      assert.match(byPath.get(path) ?? '', /onDayChanged(Safely)?\(/, path);
    }
  });

  it('só o dayEffects e o script gravam currentStreak / lastStreakDate', () => {
    const writers = files
      .filter(file => /\$(?:set|inc|max)\s*:\s*\{[^}]*\b(?:currentStreak|lastStreakDate)\b/s.test(file.code))
      .map(file => file.path)
      .sort();
    assert.deepEqual(writers, ['src/services/activityBackfill.service.ts', 'src/services/dayEffects.service.ts']);
  });
});

// CP-N1.4b — XP DERIVADO num lugar só: as metas do dia (proteína, calorias,
// água, suplementos) e o XP do blend só são dados/tirados pelo
// services/dayGoals.service.ts. Um controller que voltasse a chamar
// awardXP('proteinGoal'...) daria XP fora das regras (dia inteiro, só
// elegíveis, tira quando deixa de valer).
describe('CP-N1.4b — guarda do XP derivado', () => {
  const GOAL_XP = /\b(?:awardXP|revokeXP)\s*\([^)]*['"`](?:proteinGoal|calorieGoal|hydrationGoal|supplementGoal|blend)['"`]/s;

  it('o guarda pega o padrão de antes', () => {
    assert.ok(GOAL_XP.test("awardXP(userId, 'hydrationGoal', user.timezone)"));
    assert.ok(GOAL_XP.test("awardXP(userId, 'blend', user.timezone)"));
    assert.equal(GOAL_XP.test("awardXP(userId, 'pulseAi', user.timezone)"), false);
  });

  it('só o dayGoals dá ou tira XP de meta e de blend', () => {
    const hits = files.filter(file => GOAL_XP.test(file.code)).map(file => file.path);
    assert.deepEqual(hits, ['src/services/dayGoals.service.ts']);
  });

  it('nenhum controller confere meta do dia por conta própria (getMidnightUTC/BlendLog por createdAt saíram)', () => {
    for (const path of [
      'src/controllers/blendLog.controller.ts',
      'src/controllers/hydration.controller.ts',
      'src/controllers/supplementStack.controller.ts',
    ]) {
      const code = byPath.get(path) ?? '';
      assert.doesNotMatch(code, /awardDailyBlendGoalXP|DAILY_BLEND_GOAL_XP_AMOUNTS|getMidnightUTC/, path);
      assert.doesNotMatch(code, /from '\.\.\/services\/xp\.service'/, path);
    }
  });
});
