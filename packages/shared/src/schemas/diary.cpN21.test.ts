// CP-N2.1 — Schemas do Diário: PATCH com porção do blend, registros de água no
// /nutrition/day e as respostas que antes não tinham schema (blend, água,
// histórico de suplementos e relatório semanal).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BLEND_PORTION_FRACTIONS } from '../calorieCounter';
import {
  blendHistorySchema,
  blendLogEntrySchema,
  blendLogsTodaySchema,
  createBlendLogResponseSchema,
} from './blendLog';
import {
  createHydrationLogResponseSchema,
  hydrationHistorySchema,
  hydrationTodaySchema,
} from './hydration';
import { nutritionDayHydrationSchema, updateFoodLogSchema } from './nutrition';
import { supplementHistorySchema } from './supplementStack';
import { latestWeeklyReportSchema, weeklyReportResponseSchema } from './weeklyReport';

const ISO = '2026-12-11T12:00:00.000Z';

const blendLog = {
  id: 'b1',
  recipeName: 'Verde',
  protein: 30,
  carbs: 40,
  fat: 8,
  calories: 350,
  blendiModel: 'ProPlus',
  durationSeconds: 60,
  createdAt: ISO,
};

describe('CP-N2.1 — updateFoodLogSchema com porção', () => {
  it('aceita só as frações do blend', () => {
    for (const portionFraction of BLEND_PORTION_FRACTIONS) {
      assert.equal(updateFoodLogSchema.safeParse({ portionFraction }).success, true, String(portionFraction));
    }
    for (const portionFraction of [0, 0.3, 2, '0.5', null]) {
      const result = updateFoodLogSchema.safeParse({ portionFraction });
      assert.equal(result.success, false, String(portionFraction));
      assert.equal(result.error?.issues[0]?.message, 'errors.validation.invalid_option');
    }
  });

  it('corpo vazio (ou só campos desconhecidos) continua inválido', () => {
    assert.equal(updateFoodLogSchema.safeParse({}).success, false);
    assert.equal(updateFoodLogSchema.safeParse({ calories: 10 }).success, false);
  });

  it('manual de antes continua válido', () => {
    assert.equal(updateFoodLogSchema.safeParse({ mealSlot: 'lunch' }).success, true);
    assert.equal(updateFoodLogSchema.safeParse({ localDate: '2026-12-10' }).success, true);
  });
});

describe('CP-N2.1 — água do dia com os registros', () => {
  const base = { totalMl: 500, targetMl: 2500, remainingMl: 2000, goalHit: false };

  it('resposta antiga (sem entries) continua válida', () => {
    assert.equal(nutritionDayHydrationSchema.safeParse(base).success, true);
  });

  it('entries com id, quantidade inteira e hora ISO', () => {
    const entries = [{ id: 'h1', amountMl: 250, createdAt: ISO }];
    assert.equal(nutritionDayHydrationSchema.safeParse({ ...base, entries }).success, true);
    const bad = [{ id: 'h1', amountMl: 2.5, createdAt: ISO }];
    assert.equal(nutritionDayHydrationSchema.safeParse({ ...base, entries: bad }).success, false);
  });
});

describe('CP-N2.1 — respostas de blend', () => {
  it('blend sem nome e sem nota (a API omite) é válido; nome null também', () => {
    const { recipeName: _name, ...withoutName } = blendLog;
    assert.equal(blendLogEntrySchema.safeParse(withoutName).success, true);
    assert.equal(blendLogEntrySchema.safeParse({ ...blendLog, recipeName: null, rating: 4 }).success, true);
    assert.equal(blendLogEntrySchema.safeParse({ ...blendLog, blendiModel: 'Outro' }).success, false);
  });

  it('POST, /today e /history', () => {
    assert.equal(
      createBlendLogResponseSchema.safeParse({
        log: blendLog,
        currentStreak: 2,
        longestStreak: 5,
        blendCount: 9,
        xpAwarded: 15,
        leveledUp: false,
        newLevel: null,
        totalBlends: 9,
      }).success,
      true
    );
    assert.equal(
      blendLogsTodaySchema.safeParse({ totalProtein: 30, totalCarbs: 40, totalCalories: 350, blendCount: 1, logs: [blendLog] })
        .success,
      true
    );
    assert.equal(
      blendHistorySchema.safeParse({
        logs: [blendLog],
        summary: {
          totalProtein: 30,
          totalCarbs: 40,
          totalFat: 8,
          totalCalories: 350,
          blendCount: 1,
          averageDailyProtein: 4.29,
          averageDailyCalories: 50,
        },
        dailyBreakdown: [{ date: '2026-12-11', count: 1, protein: 30, carbs: 40, calories: 350 }],
        total: 1,
        page: 1,
        totalPages: 1,
      }).success,
      true
    );
  });

  it('formato velho (campo faltando) é recusado', () => {
    assert.equal(blendLogsTodaySchema.safeParse({ logs: [] }).success, false);
  });
});

describe('CP-N2.1 — respostas de água e suplementos', () => {
  const entry = { id: 'h1', amountMl: 250, createdAt: ISO };

  it('POST, /today e /history de água', () => {
    assert.equal(
      createHydrationLogResponseSchema.safeParse({
        log: entry,
        totalMl: 250,
        goalMl: 2500,
        xpAwarded: 0,
        leveledUp: false,
        newLevel: null,
      }).success,
      true
    );
    assert.equal(hydrationTodaySchema.safeParse({ totalMl: 250, goalMl: 2500, logs: [entry] }).success, true);
    assert.equal(
      hydrationHistorySchema.safeParse({
        logs: [entry],
        summary: { totalMl: 250, averageDailyMl: 35.71 },
        dailyBreakdown: [{ date: '2026-12-11', totalMl: 250 }],
        dailyHydrationTarget: 2500,
        total: 1,
        page: 1,
        totalPages: 1,
      }).success,
      true
    );
  });

  it('/supplement-logs/history', () => {
    const item = {
      supplementId: 's1',
      name: 'Creatina',
      dosage: '1',
      timing: 'morning',
      isActive: true,
      order: 0,
      dailyTargetCount: 1,
    };
    assert.equal(
      supplementHistorySchema.safeParse({
        history: [{ date: '2026-12-11', checkedSupplements: [item], missedSupplements: [], adherenceRate: 100 }],
        summary: { averageAdherence: 100 },
      }).success,
      true
    );
  });
});

describe('CP-N2.1 — relatório semanal', () => {
  const report = {
    id: 'r1',
    weekStartDate: '2026-11-30',
    weekEndDate: '2026-12-06',
    data: {
      nutrition: { blendCount: 3, avgProteinPerDay: 120, proteinGoalHitDays: 2, bestDay: { date: '2026-12-01', proteinAmount: 160 } },
      hydration: { totalMl: 14000, avgDailyMl: 2000, goalHitDays: 3, dailyBreakdown: [2000, 2000, 2000, 2000, 2000, 2000, 2000] },
      supplements: { adherenceRate: 0.8, perfectDays: 4, topSupplement: 'A', bottomSupplement: 'B' },
      gamification: { xpEarned: 200, currentLevel: 3, missionsCompleted: 5, currentStreak: 4, levelUpOccurred: false },
    },
    createdAt: ISO,
  };

  it('recorte da API (sem os campos que o servidor tira)', () => {
    assert.equal(weeklyReportResponseSchema.safeParse(report).success, true);
  });

  it('/latest com e sem relatório', () => {
    assert.equal(latestWeeklyReportSchema.safeParse({ hasReport: true, ...report }).success, true);
    assert.equal(latestWeeklyReportSchema.safeParse({ hasReport: false, nextReportDate: ISO }).success, true);
    assert.equal(latestWeeklyReportSchema.safeParse({ hasReport: false }).success, false);
  });
});
