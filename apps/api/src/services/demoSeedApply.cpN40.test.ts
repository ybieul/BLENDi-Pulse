// CP-N4.0 — O cenário de demonstração inteiro (90 dias) aplicado pelos
// serviços REAIS (marcar refeição, registros, água, blends, suplementos,
// dieta, metas, ponto único de efeitos, gerador do relatório semanal) sobre
// o banco em memória dos testes da dieta (dietMarkingTestFakes).
// Confere a coerência que o app mostra: soma dos FoodLog do dia ==
// /nutrition/day == histórico; meta batida igual no XP e no relatório;
// dias abaixo do piso e acima de 110%; streak quebrado uma vez; nada com o
// relógio real.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { after, before, describe, it, mock } from 'node:test';

import {
  CALORIE_FLOOR_FEMALE_KCAL,
  DIET_DEFAULT_DAY_TYPE_ID,
  addDays,
  localDateRange,
  toLocalDate,
  type LocalDate,
} from '@blendi/shared';
import { subYears } from 'date-fns';
import mongoose from 'mongoose';

import { installDietMarkingFakes, type DietMarkingFakeDb } from './dietMarkingTestFakes';
import type { AccountDataCollection } from './demoSeed/accountData';
import type { ApplyScenarioResult } from './demoSeed/applyScenario';
import { generateScenario, type DemoScenario } from './demoSeed/generateScenario';
import { DEMO_DAY_CATEGORIES, DEMO_DIET_IDS, DEMO_DIET_VERSIONS, DEMO_SUPPLEMENTS } from './demoSeed/scenario';
import { DEMO_TEXTS } from './demoSeed/scenarioTexts';

mock.module('./analytics.service', { namedExports: { captureServerEvent: mock.fn() } });

type Doc = Record<string, unknown>;

const TZ = 'America/Sao_Paulo';
const NOW = new Date('2026-12-22T00:00:00.000Z'); // 21:00 em SP
const TODAY = toLocalDate(NOW, TZ);

let db: DietMarkingFakeDb;
let scenario: DemoScenario;
let result: ApplyScenarioResult;
let nutrition: typeof import('./nutrition.service');
const userId = new mongoose.Types.ObjectId();
let realClockStart: Date;

function arrayOf(collection: AccountDataCollection): Doc[] {
  const map: Record<AccountDataCollection, Doc[]> = {
    food_logs: db.nutrition.foodLogs,
    hydration_logs: db.nutrition.hydrationLogs,
    supplement_logs: db.nutrition.supplementLogs,
    blend_logs: db.nutrition.blendLogs,
    daily_targets: db.nutrition.dailyTargets,
    activity_days: db.nutrition.activityDays,
    xp_logs: db.nutrition.xpLogs,
    daily_missions: db.nutrition.dailyMissions,
    weekly_reports: db.nutrition.weeklyReports,
    user_foods: db.diet.userFoods,
    saved_meals: db.diet.savedMeals,
    diet_plans: db.diet.dietPlans,
  };
  return map[collection];
}

const mine = (docs: Doc[]) => docs.filter(doc => String(doc.userId) === String(userId));
const user = () => db.nutrition.users.find(doc => String(doc._id) === String(userId)) as Doc;
const round = (value: number) => Math.round(value * 100) / 100;

describe('CP-N4.0 — cenário aplicado pelos serviços reais (banco em memória)', () => {
  before(async () => {
    db = installDietMarkingFakes();
    realClockStart = new Date();
    db.nutrition.users.push({
      _id: userId,
      email: 'cpn40@test.blendi.local',
      name: 'Conta Demo',
      timezone: TZ,
      goal: 'Muscle',
      weightGoal: 'maintain',
      locale: 'pt-BR',
      unitSystem: 'metric',
      blendiModel: 'ProPlus',
      dailyCalorieTarget: 2200,
      dailyProteinTarget: 150,
      dailyHydrationTarget: 2500,
      birthDate: subYears(NOW, 30),
      biologicalSex: 'female',
      activityLevel: 'moderatelyActive',
      hasRealBodyProfile: true,
      blendCount: 0,
      currentStreak: 0,
      longestStreak: 0,
      totalXP: 0,
      isPro: true,
      supplementStack: [],
      createdAt: subYears(NOW, 1),
      updatedAt: subYears(NOW, 1),
    });

    const { applyScenario } = await import('./demoSeed/applyScenario.js');
    const { storeWeeklyReport } = await import('../jobs/notifications.jobs.js');
    nutrition = await import('./nutrition.service.js');
    scenario = generateScenario({ today: TODAY, timeZone: TZ, now: NOW });
    result = await applyScenario(userId, scenario, {
      stamp: async (collection, id, at, fields) => {
        const doc = arrayOf(collection).find(item => String(item._id) === String(id) && String(item.userId) === String(userId));
        if (doc) for (const field of fields) doc[field] = at;
      },
      storeWeeklyReport,
    });
  });

  after(() => mock.restoreAll());

  it('aplica todas as ações (B vira A só no grátis; aqui é Pro)', () => {
    assert.equal(result.pro, true);
    assert.equal(result.adaptations.optionBAsA, 0);
    assert.equal(result.adaptations.reportsSkippedFree, 0);
    assert.ok(result.blendsCreated > 0);
    assert.equal(user().blendCount, result.blendsCreated);
    assert.equal(mine(db.nutrition.blendLogs).length, result.blendsCreated);
  });

  it('dieta: v1 e v2 (há 30 dias), Treino/Descanso, modo "Seguir minha dieta" com os totais da nutricionista', () => {
    const plans = mine(db.diet.dietPlans);
    assert.equal(plans.length, DEMO_DIET_VERSIONS.length);
    const latest = plans.reduce((a, b) => (Number(a.version) > Number(b.version) ? a : b));
    const dayTypes = (latest.dayTypes as Doc[]).map(item => item.id);
    assert.ok(dayTypes.includes(DEMO_DIET_IDS.trainingDayType) && dayTypes.includes(DIET_DEFAULT_DAY_TYPE_ID));
    assert.equal(user().targetMode, 'diet');
    assert.equal(user().dietTargetsBasis, 'declared');
    const v2 = DEMO_DIET_VERSIONS[1];
    assert.ok(v2);
    const todayRow = mine(db.nutrition.dailyTargets).find(row => row.localDate === TODAY);
    const todayIsTraining = scenario.days.at(-1)?.training;
    assert.equal(todayRow?.calories, todayIsTraining ? v2.targets.training.calories : v2.targets.rest.calories);
  });

  it('stack: Creatina, Whey e Vitamina D (esta só há 12 dias)', () => {
    const stack = user().supplementStack as Doc[];
    assert.deepEqual(stack.map(item => item.name).sort(), Object.values(DEMO_TEXTS.supplements).sort());
    const vitaminD = DEMO_SUPPLEMENTS.find(item => item.key === 'vitaminD');
    const vitaminDId = stack.find(item => item.name === DEMO_TEXTS.supplements.vitaminD)?.supplementId;
    assert.ok(vitaminD?.addedDaysAgo != null && vitaminDId);
    const dates = mine(db.nutrition.supplementLogs).filter(log => log.supplementId === vitaminDId).map(log => String(log.logDate));
    assert.ok(dates.length > 0);
    for (const date of dates) assert.ok(date >= addDays(TODAY, -vitaminD.addedDaysAgo), date);
    assert.deepEqual([...new Set(mine(db.nutrition.supplementLogs).map(log => log.supplementId))].length, 3);
  });

  it('soma dos FoodLog do dia == /nutrition/day == histórico, em todos os dias', async () => {
    const target = { _id: userId, timezone: TZ } as Parameters<typeof nutrition.getDay>[0];
    const history = await nutrition.getHistory(target, scenario.from, scenario.to);
    const byDay = new Map(history.days.map(day => [day.localDate, day]));
    for (const localDate of localDateRange(scenario.from, scenario.to)) {
      const logs = mine(db.nutrition.foodLogs).filter(log => log.localDate === localDate && !['skipped', 'deleted'].includes(String(log.status ?? '')));
      const sum = round(logs.reduce((total, log) => total + Number((log.totals as Doc).calories ?? 0), 0));
      const day = await nutrition.getDay(target, localDate);
      assert.equal(round(day.totals.calories), sum, `${localDate}: dia`);
      assert.equal(round(byDay.get(localDate)?.totals.calories ?? -1), sum, `${localDate}: histórico`);
    }
  });

  it('meta batida igual no XP e no relatório; 12–13 relatórios semanais', async () => {
    const reports = mine(db.nutrition.weeklyReports);
    assert.ok(reports.length >= 12 && reports.length <= 13, `${reports.length} relatórios`);
    const xp = mine(db.nutrition.xpLogs);
    for (const report of reports) {
      const week = localDateRange(report.weekStartDate as LocalDate, report.weekEndDate as LocalDate);
      const data = report.data as { nutrition: { calorieGoalHitDays: number; proteinGoalHitDays: number } };
      const xpDays = (type: string) => xp.filter(log => log.xpType === type && week.includes(log.logDate as LocalDate)).length;
      assert.equal(data.nutrition.calorieGoalHitDays, xpDays('calorieGoal'), `${String(report.weekStartDate)}: calorias`);
      assert.equal(data.nutrition.proteinGoalHitDays, xpDays('proteinGoal'), `${String(report.weekStartDate)}: proteína`);
    }
    // XP total = soma dos XPLog.
    assert.equal(user().totalXP, xp.reduce((sum, log) => sum + Number(log.amount ?? log.xp ?? 0), 0));
  });

  it(`≥ ${DEMO_DAY_CATEGORIES.belowFloorDays} dias abaixo do piso e alguns acima de 110% da meta`, async () => {
    const target = { _id: userId, timezone: TZ } as Parameters<typeof nutrition.getHistory>[0];
    const history = await nutrition.getHistory(target, scenario.from, scenario.to);
    const logged = history.days.filter(day => day.logCount > 0);
    const below = logged.filter(day => day.totals.calories < CALORIE_FLOOR_FEMALE_KCAL);
    const over = logged.filter(day => day.totals.calories > day.targets.calories * 1.1);
    assert.ok(below.length >= 2, `${below.length} dias abaixo do piso`);
    assert.ok(over.length >= 2, `${over.length} dias acima de 110%`);
  });

  it('água 1,4–3 L e streak quebrado uma vez (2 dias sem registro)', async () => {
    const water = new Map<string, number>();
    for (const log of mine(db.nutrition.hydrationLogs)) water.set(String(log.localDate), (water.get(String(log.localDate)) ?? 0) + Number(log.amountMl));
    for (const day of scenario.days.filter(item => item.category !== 'empty' && item.daysAgo > 0)) {
      const total = water.get(day.localDate) ?? 0;
      assert.ok(total >= 1400 && total <= 3000, `${day.localDate}: ${total} ml`);
    }
    const active = new Set(mine(db.nutrition.activityDays).map(day => String(day.localDate)));
    const gaps = localDateRange(scenario.from, scenario.to).filter(day => !active.has(day));
    const emptyDates = DEMO_DAY_CATEGORIES.emptyDaysAgo.map(daysAgo => addDays(TODAY, -daysAgo)).sort();
    assert.deepEqual(gaps, emptyDates);
    const latestGap = emptyDates.at(-1) as LocalDate;
    assert.equal(user().currentStreak, localDateRange(addDays(latestGap, 1), TODAY).length);
    assert.equal(user().lastStreakDate, TODAY);
  });

  it('nada no relógio real: registros, metas e nível com o instante simulado', () => {
    const limit = NOW.getTime();
    const offenders: string[] = [];
    for (const collection of ['food_logs', 'hydration_logs', 'supplement_logs', 'blend_logs'] as const) {
      for (const doc of mine(arrayOf(collection))) {
        const createdAt = doc.createdAt as Date | undefined;
        const localDate = String(doc.localDate ?? doc.logDate);
        if (createdAt && !(createdAt.getTime() <= limit && createdAt < realClockStart)) offenders.push(`${collection} createdAt ${String(doc.source ?? '')}`);
        if (!(localDate >= scenario.from && localDate <= TODAY)) offenders.push(`${collection} ${localDate}`);
      }
    }
    assert.deepEqual([...new Set(offenders)], []);
    for (const row of mine(db.nutrition.dailyTargets)) assert.ok(String(row.localDate) <= TODAY, 'nenhuma meta no futuro');
    const levelUp = user().lastLevelUp as { awardedAt?: Date } | undefined;
    if (levelUp?.awardedAt) assert.ok(levelUp.awardedAt.getTime() <= limit);
  });

  it('missões: só as de hoje (dias passados não marcam missão)', () => {
    for (const mission of mine(db.nutrition.dailyMissions)) assert.equal(mission.missionDate, TODAY);
  });
});
