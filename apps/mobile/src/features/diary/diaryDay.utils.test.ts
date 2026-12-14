// CP-N2.1 — Regras do Dia do Diário: limites de data, "Ontem", refeições na
// ordem, blend da fila sem duplicar, somas acompanhando o apagar, meta 0.
import type { FoodLogResponse, LocalDate, NutritionDayResponse } from '@blendi/shared';

import type { PendingBlendLog } from '../../utils/pendingBlends.utils';
import {
  buildMealGroups,
  canGoToNextDay,
  canGoToPreviousDay,
  clampDiaryDate,
  diaryDateTitle,
  targetProgress,
  visibleTotals,
  visibleWaterTotal,
} from './diaryDay.utils';

jest.mock('./diaryUndo', () => ({
  diaryItemKey: (target: { kind: string; id?: string; clientRequestId?: string }) =>
    target.kind === 'queue' ? `queue:${target.clientRequestId}` : `${target.kind}:${target.id}`,
}));

const TODAY = '2026-12-11' as LocalDate;

function foodLog(overrides: Partial<FoodLogResponse>): FoodLogResponse {
  return {
    id: 'f1',
    localDate: TODAY,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ id: 'i1', name: 'Arroz', calories: 200, protein: 4, carbs: 44, fat: 0.4 }],
    totals: { calories: 200, protein: 4, carbs: 44, fat: 0.4 },
    clientRequestId: '11111111-1111-4111-8111-111111111111',
    blendLogId: null,
    macroMismatch: false,
    createdAt: '2026-12-11T15:00:00.000Z',
    updatedAt: '2026-12-11T15:00:00.000Z',
    ...overrides,
  };
}

function pending(overrides: Partial<PendingBlendLog>): PendingBlendLog {
  return {
    localId: 'l1',
    queuedAt: '2026-12-11T10:00:00.000Z',
    attemptCount: 0,
    clientRequestId: '22222222-2222-4222-8222-222222222222',
    localDate: TODAY,
    mealSlot: 'breakfast',
    completedAt: '2026-12-11T10:00:00.000Z',
    recipeName: 'Verde',
    protein: 20,
    carbs: 30,
    fat: 10,
    calories: 290,
    blendiModel: 'Lite',
    durationSeconds: 60,
    portionFraction: 0.5,
    ...overrides,
  };
}

describe('datas do Diário', () => {
  it('limites: hoje e hoje − 30 (DATE_RULES); futuro não', () => {
    expect(clampDiaryDate('2026-12-12' as LocalDate, TODAY)).toBe(TODAY);
    expect(clampDiaryDate('2026-11-01' as LocalDate, TODAY)).toBe('2026-11-11');
    expect(canGoToNextDay(TODAY, TODAY)).toBe(false);
    expect(canGoToNextDay('2026-12-10' as LocalDate, TODAY)).toBe(true);
    expect(canGoToPreviousDay('2026-11-11' as LocalDate, TODAY)).toBe(false);
    expect(canGoToPreviousDay('2026-11-12' as LocalDate, TODAY)).toBe(true);
  });

  it('título: Hoje, Ontem (dia de calendário anterior) ou data', () => {
    expect(diaryDateTitle(TODAY, TODAY)).toBe('today');
    expect(diaryDateTitle('2026-12-10' as LocalDate, TODAY)).toBe('yesterday');
    expect(diaryDateTitle('2026-12-09' as LocalDate, TODAY)).toBe('date');
    // Virada de mês/ano.
    expect(diaryDateTitle('2025-12-31' as LocalDate, '2026-01-01' as LocalDate)).toBe('yesterday');
    // 9/mar/2026 (dia depois do horário de verão de NY): ontem é 8/mar.
    expect(diaryDateTitle('2026-03-08' as LocalDate, '2026-03-09' as LocalDate)).toBe('yesterday');
  });
});

describe('refeições do dia', () => {
  it('todas as refeições na ordem de MEAL_SLOTS, vazias com título', () => {
    const groups = buildMealGroups([foodLog({})], [], TODAY, new Set());
    expect(groups.map(group => group.mealSlot)).toEqual([
      'breakfast', 'morning_snack', 'lunch', 'afternoon_snack', 'dinner', 'supper', 'other',
    ]);
    expect(groups.find(group => group.mealSlot === 'lunch')?.rows).toHaveLength(1);
    expect(groups.find(group => group.mealSlot === 'dinner')?.rows).toHaveLength(0);
  });

  it('blend da fila do mesmo dia aparece (parte bebida); outro dia não; já no servidor não duplica', () => {
    const queued = pending({});
    const otherDay = pending({ clientRequestId: '33333333-3333-4333-8333-333333333333', localDate: '2026-12-10' as LocalDate });
    const alreadySent = pending({ clientRequestId: '11111111-1111-4111-8111-111111111111' });
    const groups = buildMealGroups([foodLog({})], [queued, otherDay, alreadySent, queued], TODAY, new Set());
    const breakfast = groups.find(group => group.mealSlot === 'breakfast')!.rows;
    expect(breakfast).toHaveLength(1);
    expect(breakfast[0]).toMatchObject({ kind: 'pending', totals: { calories: 145, protein: 10, carbs: 15, fat: 5 } });
    const all = groups.flatMap(group => group.rows);
    expect(all).toHaveLength(2);
  });

  it('escondido (apagando) some da lista e das somas', () => {
    const day = {
      localDate: TODAY,
      logs: [foodLog({}), foodLog({ id: 'f2', totals: { calories: 100, protein: 10, carbs: 0, fat: 5 } })],
      totals: { calories: 300, protein: 14, carbs: 44, fat: 5.4 },
      hydration: { totalMl: 750, targetMl: 2000, remainingMl: 1250, goalHit: false, entries: [
        { id: 'w1', amountMl: 250, createdAt: '2026-12-11T10:00:00.000Z' },
        { id: 'w2', amountMl: 500, createdAt: '2026-12-11T11:00:00.000Z' },
      ] },
    } as unknown as NutritionDayResponse;
    const hidden = new Set(['food:f2', 'water:w2']);
    expect(buildMealGroups(day.logs, [], TODAY, hidden).flatMap(group => group.rows)).toHaveLength(1);
    expect(visibleTotals(day, hidden)).toEqual({ calories: 200, protein: 4, carbs: 44, fat: 0.4 });
    expect(visibleWaterTotal(day, hidden)).toBe(250);
  });

  it('meta 0 nunca vira "batida" (barra vazia)', () => {
    expect(targetProgress(500, 0)).toBe(0);
    expect(targetProgress(0, 0)).toBe(0);
    expect(targetProgress(1500, 1000)).toBe(1);
  });
});
