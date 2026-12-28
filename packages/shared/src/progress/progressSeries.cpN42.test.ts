// CP-N4.2 — Regras de Minha dieta, Água e Suplementos.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DIET_DEFAULT_DAY_TYPE_ID, MEAL_ON_TIME_WINDOW_MINUTES } from '../diet/dietConstants';
import { addDays, localDateRange, type LocalDate } from '../dates';
import {
  blendCaloriesShare,
  dietAdherenceSliceOf,
  dietAdherenceSummary,
  dietDayPlan,
  dietVersionOn,
  hydrationGoalHit,
  hydrationSeries,
  supplementDaySeries,
  type DietAdherenceDayInput,
  type DietAdherenceMarkLike,
  type DietVersionLike,
} from './progressSeries';

const TODAY = '2026-12-28' as LocalDate; // segunda-feira
const NOON = 12 * 60;
const clock = { today: TODAY, nowMinutes: NOON };
const day = (offset: number) => addDays(TODAY, offset);

function version(overrides: Partial<DietVersionLike> = {}): DietVersionLike {
  return {
    activeFrom: day(-60),
    activeTo: null,
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, weekdays: [] }],
    meals: [
      { id: 'breakfast', name: 'Café', time: '07:30' },
      { id: 'lunch', name: 'Almoço', time: '12:30' },
      { id: 'dinner', name: 'Jantar', time: '20:00' },
    ],
    ...overrides,
  };
}

function mark(mealId: string, status: string, portionFraction?: number, overrides: Partial<DietAdherenceMarkLike> = {}): DietAdherenceMarkLike {
  return { source: 'diet_plan', status, dietMealId: mealId, createdAt: new Date(), portionFraction: portionFraction ?? null, ...overrides };
}

function dayInput(date: LocalDate, logs: DietAdherenceMarkLike[], plan: DietVersionLike = version(), isPro = true): DietAdherenceDayInput {
  return { localDate: date, logs, ...dietDayPlan(plan, date, isPro) };
}

describe('CP-N4.2 — versão e tipo de dia', () => {
  it('a versão que valia no dia (activeTo exclusivo; sem versão = null)', () => {
    const v1 = version({ activeFrom: day(-10), activeTo: day(-3) });
    const v2 = version({ activeFrom: day(-3) });
    assert.equal(dietVersionOn([v2, v1], day(-4)), v1);
    assert.equal(dietVersionOn([v2, v1], day(-3)), v2);
    assert.equal(dietVersionOn([v1], day(-3)), null);
    assert.equal(dietVersionOn([v1], day(-11)), null);
  });

  it('Pro pelo calendário; grátis sempre all_days (decisão 1)', () => {
    const plan = version({
      dayTypes: [
        { id: DIET_DEFAULT_DAY_TYPE_ID, weekdays: [] },
        { id: 'training', weekdays: [1] },
      ],
      meals: [
        { id: 'pre', name: 'Pré-treino', time: '06:00', dayTypeIds: ['training'] },
        { id: 'lunch', name: 'Almoço', time: '12:30' },
        { id: 'rest', name: 'Lanche do descanso', time: '16:00', dayTypeIds: [DIET_DEFAULT_DAY_TYPE_ID] },
      ],
    });
    const pro = dietDayPlan(plan, TODAY, true);
    assert.equal(pro.dayTypeId, 'training');
    assert.deepEqual(pro.plannedMeals.map(meal => meal.id), ['pre', 'lunch']);
    const free = dietDayPlan(plan, TODAY, false);
    assert.equal(free.dayTypeId, DIET_DEFAULT_DAY_TYPE_ID);
    assert.deepEqual(free.plannedMeals.map(meal => meal.id), ['lunch', 'rest']);
  });
});

describe('CP-N4.2 — aderência à dieta', () => {
  it('fatias: comi, em parte (¼ ½ ¾), diferente, pulei; fração 1 é comi', () => {
    assert.equal(dietAdherenceSliceOf({ status: 'eaten', portionFraction: null }), 'eaten');
    assert.equal(dietAdherenceSliceOf({ status: 'eaten', portionFraction: 1 }), 'eaten');
    assert.equal(dietAdherenceSliceOf({ status: 'eaten', portionFraction: 0.5 }), 'partial');
    assert.equal(dietAdherenceSliceOf({ status: 'deviated', portionFraction: null }), 'deviated');
    assert.equal(dietAdherenceSliceOf({ status: 'skipped', portionFraction: null }), 'skipped');
  });

  it('(comi + em parte) ÷ planejadas; sem marcar entra como 5ª fatia', () => {
    const summary = dietAdherenceSummary(
      [
        dayInput(day(-2), [mark('breakfast', 'eaten'), mark('lunch', 'eaten', 0.5), mark('dinner', 'deviated')]),
        dayInput(day(-1), [mark('breakfast', 'skipped'), mark('lunch', 'eaten', 0.75)]),
      ],
      clock
    );
    assert.deepEqual(
      { planned: summary.planned, eaten: summary.eaten, partial: summary.partial, deviated: summary.deviated, skipped: summary.skipped, unmarked: summary.unmarked },
      { planned: 6, eaten: 1, partial: 2, deviated: 1, skipped: 1, unmarked: 1 }
    );
    assert.equal(summary.followed, 3);
    assert.equal(summary.followedPercent, 50);
    assert.deepEqual(summary.partialByFraction, [
      { fraction: 0.5, count: 1 },
      { fraction: 0.75, count: 1 },
    ]);
    assert.equal(summary.daysWithDiet, 2);
    assert.deepEqual(summary.days, [
      { localDate: day(-2), planned: 3, followed: 2 },
      { localDate: day(-1), planned: 2 + 1, followed: 1 },
    ]);
  });

  it('cópia, copy + deviated e registro manual não contam; órfã e outro tipo de dia ficam fora', () => {
    const plan = version({
      dayTypes: [
        { id: DIET_DEFAULT_DAY_TYPE_ID, weekdays: [] },
        { id: 'training', weekdays: [1] },
      ],
      meals: [
        { id: 'lunch', name: 'Almoço', time: '12:00' },
        { id: 'pre', name: 'Pré', time: '06:00', dayTypeIds: ['training'] },
      ],
    });
    const sunday = day(-1);
    const summary = dietAdherenceSummary(
      [
        dayInput(
          sunday,
          [
            mark('lunch', 'eaten', undefined, { source: 'copy' }),
            mark('lunch', 'deviated', undefined, { source: 'copy' }),
            { source: 'manual', status: 'eaten', createdAt: new Date() },
            mark('pre', 'eaten'), // de outro tipo de dia
            mark('gone', 'eaten'), // saiu da versão
          ],
          plan
        ),
      ],
      clock
    );
    assert.equal(summary.planned, 1);
    assert.equal(summary.unmarked, 1);
    assert.equal(summary.followedPercent, 0);
    assert.equal(summary.offDayTypeMarks, 1);
    assert.equal(summary.orphanMarks, 1);
  });

  it('hoje: a marcação conta; sem marcar só depois do horário + a folga; sem horário espera o dia', () => {
    const plan = version({
      meals: [
        { id: 'breakfast', name: 'Café', time: '07:30' },
        { id: 'lunch', name: 'Almoço', time: '11:30' },
        { id: 'snack', name: 'Lanche' },
        { id: 'dinner', name: 'Jantar', time: '20:00' },
      ],
    });
    const lunchMinutes = 11 * 60 + 30;
    const early = dietAdherenceSummary([dayInput(TODAY, [mark('dinner', 'eaten')], plan)], {
      today: TODAY,
      nowMinutes: lunchMinutes + MEAL_ON_TIME_WINDOW_MINUTES - 1,
    });
    // Café (passou) sem marcar + jantar marcado antes da hora.
    assert.deepEqual([early.planned, early.unmarked, early.eaten], [2, 1, 1]);
    const late = dietAdherenceSummary([dayInput(TODAY, [mark('dinner', 'eaten')], plan)], {
      today: TODAY,
      nowMinutes: lunchMinutes + MEAL_ON_TIME_WINDOW_MINUTES,
    });
    assert.deepEqual([late.planned, late.unmarked], [3, 2]);
    // Ontem, a refeição sem horário entra.
    assert.equal(dietAdherenceSummary([dayInput(day(-1), [], plan)], clock).planned, 4);
  });

  it('versões diferentes no período; o nome é o da versão mais recente; dia futuro não conta', () => {
    const old = version({ activeFrom: day(-10), activeTo: day(-1), meals: [{ id: 'lunch', name: 'Almoço antigo', time: '12:00' }] });
    const current = version({ activeFrom: day(-1), meals: [{ id: 'lunch', name: 'Almoço novo', time: '12:00' }, { id: 'tea', name: 'Chá', time: '16:00' }] });
    const summary = dietAdherenceSummary(
      [
        dayInput(day(-1), [mark('lunch', 'eaten'), mark('tea', 'eaten')], current),
        dayInput(day(-2), [mark('lunch', 'skipped')], old),
        dayInput(day(1), [], current),
      ],
      clock
    );
    assert.deepEqual(summary.byMeal, [
      { mealId: 'lunch', name: 'Almoço novo', planned: 2, followed: 1, percent: 50 },
      { mealId: 'tea', name: 'Chá', planned: 1, followed: 1, percent: 100 },
    ]);
    assert.equal(summary.daysWithDiet, 2);
    assert.equal(summary.followedPercent, 66.7);
  });

  it('sem dieta: nada planejado e percentual null', () => {
    const summary = dietAdherenceSummary([], clock);
    assert.equal(summary.planned, 0);
    assert.equal(summary.followedPercent, null);
    assert.deepEqual(summary.byMeal, []);
  });

  it('duas marcações da mesma refeição no dia: vale a mais recente', () => {
    const summary = dietAdherenceSummary(
      [
        dayInput(day(-1), [
          mark('lunch', 'skipped', undefined, { createdAt: new Date('2026-12-27T15:00:00Z') }),
          mark('lunch', 'eaten', undefined, { createdAt: new Date('2026-12-27T12:00:00Z'), clientMarkedAt: new Date('2026-12-27T16:00:00Z') }),
        ]),
      ],
      clock
    );
    assert.equal(summary.eaten, 1);
    assert.equal(summary.skipped, 0);
  });
});

describe('CP-N4.2 — calorias dos blends', () => {
  it('kcal de blend ÷ kcal do período; sem blend = null', () => {
    assert.equal(blendCaloriesShare({ manual: 1500, diet_plan: 1000, blend: 500 }), 16.7);
    assert.equal(blendCaloriesShare({ manual: 1500 }), null);
    assert.equal(blendCaloriesShare({ blend: 0, manual: 100 }), null);
    assert.equal(blendCaloriesShare({}), null);
    assert.equal(blendCaloriesShare({ blend: 300 }), 100);
  });
});

describe('CP-N4.2 — água', () => {
  it('meta 0 nunca conta', () => {
    assert.equal(hydrationGoalHit(3000, 0), false);
    assert.equal(hydrationGoalHit(2500, 2500), true);
  });

  it('meta variando: linha na média e targetVaries; dia sem água fora da média; hoje fora da média', () => {
    const series = hydrationSeries(
      [
        { localDate: day(-3), totalMl: 2000, targetMl: 2000 },
        { localDate: day(-2), totalMl: 0, targetMl: 3000 },
        { localDate: day(-1), totalMl: 3200, targetMl: 3000 },
        { localDate: TODAY, totalMl: 500, targetMl: 3000 },
      ],
      TODAY
    );
    assert.equal(series.averageMl, 2600);
    assert.equal(series.goalDays, 2);
    assert.equal(series.targetVaries, true);
    assert.equal(series.targetLineMl, 2750);
    assert.deepEqual(series.days.map(item => item.hit), [true, false, true, false]);
  });

  it('meta igual em todos os dias: a linha é a meta', () => {
    const series = hydrationSeries([{ localDate: day(-1), totalMl: 0, targetMl: 2500 }], TODAY);
    assert.equal(series.targetVaries, false);
    assert.equal(series.targetLineMl, 2500);
    assert.equal(series.averageMl, null);
  });
});

describe('CP-N4.2 — suplementos', () => {
  const span = { from: day(-6), to: TODAY };
  const log = (supplementId: string, offset: number, consumedCount = 1, targetCount = 1) => ({
    supplementId,
    logDate: day(offset),
    consumedCount,
    targetCount,
  });

  it('entrou no meio: antes não conta; "desde"; hoje sem marcar não conta nem quebra a sequência', () => {
    const [vitamin] = supplementDaySeries({
      periods: [{ supplementId: 'vit', name: 'Vitamina D', from: day(-3), to: null }],
      logs: [log('vit', -3), log('vit', -2), log('vit', -1)],
      span,
      today: TODAY,
    });
    assert.ok(vitamin);
    assert.deepEqual(vitamin.days, ['notInStack', 'notInStack', 'notInStack', 'taken', 'taken', 'taken', 'pending']);
    assert.deepEqual([vitamin.taken, vitamin.eligible, vitamin.currentStreak], [3, 3, 3]);
    assert.equal(vitamin.since, day(-3));
  });

  it('saiu no meio: depois de sair não conta; o registro antigo continua', () => {
    const [creatine] = supplementDaySeries({
      periods: [{ supplementId: 'cre', name: 'Creatina', from: null, to: day(-2) }],
      logs: [log('cre', -5), log('cre', -3)],
      span,
      today: TODAY,
    });
    assert.ok(creatine);
    assert.deepEqual(creatine.days, ['missed', 'taken', 'missed', 'taken', 'notInStack', 'notInStack', 'notInStack']);
    assert.deepEqual([creatine.taken, creatine.eligible, creatine.currentStreak, creatine.since], [2, 4, 0, null]);
  });

  it('dose múltipla: todas = tomou; parte = meio (não conta como tomado e quebra a sequência)', () => {
    const [whey] = supplementDaySeries({
      periods: [{ supplementId: 'whey', name: 'Whey', from: null, to: null }],
      logs: [log('whey', -2, 2, 2), log('whey', -1, 1, 2), log('whey', 0, 2, 2)],
      span: { from: day(-2), to: TODAY },
      today: TODAY,
    });
    assert.ok(whey);
    assert.deepEqual(whey.days, ['taken', 'partial', 'taken']);
    assert.deepEqual([whey.taken, whey.partial, whey.eligible, whey.currentStreak], [2, 1, 3, 1]);
  });

  it('sequência olha para trás do período (streakFrom) e para no 1º dia sem dose', () => {
    const logs = localDateRange(day(-20), day(-1)).map(date => ({ supplementId: 'omega', logDate: date, consumedCount: 1, targetCount: 1 }));
    const [omega] = supplementDaySeries({
      periods: [{ supplementId: 'omega', name: 'Ômega 3', from: day(-25), to: null }],
      logs,
      span,
      today: TODAY,
      streakFrom: day(-89),
    });
    assert.ok(omega);
    assert.equal(omega.currentStreak, 20);
    assert.equal(omega.since, null);
  });

  it('pausa e volta: dois períodos; suplemento sem período só com registro aparece; sem nada no período some', () => {
    const series = supplementDaySeries({
      periods: [
        { supplementId: 'mag', name: 'Magnésio', from: day(-6), to: day(-4) },
        { supplementId: 'mag', name: 'Magnésio', from: day(-2), to: null },
        { supplementId: 'old', name: 'Antigo', from: day(-60), to: day(-30) },
      ],
      logs: [{ ...log('legacy', -1), name: 'Zinco' }],
      span,
      today: TODAY,
    });
    assert.deepEqual(series.map(item => item.supplementId), ['mag', 'legacy']);
    assert.deepEqual(series[0]?.days, ['missed', 'missed', 'notInStack', 'notInStack', 'missed', 'missed', 'pending']);
    assert.equal(series[1]?.name, 'Zinco');
    assert.deepEqual(series[1]?.days, ['notInStack', 'notInStack', 'notInStack', 'notInStack', 'notInStack', 'taken', 'notInStack']);
  });
});

describe('CP-N4.2 — coerência com um cenário pequeno de números conhecidos', () => {
  // Como o seed do N4.0 em miniatura: 3 refeições por dia em 4 dias (uma
  // versão), 2 blends, e a Vitamina D entrando no meio do período.
  it('aderência, blends e suplementos batem com a conta à mão', () => {
    const days = [-4, -3, -2, -1].map(offset =>
      dayInput(day(offset), [mark('breakfast', 'eaten'), mark('lunch', offset === -2 ? 'skipped' : 'eaten', offset === -3 ? 0.5 : undefined), mark('dinner', 'deviated')])
    );
    const diet = dietAdherenceSummary(days, clock);
    // 12 planejadas: 4 café comi, 2 almoço comi + 1 em parte + 1 pulei, 4 jantar diferente.
    assert.deepEqual([diet.planned, diet.eaten, diet.partial, diet.skipped, diet.deviated, diet.unmarked], [12, 6, 1, 1, 4, 0]);
    assert.equal(diet.followedPercent, 58.3);

    assert.equal(blendCaloriesShare({ diet_plan: 7200, blend: 800 }), 10);

    const [vitamin] = supplementDaySeries({
      periods: [{ supplementId: 'vit', name: 'Vitamina D', from: day(-11), to: null }],
      logs: localDateRange(day(-11), day(-1)).map(date => ({ supplementId: 'vit', logDate: date, consumedCount: 1, targetCount: 1 })),
      span: { from: day(-29), to: TODAY },
      today: TODAY,
    });
    assert.ok(vitamin);
    assert.equal(vitamin.since, day(-11));
    assert.deepEqual([vitamin.taken, vitamin.eligible, vitamin.currentStreak], [11, 11, 11]);
    assert.equal(vitamin.days.filter(state => state === 'notInStack').length, 18);
  });
});
