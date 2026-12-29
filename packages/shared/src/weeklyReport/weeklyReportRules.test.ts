// CP-N4.4 — Regras do relatório semanal: frase da capa, melhor dia, mapa da
// dieta e seções do grátis.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DIET_DEFAULT_DAY_TYPE_ID } from '../diet/dietConstants';
import { addDays, type LocalDate } from '../dates';
import { DAY_LEVEL } from '../progress/progressConstants';
import { dietDayPlan, type DietAdherenceMarkLike, type DietVersionLike } from '../progress/progressSeries';
import {
  WEEKLY_HEADLINE_FREE_SKIPPED,
  WEEKLY_HEADLINE_KEYS,
  WEEKLY_HEADLINE_MAX_CHARS,
  WEEKLY_HEADLINE_THRESHOLDS,
  WEEKLY_REPORT_FREE_SECTIONS,
  WEEKLY_REPORT_SECTIONS,
  WEEKLY_COMPARISON_METRICS,
  WEEKLY_COMPARISON_TONE,
  WEEKLY_COMPARISON_UNIT,
} from './weeklyReportConstants';
import { WEEKLY_HEADLINES, formatWeeklyHeadline } from './weeklyHeadlines';
import {
  goalsHitOn,
  weeklyBestDay,
  weeklyDietMap,
  weeklyFreeHeadline,
  weeklyHeadline,
  weeklyReportLockedSections,
  weeklyComparisonDelta,
  weeklyComparisonTrend,
  weeklyCoverComparison,
  type WeeklyReportDayFacts,
} from './weeklyReportRules';

const MONDAY = '2026-12-21' as LocalDate;
const WEEK = Array.from({ length: 7 }, (_, index) => addDays(MONDAY, index));
const TODAY = '2026-12-28' as LocalDate;
const clock = { today: TODAY, nowMinutes: 12 * 60 };

/** Um dia registrado "médio": nada batido. */
function fact(index: number, overrides: Partial<WeeklyReportDayFacts> = {}): WeeklyReportDayFacts {
  return {
    localDate: WEEK[index] as LocalDate,
    logCount: 3,
    protein: 80,
    proteinTarget: 150,
    hydrationMl: 1000,
    hydrationTargetMl: 2500,
    calorieGoalHit: false,
    completenessLevel: DAY_LEVEL.food,
    diet: null,
    ...overrides,
  };
}
const empty = (index: number) => fact(index, { logCount: 0, protein: 0, hydrationMl: 0, completenessLevel: DAY_LEVEL.empty });
const week = (make: (index: number) => WeeklyReportDayFacts) => WEEK.map((_, index) => make(index));
const headlineOf = (days: WeeklyReportDayFacts[], extra: Partial<Parameters<typeof weeklyHeadline>[0]> = {}) =>
  weeklyHeadline({ days, dietFollowedPercent: null, supplements: null, ...extra });

describe('CP-N4.4 — frase da capa: cada regra', () => {
  it('semana sem nada: noLogs', () => {
    assert.deepEqual(headlineOf(week(empty)), { key: 'noLogs', params: {} });
  });

  it('semana redonda: dias completos', () => {
    const days = week(index => fact(index, { completenessLevel: index < 5 ? DAY_LEVEL.complete : DAY_LEVEL.food }));
    assert.deepEqual(headlineOf(days), { key: 'roundWeek', params: { days: 5 } });
  });

  it('dieta seguida: % arredondado', () => {
    assert.deepEqual(headlineOf(week(fact), { dietFollowedPercent: 92.4 }), { key: 'dietStrong', params: { percent: 92 } });
  });

  it('constante com proteína quase lá (≥ 80% e < 100%)', () => {
    const days = week(index => fact(index, { protein: 130, proteinTarget: 150 }));
    assert.equal(headlineOf(days).key, 'steadyProteinClose');
  });

  it('constante com proteína em dia', () => {
    const days = week(index => fact(index, { protein: index < 5 ? 160 : 150, proteinTarget: 150 }));
    // média ≥ 100%: não é "quase lá"
    assert.equal(headlineOf(days).key, 'steadyProteinHit');
  });

  it('água em dia e fim de semana sem registro', () => {
    const days = week(index => (index >= 5 ? empty(index) : fact(index, { hydrationMl: 2600 })));
    assert.equal(headlineOf(days).key, 'waterWeekendMissing');
  });

  it('água em dia (com o fim de semana registrado)', () => {
    const days = week(index => fact(index, { hydrationMl: index < 5 ? 2600 : 0 }));
    assert.deepEqual(headlineOf(days), { key: 'waterStrong', params: { days: 5, total: 7 } });
  });

  it('dias úteis registrados e fim de semana de fora', () => {
    const days = week(index => (index >= 5 ? empty(index) : fact(index)));
    assert.equal(headlineOf(days).key, 'weekendMissing');
  });

  it('semana constante', () => {
    const days = week(index => (index === 3 ? empty(index) : fact(index)));
    assert.deepEqual(headlineOf(days), { key: 'steady', params: { days: 6, total: 7 } });
  });

  it('suplementos em dia', () => {
    const days = week(index => (index < 3 ? fact(index) : empty(index)));
    assert.equal(headlineOf(days, { supplements: { taken: 19, eligible: 21 } }).key, 'supplementsStrong');
    assert.equal(headlineOf(days, { supplements: { taken: 10, eligible: 21 } }).key, 'started');
    assert.equal(headlineOf(days, { supplements: { taken: 0, eligible: 0 } }).key, 'started');
  });

  it('grátis: pula as regras de seção bloqueada (água e suplementos) e cai na seguinte', () => {
    const water = week(index => fact(index, { hydrationMl: index < 5 ? 2600 : 0 }));
    assert.equal(headlineOf(water).key, 'waterStrong');
    assert.deepEqual(weeklyFreeHeadline({ days: water, dietFollowedPercent: null, supplements: null }), {
      key: 'steady',
      params: { days: 7, total: 7 },
    });
    const waterWeekend = week(index => (index >= 5 ? empty(index) : fact(index, { hydrationMl: 2600 })));
    assert.equal(weeklyFreeHeadline({ days: waterWeekend, dietFollowedPercent: null, supplements: null }).key, 'weekendMissing');
    const supplements = week(index => (index < 3 ? fact(index) : empty(index)));
    assert.equal(
      weeklyFreeHeadline({ days: supplements, dietFollowedPercent: null, supplements: { taken: 19, eligible: 21 } }).key,
      'started',
    );
    // Nenhuma frase do grátis sai de uma regra pulada.
    for (const days of [water, waterWeekend, supplements]) {
      const key = weeklyFreeHeadline({ days, dietFollowedPercent: null, supplements: { taken: 21, eligible: 21 } }).key;
      assert.ok(!(WEEKLY_HEADLINE_FREE_SKIPPED as readonly string[]).includes(key), key);
    }
  });

  it('calorias na faixa', () => {
    // Fim de semana registrado (senão vale "faltou o fim de semana").
    const days = week(index => ([0, 1, 5, 6].includes(index) ? fact(index, { calorieGoalHit: true }) : empty(index)));
    assert.deepEqual(headlineOf(days), { key: 'caloriesInRange', params: { days: 4 } });
  });

  it('o resto: started com os dias com qualquer registro', () => {
    const days = week(index => (index < 2 ? fact(index) : index === 2 ? empty(index) : { ...empty(index), completenessLevel: DAY_LEVEL.extrasOnly }));
    assert.deepEqual(headlineOf(days), { key: 'started', params: { days: 6, total: 7 } });
  });
});

describe('CP-N4.4 — frase da capa: prioridade e cuidado', () => {
  it('vale a primeira regra da lista', () => {
    const days = week(index => fact(index, { completenessLevel: DAY_LEVEL.complete, hydrationMl: 2600, calorieGoalHit: true }));
    assert.equal(headlineOf(days, { dietFollowedPercent: 100 }).key, 'roundWeek');
    assert.equal(WEEKLY_HEADLINE_KEYS.indexOf('roundWeek') < WEEKLY_HEADLINE_KEYS.indexOf('dietStrong'), true);
  });

  it('nunca comemora dia abaixo do piso: calorias dentro da faixa sem "hit" não contam', () => {
    // O "hit" já vem de calorieGoalFor, que exige o piso: um dia na faixa e abaixo do piso chega com false.
    const days = week(index => fact(index, { calorieGoalHit: false, completenessLevel: DAY_LEVEL.food }));
    const key = headlineOf(days.map((day, index) => (index > 3 ? { ...day, logCount: 0, completenessLevel: DAY_LEVEL.empty } : day))).key;
    assert.notEqual(key, 'caloriesInRange');
    assert.notEqual(key, 'roundWeek');
  });

  it('os limiares saem das constantes', () => {
    const days = week(index =>
      index < WEEKLY_HEADLINE_THRESHOLDS.calorieGoalDays - 1 ? fact(index, { calorieGoalHit: true }) : empty(index)
    );
    assert.notEqual(headlineOf(days).key, 'caloriesInRange');
  });

  it('chave + parâmetros (o texto não vai na resposta)', () => {
    const result = headlineOf(week(fact), { dietFollowedPercent: 95 });
    assert.equal(typeof result.key, 'string');
    assert.ok(Object.values(result.params).every(value => typeof value === 'number'));
  });
});

describe('CP-N4.4 — frases prontas', () => {
  const biggest = { percent: 100, days: 7, total: 7 };

  it('toda regra tem frase em en e pt-BR, e nada sobra', () => {
    for (const locale of ['en', 'pt-BR'] as const) {
      assert.deepEqual(Object.keys(WEEKLY_HEADLINES[locale]).sort(), [...WEEKLY_HEADLINE_KEYS].sort());
    }
  });

  it('curtas, sem travessão, sem "!" e sem falar de peso ou de comer pouco', () => {
    for (const locale of ['en', 'pt-BR'] as const) {
      for (const key of WEEKLY_HEADLINE_KEYS) {
        const text = formatWeeklyHeadline(key, biggest, locale) ?? '';
        assert.ok(text.length > 0 && text.length <= WEEKLY_HEADLINE_MAX_CHARS, `${locale}.${key}: ${text.length}`);
        assert.doesNotMatch(text, /[!—–]/, `${locale}.${key}`);
        assert.doesNotMatch(text, /\{\{/, `${locale}.${key}`);
        assert.doesNotMatch(text.toLowerCase(), /\b(peso|weight|pouc\w*|baix\w*|low|less|menos|falh\w*|fail\w*)\b/u, `${locale}.${key}`);
      }
    }
  });

  it('monta com os números formatados; chave desconhecida = null; idioma desconhecido = en', () => {
    assert.equal(formatWeeklyHeadline('steady', { days: 6, total: 7 }, 'pt-BR'), 'Semana constante, 6 de 7 dias registrados.');
    assert.equal(formatWeeklyHeadline('dietStrong', { percent: 92 }, 'en', value => `<${value}>`), 'Diet followed in <92>% of planned meals.');
    assert.equal(formatWeeklyHeadline('fromTheFuture', {}, 'pt-BR'), null);
    assert.equal(formatWeeklyHeadline('noLogs', {}, 'fr'), WEEKLY_HEADLINES.en.noLogs);
  });
});

describe('CP-N4.4 — melhor dia', () => {
  it('o dia com mais metas, com o motivo só das batidas', () => {
    const days = week(fact);
    days[2] = fact(2, { calorieGoalHit: true, protein: 151, proteinTarget: 150, hydrationMl: 2600, diet: { planned: 4, followed: 4 } });
    days[4] = fact(4, { calorieGoalHit: true, protein: 160 });
    assert.deepEqual(weeklyBestDay(days), {
      localDate: WEEK[2],
      goalsHit: 4,
      reason: { meals: { followed: 4, planned: 4 }, calorieInRange: true, proteinG: 151, waterMl: 2600 },
    });
  });

  it('empate: % da dieta do dia, depois proteína, depois o mais cedo', () => {
    const days = week(fact);
    days[1] = fact(1, { calorieGoalHit: true, diet: { planned: 4, followed: 3 } });
    days[3] = fact(3, { calorieGoalHit: true, diet: { planned: 4, followed: 2 }, protein: 140 });
    assert.equal(weeklyBestDay(days)?.localDate, WEEK[1]);
    days[1] = fact(1, { calorieGoalHit: true, protein: 90 });
    days[3] = fact(3, { calorieGoalHit: true, protein: 120 });
    assert.equal(weeklyBestDay(days)?.localDate, WEEK[3]);
    days[3] = fact(3, { calorieGoalHit: true, protein: 90 });
    assert.equal(weeklyBestDay(days)?.localDate, WEEK[1]);
  });

  it('nenhuma meta batida: sem melhor dia', () => {
    assert.equal(weeklyBestDay(week(fact)), null);
    assert.equal(weeklyBestDay(week(empty)), null);
  });

  it('dieta conta só com todas as planejadas seguidas; meta 0 nunca conta', () => {
    assert.deepEqual(goalsHitOn(fact(0, { diet: { planned: 3, followed: 2 } })), []);
    assert.deepEqual(goalsHitOn(fact(0, { diet: { planned: 0, followed: 0 } })), []);
    assert.deepEqual(goalsHitOn(fact(0, { proteinTarget: 0, protein: 10, hydrationTargetMl: 0, hydrationMl: 10 })), []);
  });
});

describe('CP-N4.4 — mapa da dieta', () => {
  function version(overrides: Partial<DietVersionLike> = {}): DietVersionLike {
    return {
      activeFrom: '2026-11-01',
      activeTo: null,
      dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, weekdays: [] }],
      meals: [
        { id: 'dinner', name: 'Jantar', time: '20:00' },
        { id: 'breakfast', name: 'Café', time: '07:30' },
        { id: 'lunch', name: 'Almoço', time: '12:30' },
      ],
      ...overrides,
    };
  }
  const mark = (mealId: string, status: string, portionFraction?: number): DietAdherenceMarkLike => ({
    source: 'diet_plan',
    status,
    dietMealId: mealId,
    createdAt: new Date('2026-12-21T12:00:00Z'),
    portionFraction: portionFraction ?? null,
  });

  it('cada status, pelo horário', () => {
    const plan = dietDayPlan(version(), WEEK[0] as LocalDate, true);
    const days = WEEK.map((localDate, index) => ({
      localDate: localDate as LocalDate,
      plan: index === 6 ? null : plan,
      logs:
        index === 0
          ? [mark('breakfast', 'eaten'), mark('lunch', 'eaten', 0.5), mark('dinner', 'deviated')]
          : index === 1
            ? [mark('breakfast', 'skipped')]
            : [],
    }));
    const map = weeklyDietMap(days, clock);
    assert.deepEqual(map?.meals.map(meal => meal.id), ['breakfast', 'lunch', 'dinner']);
    assert.deepEqual(map?.cells[0]?.slice(0, 2), [{ status: 'eaten' }, { status: 'skipped' }]);
    assert.deepEqual(map?.cells[1]?.[0], { status: 'partial', fraction: 0.5 });
    assert.deepEqual(map?.cells[2]?.[0], { status: 'deviated' });
    assert.deepEqual(map?.cells[1]?.[1], { status: 'unmarked' });
    assert.deepEqual(map?.cells[0]?.[6], { status: 'noDiet' });
  });

  it('versões na semana: refeição que só existe numa delas é "fora do planejado" na outra; nome da mais recente', () => {
    const v1 = version({ activeTo: WEEK[3] });
    const v2 = version({
      activeFrom: WEEK[3],
      meals: [
        { id: 'breakfast', name: 'Café da manhã', time: '07:00' },
        { id: 'snack', name: 'Lanche', time: '16:00' },
      ],
    });
    const days = WEEK.map(localDate => {
      const date = localDate as LocalDate;
      return { localDate: date, plan: dietDayPlan(date < (WEEK[3] as LocalDate) ? v1 : v2, date, true), logs: [] };
    });
    const map = weeklyDietMap(days, clock);
    assert.deepEqual(map?.meals.map(meal => meal.name), ['Café da manhã', 'Almoço', 'Lanche', 'Jantar']);
    const snack = map?.meals.findIndex(meal => meal.id === 'snack') ?? -1;
    assert.equal(map?.cells[snack]?.[0]?.status, 'notPlanned');
    assert.equal(map?.cells[snack]?.[3]?.status, 'unmarked');
    const dinner = map?.meals.findIndex(meal => meal.id === 'dinner') ?? -1;
    assert.equal(map?.cells[dinner]?.[5]?.status, 'notPlanned');
  });

  it('tipo de dia: Pro pelo calendário, grátis sempre all_days', () => {
    const plan = version({
      dayTypes: [
        { id: DIET_DEFAULT_DAY_TYPE_ID, weekdays: [] },
        { id: 'training', weekdays: [1] },
      ],
      meals: [
        { id: 'pre', name: 'Pré-treino', time: '06:00', dayTypeIds: ['training'] },
        { id: 'lunch', name: 'Almoço', time: '12:30' },
      ],
    });
    const build = (isPro: boolean) =>
      weeklyDietMap(
        WEEK.map(localDate => ({ localDate: localDate as LocalDate, plan: dietDayPlan(plan, localDate as LocalDate, isPro), logs: [] })),
        clock
      );
    const pro = build(true);
    assert.deepEqual(pro?.cells[0]?.map(cell => cell.status), ['unmarked', 'notPlanned', 'notPlanned', 'notPlanned', 'notPlanned', 'notPlanned', 'notPlanned']);
    const free = build(false);
    assert.deepEqual(free?.meals.map(meal => meal.id), ['lunch']);
  });

  it('sem dieta na semana: null', () => {
    assert.equal(weeklyDietMap(WEEK.map(localDate => ({ localDate: localDate as LocalDate, plan: null, logs: [] })), clock), null);
  });
});

describe('CP-N4.4 — seções do grátis', () => {
  it('Pro vê tudo; grátis vê a capa e a Nutrição por dia', () => {
    assert.deepEqual(weeklyReportLockedSections(true), []);
    const locked = weeklyReportLockedSections(false);
    assert.deepEqual(
      [...locked, ...WEEKLY_REPORT_FREE_SECTIONS].sort(),
      [...WEEKLY_REPORT_SECTIONS].sort()
    );
    assert.ok(!locked.includes('cover') && !locked.includes('nutritionByDay'));
  });
});

// ─── CP-N4.5 — comparação com a semana anterior ──────────────────────────────

describe('CP-N4.5 — weeklyCoverComparison', () => {
  const base = { avgCalories: 2000, dietFollowedPercent: 80, avgProtein: 120, xpEarned: 300 };

  it('kcal, proteína e XP em % da semana anterior; a dieta em pontos', () => {
    const result = weeklyCoverComparison({ avgCalories: 2100, dietFollowedPercent: 86, avgProtein: 132, xpEarned: 270 }, base);
    assert.deepEqual(result, {
      avgCaloriesDeltaPercent: 5,
      dietFollowedDeltaPoints: 6,
      avgProteinDeltaPercent: 10,
      xpEarnedDeltaPercent: -10,
    });
  });

  it('sem dado numa das semanas: sem comparação daquele número (as outras ficam)', () => {
    const result = weeklyCoverComparison({ ...base, dietFollowedPercent: 90 }, { ...base, dietFollowedPercent: null });
    assert.equal(result.dietFollowedDeltaPoints, null);
    assert.equal(result.avgProteinDeltaPercent, 0);
    assert.equal(weeklyCoverComparison({ ...base, avgCalories: null, avgProtein: null }, base).avgCaloriesDeltaPercent, null);
  });

  it('de 0 para algo não tem %; de 0 para 0 é igual', () => {
    assert.equal(weeklyCoverComparison({ ...base, xpEarned: 50 }, { ...base, xpEarned: 0 }).xpEarnedDeltaPercent, null);
    assert.equal(weeklyCoverComparison({ ...base, xpEarned: 0 }, { ...base, xpEarned: 0 }).xpEarnedDeltaPercent, 0);
  });

  it('guarda com 2 casas', () => {
    assert.equal(weeklyCoverComparison({ ...base, avgProtein: 121 }, { ...base, avgProtein: 3 }).avgProteinDeltaPercent, 3933.33);
  });
});

describe('CP-N4.5 — weeklyComparisonTrend e weeklyComparisonDelta', () => {
  it('arredonda para inteiro; 0 arredondado é igual', () => {
    assert.deepEqual(weeklyComparisonTrend(8.4), { direction: 'up', magnitude: 8 });
    assert.deepEqual(weeklyComparisonTrend(-3.5), { direction: 'down', magnitude: 4 });
    assert.deepEqual(weeklyComparisonTrend(0.49), { direction: 'equal', magnitude: 0 });
    assert.deepEqual(weeklyComparisonTrend(-0.2), { direction: 'equal', magnitude: 0 });
  });

  it('cada métrica lê o seu campo; tom e unidade pela decisão 1', () => {
    const comparison = { avgCaloriesDeltaPercent: 1, dietFollowedDeltaPoints: 2, avgProteinDeltaPercent: 3, xpEarnedDeltaPercent: null };
    assert.deepEqual(WEEKLY_COMPARISON_METRICS.map(metric => weeklyComparisonDelta(comparison, metric)), [1, 2, 3, null]);
    assert.equal(WEEKLY_COMPARISON_TONE.calories, 'neutral');
    for (const metric of ['diet', 'protein', 'xp'] as const) assert.equal(WEEKLY_COMPARISON_TONE[metric], 'good');
    assert.equal(WEEKLY_COMPARISON_UNIT.diet, 'points');
  });
});
