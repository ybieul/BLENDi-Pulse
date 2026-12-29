// CP-N4.5 — O Progresso e o relatório com as MESMAS respostas: uma semana
// fechada vira o /nutrition/history (como o servidor responde) e o relatório
// (montado pelo servidor a partir do mesmo histórico: buildRedesignPieces), e
// os dois modelos do app precisam mostrar os mesmos números — média de kcal e
// de proteína, dias registrados, metas, dias completos, % da dieta, água e
// suplementos.
import {
  DAYS_PER_WEEK,
  addDays,
  nutritionHistorySchema,
  weeklyReportResponseSchema,
  type NutritionHistoryResponse,
  type WeeklyReportResponse,
} from '@blendi/shared';

import { dietTileOf, levelOfDay, macroProgress, summarizeProgress, waterView } from '../progress/progressModel';
import { historyDay } from '../progress/testing/historyFixture';
import { proReport, WEEK } from './testing/reportFixture';
import { coverOf, supplementRingsOf, waterOf } from './weeklyReportModel';

const WEEK_END = addDays(WEEK, DAYS_PER_WEEK - 1);
/** Hoje: a segunda seguinte (a semana já fechou). */
const TODAY = addDays(WEEK_END, 1);

interface RawDay {
  logCount: number;
  calories: number;
  protein: number;
  hit: boolean;
  level: 0 | 1 | 2 | 3 | 4;
  waterMl: number;
  diet: { planned: number; followed: number };
}

// Dias diferentes entre si: sem registro, só água, abaixo da meta, completo…
const RAW: RawDay[] = [
  { logCount: 3, calories: 2100, protein: 140, hit: true, level: 4, waterMl: 2600, diet: { planned: 3, followed: 3 } },
  { logCount: 2, calories: 1500, protein: 80, hit: false, level: 2, waterMl: 1200, diet: { planned: 3, followed: 1 } },
  { logCount: 0, calories: 0, protein: 0, hit: false, level: 1, waterMl: 500, diet: { planned: 3, followed: 0 } },
  { logCount: 4, calories: 1950, protein: 151, hit: true, level: 3, waterMl: 0, diet: { planned: 3, followed: 2 } },
  { logCount: 1, calories: 900, protein: 30, hit: false, level: 2, waterMl: 2500, diet: { planned: 2, followed: 2 } },
  { logCount: 0, calories: 0, protein: 0, hit: false, level: 0, waterMl: 0, diet: { planned: 2, followed: 0 } },
  { logCount: 3, calories: 2240, protein: 160, hit: true, level: 4, waterMl: 3000, diet: { planned: 2, followed: 2 } },
];
const SUPPLEMENTS = [
  { supplementId: 'creatine', name: 'Creatina', taken: 5, partial: 1, eligible: 7 },
  { supplementId: 'vitd', name: 'Vitamina D', taken: 2, partial: 0, eligible: 3 },
];

const round2 = (value: number) => Math.round(value * 100) / 100;

/** O /nutrition/history da semana, como o servidor manda (getPlanHistory). */
function historyResponse(): NutritionHistoryResponse {
  const days = RAW.map((raw, index) =>
    historyDay(addDays(WEEK, index), {
      logCount: raw.logCount,
      totals: { calories: raw.calories, protein: raw.protein, carbs: 0, fat: 0 },
      calorieGoal: { hit: raw.hit },
      hydrationTotalMl: raw.waterMl,
      completenessLevel: raw.level,
      dietAdherence: raw.diet,
    }),
  );
  const logged = days.filter(day => day.logCount > 0);
  const sum = (pick: (day: (typeof days)[number]) => number) => days.reduce((total, day) => total + pick(day), 0);
  const averages = {
    calories: round2(sum(day => day.totals.calories) / logged.length),
    protein: round2(sum(day => day.totals.protein) / logged.length),
    carbs: 0,
    fat: 0,
  };
  const planned = RAW.reduce((total, raw) => total + raw.diet.planned, 0);
  const followed = RAW.reduce((total, raw) => total + raw.diet.followed, 0);
  return nutritionHistorySchema.parse({
    from: WEEK,
    to: WEEK_END,
    days,
    summary: {
      loggedDays: logged.length,
      goalHitDays: days.filter(day => day.calorieGoal.hit).length,
      totals: { calories: sum(day => day.totals.calories), protein: sum(day => day.totals.protein), carbs: 0, fat: 0 },
      averages,
      hydration: {
        loggedDays: days.filter(day => day.hydrationTotalMl > 0).length,
        totalMl: sum(day => day.hydrationTotalMl),
        averageDailyMl: null,
      },
      dietAdherence: {
        daysWithDiet: DAYS_PER_WEEK,
        planned,
        followed,
        eaten: followed,
        partial: 0,
        deviated: 0,
        skipped: 0,
        unmarked: planned - followed,
        followedPercent: round2((followed / planned) * 100),
        partialByFraction: [],
        byMeal: [],
        orphanMarks: 0,
        offDayTypeMarks: 0,
      },
      supplements: {
        stackSize: SUPPLEMENTS.length,
        items: SUPPLEMENTS.map(item => ({ ...item, since: null, days: Array(DAYS_PER_WEEK).fill('taken'), currentStreak: 0 })),
      },
    },
  });
}

/** O relatório da mesma semana, montado do MESMO histórico como o gerador faz. */
function reportResponse(history: NutritionHistoryResponse): WeeklyReportResponse {
  const base = proReport(WEEK);
  const totalMl = history.summary.hydration.totalMl;
  const adherence = history.summary.dietAdherence;
  return weeklyReportResponseSchema.parse({
    ...base,
    data: {
      ...base.data,
      nutrition: { ...base.data.nutrition, loggedDays: history.summary.loggedDays, avgCalories: history.summary.averages?.calories },
      hydration: {
        totalMl,
        avgDailyMl: round2(totalMl / DAYS_PER_WEEK),
        goalHitDays: history.days.filter(day => day.targets.hydrationMl > 0 && day.hydrationTotalMl >= day.targets.hydrationMl).length,
        dailyBreakdown: history.days.map(day => day.hydrationTotalMl),
      },
      days: history.days.map(day => ({
        localDate: day.localDate,
        logged: day.logCount > 0,
        calories: day.totals.calories,
        protein: day.totals.protein,
        carbs: day.totals.carbs,
        fat: day.totals.fat,
        targets: { calories: day.targets.calories, protein: day.targets.protein, hydrationMl: day.targets.hydrationMl },
        calorieGoalHit: day.calorieGoal.hit,
        hydrationMl: day.hydrationTotalMl,
        completenessLevel: day.completenessLevel,
        diet: day.dietAdherence,
      })),
      cover: {
        ...base.data.cover,
        loggedDays: history.summary.loggedDays,
        avgCalories: history.summary.averages?.calories ?? null,
        avgProtein: history.summary.averages?.protein ?? null,
        dietFollowedPercent: adherence?.followedPercent ?? null,
        completeDays: history.days.filter(day => day.completenessLevel === 4).length,
      },
      dietMap: adherence ? { ...base.data.dietMap, adherence: { ...adherence } } : null,
      supplementItems: {
        stackSize: history.summary.supplements?.stackSize ?? 0,
        items: (history.summary.supplements?.items ?? []).map(({ supplementId, name, taken, partial, eligible }) => ({ supplementId, name, taken, partial, eligible })),
      },
    },
  });
}

describe('CP-N4.5 — Progresso e relatório: os mesmos números para as mesmas respostas', () => {
  const history = historyResponse();
  const report = reportResponse(history);
  const progress = summarizeProgress(history.days, TODAY);
  const cover = coverOf(report);

  it('capa × Resumo: dias registrados, média de kcal e de proteína', () => {
    expect(cover.loggedDays).toBe(progress.loggedDays);
    expect(cover.avgCalories).toBeCloseTo(progress.averageCalories ?? NaN, 2);
    const protein = macroProgress(history.days).find(item => item.macro === 'protein');
    expect(cover.avgProtein).toBeCloseTo(protein?.average ?? NaN, 2);
  });

  it('metas e Constância: dia a dia e os dias completos', () => {
    const days = report.data.days ?? [];
    history.days.forEach((day, index) => {
      expect(days[index]?.calorieGoalHit).toBe(day.calorieGoal.hit);
      expect(days[index]?.completenessLevel).toBe(levelOfDay(day));
    });
    expect(coverOf(reportResponse({ ...history, summary: { ...history.summary, dietAdherence: undefined } })).diet).toEqual({
      kind: 'complete',
      days: progress.completeDays,
    });
  });

  it('% da dieta: o bloco do Progresso == capa == mapa', () => {
    const tile = dietTileOf(history.summary.dietAdherence, true);
    expect(tile.kind).toBe('followed');
    const percent = tile.kind === 'followed' ? tile.ratio * 100 : NaN;
    expect(cover.diet?.kind).toBe('followed');
    expect(cover.diet?.kind === 'followed' ? cover.diet.percent : NaN).toBeCloseTo(percent, 2);
    expect(report.data.dietMap?.adherence.followedPercent).toBeCloseTo(percent, 2);
  });

  it('água: média e dias na meta iguais (a média é dos dias com água, nos dois)', () => {
    const progressWater = waterView(history.days, TODAY);
    const reportWater = waterOf(report);
    expect(reportWater?.avgMl).toBe(progressWater.averageMl);
    expect(reportWater?.goalDays).toBe(progressWater.goalDays);
    // O número antigo da API (total ÷ 7) seria outro: é o que esta regra evita.
    expect(report.data.hydration.avgDailyMl).not.toBe(progressWater.averageMl);
  });

  it('suplementos: tomados e elegíveis iguais', () => {
    const rings = supplementRingsOf(report);
    const items = history.summary.supplements?.items ?? [];
    expect(rings.map(ring => [ring.id, ring.taken, ring.eligible])).toEqual(items.map(item => [item.supplementId, item.taken, item.eligible]));
  });
});

