// CP-N3.4 — Testes de unidade das regras novas fora das rotas:
// • calculateMacroTargets: déficit do 'lose' limitado a 1% do peso/semana
//   (weeklyLossCapped) e sugestão nunca abaixo do piso do sexo (B3);
// • calorieGoalFor: "meta batida" nunca abaixo do piso (gravado no dia ou do
//   sexo atual), 0 kcal nunca bate;
// • backfillOnboardingCompleted: dry-run não escreve, --apply escreve só
//   contas com atividade e com o campo ausente (escrita condicionada).
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  CALORIE_FLOOR_FEMALE_KCAL,
  CALORIE_FLOOR_MALE_KCAL,
  maxDailyDeficitKcal,
  type NutritionTargets,
} from '@blendi/shared';
import { subYears } from 'date-fns';

import { calculateMacroTargets } from '../utils/macroCalculation.utils';
import { calorieGoalFor } from './nutrition.service';
import { backfillOnboardingCompleted } from './onboardingBackfill.service';

const NOW = new Date('2026-12-17T12:00:00Z');

describe('CP-N3.4 — calculateMacroTargets: limite semanal e piso', () => {
  const base = {
    height: 160,
    birthDate: subYears(NOW, 30),
    activityLevel: 'sedentary' as const,
    goal: 'WeightLoss' as const,
    weightGoal: 'lose' as const,
  };

  it('peso baixo: déficit vira 1%/semana (weeklyLossCapped)', () => {
    const lose = calculateMacroTargets({ ...base, weight: 45, biologicalSex: 'female' }, NOW);
    const keep = calculateMacroTargets({ ...base, weight: 45, biologicalSex: 'female', weightGoal: 'maintain' }, NOW);
    assert.equal(lose.weeklyLossCapped, true);
    assert.ok(maxDailyDeficitKcal(45) < 500);
    assert.equal(Math.max(keep.tdee - maxDailyDeficitKcal(45), CALORIE_FLOOR_FEMALE_KCAL), lose.dailyCalorieTarget);
  });

  it('peso alto: −500 cabe no limite (sem cap); maintain nunca marca cap', () => {
    assert.equal(calculateMacroTargets({ ...base, weight: 90, biologicalSex: 'female' }, NOW).weeklyLossCapped, false);
    assert.equal(
      calculateMacroTargets({ ...base, weight: 45, biologicalSex: 'female', weightGoal: 'maintain' }, NOW).weeklyLossCapped,
      false
    );
  });

  it('homem pequeno, sedentário e mais velho: sugestão sobe ao piso de 1.500', () => {
    const result = calculateMacroTargets(
      { ...base, weight: 50, biologicalSex: 'male', birthDate: subYears(NOW, 60) },
      NOW
    );
    assert.equal(result.dailyCalorieTarget, CALORIE_FLOOR_MALE_KCAL);
    assert.ok(result.dailyCarbTarget >= 0);
  });
});

describe('CP-N3.4 — calorieGoalFor nunca bate abaixo do piso', () => {
  const targets = (calories: number, extra: Partial<NutritionTargets> = {}): NutritionTargets => ({
    localDate: '2026-12-17' as NutritionTargets['localDate'],
    calories,
    protein: 100,
    carbs: 100,
    fat: 50,
    hydrationMl: 2000,
    goal: 'WeightLoss',
    source: 'manual',
    resolution: 'day',
    ...extra,
  });
  const user = (biologicalSex: 'female' | 'male', hasRealBodyProfile: boolean) => ({
    goal: 'WeightLoss' as const,
    biologicalSex,
    hasRealBodyProfile,
  });

  it('feminino com corpo real (1.200): 1.250 de 1.300 bate', () => {
    assert.equal(calorieGoalFor(targets(1300), user('female', true), 1250).hit, true);
  });

  it('masculino (1.500) e sexo não informado (1.500): 1.250 de 1.300 não bate', () => {
    assert.equal(calorieGoalFor(targets(1300), user('male', true), 1250).hit, false);
    assert.equal(calorieGoalFor(targets(1300), user('female', false), 1250).hit, false);
  });

  it('o piso GRAVADO no dia vence o sexo atual', () => {
    assert.equal(calorieGoalFor(targets(1300, { calorieFloor: 1200 }), user('male', true), 1250).hit, true);
    assert.equal(calorieGoalFor(targets(1300, { calorieFloor: 1500 }), user('female', true), 1250).hit, false);
  });

  it('0 kcal (só água) e meta 0 nunca batem', () => {
    assert.equal(calorieGoalFor(targets(1300), user('female', true), 0).hit, false);
    assert.equal(calorieGoalFor(targets(0), user('female', true), 0).hit, false);
  });
});

describe('CP-N3.4 — backfillOnboardingCompleted', () => {
  type Doc = Record<string, unknown>;
  const updatedAt = new Date('2026-01-02T00:00:00Z');
  const users: Doc[] = [
    { _id: 'blend', blendCount: 3, updatedAt },
    { _id: 'body', blendCount: 0, hasRealBodyProfile: true, createdAt: updatedAt },
    { _id: 'log', blendCount: 0 },
    { _id: 'idle', blendCount: 0 },
  ];
  function fakes() {
    const writes: Doc[][] = [];
    return {
      writes,
      collections: {
        users: {
          async *find(filter: Doc) {
            // Revisão: `null` no Mongo casa o campo ausente OU null (pending com atividade).
            assert.deepEqual(filter, { onboardingCompletedAt: null });
            yield* users;
          },
          async bulkWrite(operations: Doc[]) {
            writes.push(operations);
            return { modifiedCount: operations.length };
          },
        },
        foodLogs: {
          async findOne(filter: Doc) {
            return filter.userId === 'log' ? { _id: 'x' } : null;
          },
        },
      },
    };
  }

  it('dry-run: conta e não escreve', async () => {
    const { writes, collections } = fakes();
    const report = await backfillOnboardingCompleted(collections, { apply: false, now: NOW });
    assert.equal(report.scanned, 4);
    assert.equal(report.activeByBlend, 1);
    assert.equal(report.activeByBody, 1);
    assert.equal(report.activeByFoodLog, 1);
    assert.equal(report.inactiveLeftUnknown, 1);
    assert.equal(report.toMark, 3);
    assert.equal(report.written, 0);
    assert.equal(writes.length, 0);
  });

  it('--apply: escrita condicionada ao campo sem data (ausente ou null), com updatedAt/createdAt/agora', async () => {
    const { writes, collections } = fakes();
    const report = await backfillOnboardingCompleted(collections, { apply: true, now: NOW });
    assert.equal(report.written, 3);
    const operations = writes.flat() as Array<{ updateOne: { filter: Doc; update: { $set: { onboardingCompletedAt: Date } } } }>;
    assert.deepEqual(
      operations.map(op => [op.updateOne.filter._id, op.updateOne.update.$set.onboardingCompletedAt.toISOString()]),
      [
        ['blend', updatedAt.toISOString()],
        ['body', updatedAt.toISOString()],
        ['log', NOW.toISOString()],
      ]
    );
    for (const op of operations) assert.equal(op.updateOne.filter.onboardingCompletedAt, null);
  });
});
