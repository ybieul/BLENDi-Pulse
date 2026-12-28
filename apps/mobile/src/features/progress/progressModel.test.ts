import { addDays, constancySpan, oldestFreeHistoryDate, type LocalDate } from '@blendi/shared';

import { exampleBars, exampleDots, exampleRhythm } from './progressExample';
import {
  calorieBars,
  constancyCalendar,
  dietSlices,
  dietTileOf,
  lastLoggedIndex,
  levelOfDay,
  macroProgress,
  monthStarts,
  partialPortions,
  summarizeProgress,
  waterView,
} from './progressModel';
import { isRecentProgressKey, progressHistoryKey } from './progressQueryKeys';
import { historyDay, historyOf } from './testing/historyFixture';

const TODAY = '2026-12-28' as LocalDate; // segunda
const EMPTY = { logCount: 0, totals: { calories: 0, protein: 0, carbs: 0, fat: 0 }, calorieGoal: { hit: false }, completenessLevel: 0 as const };

describe('CP-N4.1 — modelo do Progresso', () => {
  it('resumo: a média ignora dias sem registro e compara com a meta dos mesmos dias', () => {
    const base = historyDay(TODAY);
    const yesterday = addDays(TODAY, -1);
    const days = [
      historyDay(addDays(TODAY, -3), { totals: { ...base.totals, calories: 2400 }, targets: { ...base.targets, calories: 2000 } }),
      historyDay(addDays(TODAY, -2), { ...EMPTY, targets: { ...base.targets, calories: 9000 } }),
      historyDay(yesterday, { totals: { ...base.totals, calories: 1600 }, targets: { ...base.targets, calories: 1600 }, completenessLevel: 4 }),
    ];
    // Visto amanhã: os três dias já terminaram.
    const summary = summarizeProgress(days, addDays(TODAY, 1));
    expect(summary).toMatchObject({ totalDays: 3, loggedDays: 2, goalHitDays: 2, averageCalories: 2000, averageTarget: 1800, status: 'above', completeDays: 1, hasDiet: false, onlyToday: false });
    expect(summary.targetRatio).toBeCloseTo(2000 / 1800);
  });

  it('resumo: hoje fica fora da média e do % da meta, mas conta nos blocos', () => {
    const base = historyDay(TODAY);
    const days = [
      historyDay(addDays(TODAY, -1), { totals: { ...base.totals, calories: 2200 }, targets: { ...base.targets, calories: 2000 } }),
      historyDay(TODAY, { totals: { ...base.totals, calories: 400 }, targets: { ...base.targets, calories: 2000 }, calorieGoal: { hit: false }, completenessLevel: 2 }),
    ];
    const summary = summarizeProgress(days, TODAY);
    expect(summary).toMatchObject({ loggedDays: 2, averageCalories: 2200, averageTarget: 2000, status: 'inBand', onlyToday: false });
    expect(summary.targetRatio).toBeCloseTo(1.1);
  });

  it('resumo: só hoje registrado → sem média ("—") e o aviso de esperar o dia terminar', () => {
    const summary = summarizeProgress([historyDay(addDays(TODAY, -1), EMPTY), historyDay(TODAY)], TODAY);
    expect(summary).toMatchObject({ loggedDays: 1, averageCalories: null, averageTarget: null, targetRatio: null, status: null, onlyToday: true });
  });

  it('sem registro ou sem meta: null, nunca zero nem divisão por zero', () => {
    expect(summarizeProgress([historyDay(TODAY, EMPTY)], TODAY)).toMatchObject({ averageCalories: null, averageTarget: null, targetRatio: null, status: null, onlyToday: false });
    const noTarget = historyDay(TODAY);
    noTarget.targets = { ...noTarget.targets, calories: 0, protein: 0 };
    expect(calorieBars([noTarget])[0]).toMatchObject({ value: 2000, band: null, status: null });
    expect(macroProgress([noTarget])[0]).toMatchObject({ macro: 'protein', ratio: null, steps: [null] });
  });

  it('barras: dia sem registro é null; o balão abre no último dia registrado', () => {
    const days = [historyDay(addDays(TODAY, -1)), historyDay(TODAY, EMPTY)];
    expect(calorieBars(days).map(bar => [bar.value, bar.status])).toEqual([[2000, 'inBand'], [null, null]]);
    expect(lastLoggedIndex(days)).toBe(0);
    expect(lastLoggedIndex([historyDay(TODAY, EMPTY)])).toBeNull();
  });

  it('macros: acima da meta fica no topo da escala', () => {
    const day = historyDay(TODAY, { totals: { calories: 2000, protein: 400, carbs: 100, fat: 1 } });
    expect(macroProgress([day]).map(item => item.steps[0])).toEqual([6, 3, 0]);
  });

  it('API antiga (sem completenessLevel): o nível sai da mesma regra', () => {
    expect(levelOfDay(historyDay(TODAY, { completenessLevel: undefined }))).toBe(3);
  });

  it('Constância: 13 colunas, futuro sem ponto e semanas do grátis bloqueadas', () => {
    const span = constancySpan(TODAY);
    const lockedBefore = oldestFreeHistoryDate(TODAY);
    const open = constancyCalendar(historyOf(span.from, TODAY), span);
    expect(open.cells).toHaveLength(13);
    expect(open.lockedWeeks).toBe(0);
    expect(open.cells[12]).toEqual([3, 'future', 'future', 'future', 'future', 'future', 'future']);

    const free = constancyCalendar(historyOf(lockedBefore, TODAY, () => ({}), { lockedBefore }), span);
    expect(free.lockedWeeks).toBe(7);
    expect(free.cells.flat().filter(cell => cell === 3)).toHaveLength(30);
    expect(free.cells.slice(0, 7).flat().every(cell => cell === 'locked')).toBe(true);
  });

  it('meses: um por mês que começa no intervalo', () => {
    const span = constancySpan(TODAY);
    const months = monthStarts(constancyCalendar(historyOf(span.from, TODAY), span)).map(({ date }) => date.slice(5, 7));
    // 5/10 a 28/12: outubro na 1ª coluna e nada de janeiro (a semana atual acaba nele).
    expect(months).toEqual(['10', '11', '12']);
  });

  it('exemplo bloqueado: sempre o mesmo e sem receber dado de ninguém', () => {
    expect(exampleBars(90)).toEqual(exampleBars(90));
    expect([exampleBars.length, exampleDots.length, exampleRhythm.length]).toEqual([1, 1, 0]);
    expect(exampleRhythm()).toHaveLength(7);
  });

  it('cache: só o Progresso de hoje e de ontem vai para o aparelho', () => {
    const key = (date: LocalDate) => progressHistoryKey(30, 'free', date);
    expect(isRecentProgressKey(key(TODAY), TODAY)).toBe(true);
    expect(isRecentProgressKey(key(addDays(TODAY, -1)), TODAY)).toBe(true);
    expect(isRecentProgressKey(key(addDays(TODAY, -2)), TODAY)).toBe(false);
    expect(isRecentProgressKey(key(addDays(TODAY, 1)), TODAY)).toBe(false);
    expect(isRecentProgressKey(['nutritionHistory', TODAY, TODAY], TODAY)).toBe(false);
  });
});

describe('CP-N4.2 — modelo: Minha dieta e Água', () => {
  const adherence = {
    daysWithDiet: 3, planned: 10, followed: 7, eaten: 5, partial: 2, deviated: 1, skipped: 1, unmarked: 1,
    followedPercent: 70, partialByFraction: [{ fraction: 0.75, count: 1 }, { fraction: 0.25, count: 1 }, { fraction: 0.33, count: 4 }],
    byMeal: [], orphanMarks: 0, offDayTypeMarks: 0,
  };

  it('3º bloco: % seguida com refeições planejadas; "—" com dieta e servidor antigo; senão dias completos', () => {
    expect(dietTileOf(adherence, true)).toEqual({ kind: 'followed', ratio: 0.7 });
    expect(dietTileOf(undefined, true)).toEqual({ kind: 'pending' });
    expect(dietTileOf(undefined, false)).toEqual({ kind: 'complete' });
    expect(dietTileOf({ ...adherence, planned: 0, followedPercent: null }, true)).toEqual({ kind: 'complete' });
  });

  it('fatias na ordem do shared (as vazias ficam) e porções ¼ ½ ¾ em ordem, sem fração desconhecida', () => {
    const slices = dietSlices(adherence);
    expect(slices.map(slice => slice.slice)).toEqual(['eaten', 'partial', 'deviated', 'skipped', 'unmarked']);
    expect(slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1);
    expect(dietSlices({ ...adherence, planned: 0 }).every(slice => slice.share === 0)).toBe(true);
    expect(partialPortions(adherence).map(item => item.count)).toEqual([1, 1]);
    expect(partialPortions(adherence)[0]?.index).toBeLessThan(partialPortions(adherence)[1]?.index ?? 0);
  });

  it('água: hoje fora da média; dia sem meta não bate; linha da meta média quando varia', () => {
    const days = [
      historyDay(addDays(TODAY, -2), { hydrationTotalMl: 3000 }),
      historyDay(addDays(TODAY, -1), {
        hydrationTotalMl: 1000,
        targets: { ...historyDay(TODAY).targets, hydrationMl: 3500 },
      }),
      historyDay(TODAY, { hydrationTotalMl: 500 }),
    ];
    const view = waterView(days, TODAY);
    expect(view.averageMl).toBe(2000);
    expect(view.goalDays).toBe(1);
    expect(view.days.map(day => day.hit)).toEqual([true, false, false]);
    expect(view.targetVaries).toBe(true);
    expect(view.hasWater).toBe(true);
    expect(waterView([historyDay(TODAY, { hydrationTotalMl: 0 })], TODAY)).toMatchObject({ averageMl: null, hasWater: false });
  });
});
