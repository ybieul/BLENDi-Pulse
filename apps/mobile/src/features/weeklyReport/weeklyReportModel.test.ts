// CP-N4.4 — O modelo do relatório: bloqueio do grátis, capa (nova e antiga),
// barras empilhadas, melhor dia em itens, água, suplementos e as chaves que vão
// para o aparelho.
import { DEFAULT_DAILY_HYDRATION_TARGET_ML, KCAL_PER_GRAM_CARBS, KCAL_PER_GRAM_FAT, KCAL_PER_GRAM_PROTEIN, type LocalDate } from '@blendi/shared';

import { freeReport, proReport, WEEK } from './testing/reportFixture';
import {
  bestDayItems,
  coverOf,
  isEmptyWeek,
  lastLoggedIndex,
  lockedSectionsOf,
  stackedDaysOf,
  stackedPartsOf,
  supplementRingsOf,
  swipeDirection,
  waterOf,
  weekDates,
  weekNeighbors,
} from './weeklyReportModel';
import { isRecentWeeklyReportKey, weeklyReportKey } from './weeklyReportQueryKeys';

describe('CP-N4.4 — modelo do relatório', () => {
  it('grátis: bloqueia tudo fora do resumo, mesmo se o servidor (antigo) não mandar a lista', () => {
    const expected = ['dietMap', 'bestDay', 'water', 'supplements', 'gamification'];
    expect([...lockedSectionsOf(freeReport(), false)].sort()).toEqual([...expected].sort());
    expect([...lockedSectionsOf({ lockedSections: undefined }, false)].sort()).toEqual([...expected].sort());
    expect(lockedSectionsOf(proReport(), true).size).toBe(0);
    // Nome desconhecido do servidor é ignorado.
    expect([...lockedSectionsOf({ lockedSections: ['qualquer'] }, true)]).toEqual([]);
  });

  it('capa: frase, anel por dia e o 2º número (% da dieta ou dias completos)', () => {
    const cover = coverOf(proReport());
    expect(cover.headline).toEqual({ key: 'steady', params: { days: 6, total: 7 } });
    expect(cover.segments).toEqual([true, true, true, true, true, true, false]);
    expect(cover.diet).toEqual({ kind: 'followed', percent: 85.7 });
    const noDiet = proReport(WEEK, { cover: { ...proReport().data.cover!, dietFollowedPercent: null } });
    expect(coverOf(noDiet).diet).toEqual({ kind: 'complete', days: 6 });
  });

  it('relatório antigo (sem as peças novas): mostra só o que tem, sem anel e sem frase', () => {
    const legacy = proReport(WEEK, { days: undefined, cover: undefined, dietMap: undefined, bestDayByGoals: undefined, supplementItems: undefined });
    const cover = coverOf(legacy);
    expect(cover.headline).toBeNull();
    expect(cover.segments).toBeNull();
    expect(cover.loggedDays).toBe(6);
    expect(cover.avgCalories).toBe(2050);
    expect(cover.diet).toBeNull();
    expect(waterOf(legacy)).toBeNull();
    expect(supplementRingsOf(legacy)).toEqual([]);
  });

  it('barras: dia misto: macros pelas kcal deles e o resto vira "sem macros", somando a kcal registrada', () => {
    const days = proReport().data.days ?? [];
    const [first] = stackedDaysOf(days);
    const macros = 130 * KCAL_PER_GRAM_PROTEIN + 220 * KCAL_PER_GRAM_CARBS + 70 * KCAL_PER_GRAM_FAT;
    expect(first?.kcal).toEqual({
      protein: 130 * KCAL_PER_GRAM_PROTEIN,
      carbs: 220 * KCAL_PER_GRAM_CARBS,
      fat: 70 * KCAL_PER_GRAM_FAT,
      noMacros: 2050 - macros,
    });
    expect(first?.target).toBe(2000);
    // Dia sem registro não vira barra zerada.
    expect(stackedDaysOf(days)[6]?.kcal).toBeNull();
    expect(lastLoggedIndex(days)).toBe(5);
    expect(lastLoggedIndex([{ logged: false }])).toBeNull();
  });

  it('barras: dia só com kcal (registro rápido) = barra inteira "sem macros", nunca invisível', () => {
    expect(stackedPartsOf({ calories: 650, protein: 0, carbs: 0, fat: 0 })).toEqual({ protein: 0, carbs: 0, fat: 0, noMacros: 650 });
  });

  it('barras: dia só com macros (kcal = soma, ou kcal não registrada) não tem "sem macros"', () => {
    const exact = { calories: 10 * KCAL_PER_GRAM_PROTEIN + 20 * KCAL_PER_GRAM_CARBS + 5 * KCAL_PER_GRAM_FAT, protein: 10, carbs: 20, fat: 5 };
    expect(stackedPartsOf(exact)).toEqual({
      protein: 10 * KCAL_PER_GRAM_PROTEIN,
      carbs: 20 * KCAL_PER_GRAM_CARBS,
      fat: 5 * KCAL_PER_GRAM_FAT,
      noMacros: 0,
    });
    const noKcal = stackedPartsOf({ calories: 0, protein: 10, carbs: 0, fat: 0 });
    expect(noKcal).toEqual({ protein: 10 * KCAL_PER_GRAM_PROTEIN, carbs: 0, fat: 0, noMacros: 0 });
  });

  it('barras: macros maiores que a kcal registrada são encolhidos na mesma proporção para caber no total', () => {
    // 100 g de proteína = 400 kcal, 50 g de gordura = 450 kcal → 850 kcal de macros num dia de 425 kcal.
    const parts = stackedPartsOf({ calories: 425, protein: 100, carbs: 0, fat: 50 });
    expect(parts.protein).toBeCloseTo(200);
    expect(parts.fat).toBeCloseTo(225);
    expect(parts.noMacros).toBeCloseTo(0);
    expect(parts.protein + parts.carbs + parts.fat + parts.noMacros).toBeCloseTo(425);
  });

  it('melhor dia: o motivo vira itens na ordem das metas', () => {
    const best = proReport().data.bestDayByGoals!;
    expect(bestDayItems(best)).toEqual([{ kind: 'meals', followed: 3, planned: 3 }, { kind: 'calories' }, { kind: 'protein', grams: 150 }]);
    expect(bestDayItems({ ...best, reason: { waterMl: 2600 } })).toEqual([{ kind: 'water', ml: 2600 }]);
  });

  it('água: fração da meta de cada dia e a meta média (a meta que valeu no dia, do servidor)', () => {
    const water = waterOf(proReport());
    expect(water?.ratios).toEqual([1, 1, 1, 1, 1, 1, 0]);
    expect(water?.goalMl).toBe(DEFAULT_DAILY_HYDRATION_TARGET_ML);
    expect(water?.goalDays).toBe(6);
    // Grátis: o servidor não manda a água do dia, a seção fica bloqueada (só exemplo).
    expect(waterOf(freeReport())?.ratios.every(ratio => ratio === null)).toBe(true);
  });

  it('suplementos: tomou ÷ dias no stack; sem stack a seção some', () => {
    expect(supplementRingsOf(proReport()).map(ring => [ring.id, ring.taken, ring.eligible])).toEqual([
      ['creatine', 6, 7],
      ['omega', 3, 4],
    ]);
    expect(supplementRingsOf(proReport(WEEK, { supplementItems: { stackSize: 0, items: [] } }))).toEqual([]);
  });

  it('semana vazia e navegação entre semanas (presa nas pontas)', () => {
    expect(isEmptyWeek(proReport())).toBe(false);
    const cover = proReport().data.cover!;
    expect(isEmptyWeek(proReport(WEEK, { cover: { ...cover, loggedDays: 0, headline: { key: 'noLogs', params: {} } } }))).toBe(true);
    // Só água na semana: não é vazia (a frase não é 'noLogs').
    expect(isEmptyWeek(proReport(WEEK, { cover: { ...cover, loggedDays: 0, headline: { key: 'waterStrong', params: { days: 5, total: 7 } } } }))).toBe(false);
    const legacy = proReport(WEEK, { cover: undefined, nutrition: { ...proReport().data.nutrition, loggedDays: 0 } });
    expect(isEmptyWeek(legacy)).toBe(false);
    expect(isEmptyWeek({ ...legacy, data: { ...legacy.data, hydration: { ...legacy.data.hydration, totalMl: 0 } } })).toBe(true);
    const dates = ['2026-12-07', '2026-12-14', '2026-12-21'];
    expect(weekNeighbors(dates, '2026-12-14')).toEqual({ older: '2026-12-07', newer: '2026-12-21' });
    expect(weekNeighbors(dates, '2026-12-21')).toEqual({ older: '2026-12-14', newer: null });
    expect(weekNeighbors(dates, '2026-12-07')).toEqual({ older: null, newer: '2026-12-14' });
    expect(weekNeighbors(dates, null)).toEqual({ older: null, newer: null });
    expect(weekDates(WEEK)).toHaveLength(7);
  });

  it('deslizar: direita = anterior, esquerda = seguinte; curto ou vertical não troca', () => {
    const swipe = { distance: 56, dominance: 2 };
    expect(swipeDirection(80, 5, swipe)).toBe('older');
    expect(swipeDirection(-80, 5, swipe)).toBe('newer');
    expect(swipeDirection(30, 0, swipe)).toBeNull();
    expect(swipeDirection(80, 60, swipe)).toBeNull();
  });

  it('cache no aparelho: só as semanas recentes e a lista de semanas', () => {
    const today = '2026-12-28' as LocalDate;
    expect(isRecentWeeklyReportKey(weeklyReportKey('pro', '2026-12-21'), today)).toBe(true);
    expect(isRecentWeeklyReportKey(weeklyReportKey('free', '2026-12-07'), today)).toBe(true);
    expect(isRecentWeeklyReportKey(weeklyReportKey('pro', '2026-11-23'), today)).toBe(false);
    expect(isRecentWeeklyReportKey(['weeklyReport', '2026-12-21'], today)).toBe(false);
    expect(isRecentWeeklyReportKey(['weeklyReportDates', 'pro'], today)).toBe(true);
    expect(isRecentWeeklyReportKey(['weeklyReportDates'], today)).toBe(false);
  });
});
