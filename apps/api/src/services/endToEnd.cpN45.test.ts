// CP-N4.5 — Testes de ponta a ponta do bloco 4, sobre o banco em memória
// (dietMarkingTestFakes). O cenário de demonstração (generateScenario +
// applyScenario: os serviços REAIS, com o instante simulado de cada ação) é
// aplicado num período curto em cinco fusos — São Paulo, Nova York em março
// (8/mar, início do horário de verão) e em novembro (1/nov, fim), Auckland e
// Kolkata (+5:30) — e as LEITURAS passam pelas rotas reais (Express), com o
// relógio no "agora" simulado de cada fuso.
//
// Em todos os dias, todas as invariantes:
//   • soma dos FoodLog do dia == /nutrition/day == o dia no /nutrition/history
//     == o dia no relatório (days[]);
//   • meta batida igual no XP (pelos registros que contam), no histórico, na
//     Constância e no relatório;
//   • % da dieta da semana igual no Progresso (summary) e no relatório (capa e
//     mapa); água e suplementos iguais no Progresso e no relatório;
//   • totalXP == soma dos XPLog; streak == dias seguidos pelos ActivityDay.
// Depois, em São Paulo, as edições do dia a dia (registro pela fila com
// loggedAt, editar quantidade, mudar o dia, apagar, marcar e trocar a
// marcação, check de suplemento e água sem internet), reconferindo tudo a
// cada passo. Por fim o grátis: nenhuma rota de histórico/relatório devolve
// dado antes do limite e as seções bloqueadas não vêm.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it, mock } from 'node:test';

import {
  DAY_LEVEL,
  FREE_HISTORY_DAYS,
  WEEKLY_REPORT_FREE_SECTIONS,
  WEEKLY_REPORT_SECTIONS,
  addDays,
  localDateRange,
  nutritionDaySchema,
  nutritionHistorySchema,
  startOfLocalDayUtc,
  weeklyReportDatesSchema,
  weeklyReportResponseSchema,
  type LocalDate,
  type NutritionHistoryResponse,
} from '@blendi/shared';
import { subYears } from 'date-fns';
import express from 'express';
import mongoose from 'mongoose';

import { installDietMarkingFakes, type DietMarkingFakeDb } from './dietMarkingTestFakes';
import type { AccountDataCollection } from './demoSeed/accountData';
import { generateScenario, type DemoScenario } from './demoSeed/generateScenario';
import { DEMO_DIET_IDS } from './demoSeed/scenario';

mock.module('./analytics.service', { namedExports: { captureServerEvent: mock.fn() } });

type Doc = Record<string, unknown>;

/** Dias do cenário curto (o seed usa 90): 3 semanas, com 2–3 relatórios. */
const E2E_PERIOD_DAYS = 21;
/** O grátis precisa de dados ANTES do limite para o corte aparecer. */
const E2E_FREE_PERIOD_DAYS = FREE_HISTORY_DAYS + 10;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const NOT_COUNTED = ['skipped', 'deleted'];

interface RunSpec {
  name: string;
  timeZone: string;
  /** Hoje (local) e a hora local do "agora". */
  today: LocalDate;
  hour: number;
  /** Dias que o período PRECISA cobrir (troca de horário). */
  covers?: LocalDate[];
  isPro: boolean;
  periodDays: number;
}

interface Run extends RunSpec {
  userId: mongoose.Types.ObjectId;
  now: Date;
  scenario: DemoScenario;
  token: string;
}

// Segunda 11:00 em SP: ontem (domingo) está na semana do relatório já gerado
// (às 9h) e ainda conta para o streak/XP (até as 12h) — as edições do bloco
// de São Paulo mexem num relatório gravado sem perder o XP pelo atraso.
const SAO_PAULO: RunSpec = { name: 'São Paulo', timeZone: 'America/Sao_Paulo', today: '2026-12-21' as LocalDate, hour: 11, isPro: true, periodDays: E2E_PERIOD_DAYS };
const RUN_SPECS: RunSpec[] = [
  SAO_PAULO,
  { name: 'Nova York (8/mar)', timeZone: 'America/New_York', today: '2026-03-17' as LocalDate, hour: 21, covers: ['2026-03-08' as LocalDate], isPro: true, periodDays: E2E_PERIOD_DAYS },
  { name: 'Nova York (1/nov)', timeZone: 'America/New_York', today: '2026-11-10' as LocalDate, hour: 21, covers: ['2026-11-01' as LocalDate], isPro: true, periodDays: E2E_PERIOD_DAYS },
  { name: 'Auckland', timeZone: 'Pacific/Auckland', today: '2026-04-14' as LocalDate, hour: 21, covers: ['2026-04-05' as LocalDate], isPro: true, periodDays: E2E_PERIOD_DAYS },
  { name: 'Kolkata', timeZone: 'Asia/Kolkata', today: '2026-12-22' as LocalDate, hour: 21, isPro: true, periodDays: E2E_PERIOD_DAYS },
];
const FREE_SPEC: RunSpec = { ...SAO_PAULO, name: 'grátis', isPro: false, periodDays: E2E_FREE_PERIOD_DAYS };

let db: DietMarkingFakeDb;
let server: Server;
let baseUrl: string;
let generateAccessToken: (sub: string, email: string) => string;
let nutrition: typeof import('./nutrition.service');
const runs = new Map<string, Run>();

const round = (value: number) => Math.round(value * 100) / 100;
const instantAt = (localDate: LocalDate, timeZone: string, hour: number, minute = 0) =>
  new Date(startOfLocalDayUtc(localDate, timeZone).getTime() + hour * HOUR_MS + minute * MINUTE_MS);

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

const mine = (run: Run, docs: Doc[]) => docs.filter(doc => String(doc.userId) === String(run.userId));
const userOf = (run: Run) => db.nutrition.users.find(doc => String(doc._id) === String(run.userId)) as Doc;

function setClock(run: Run): void {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: run.now });
}

interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; data?: unknown } | null;
  text: string;
}

async function api(run: Run, method: string, path: string, body?: unknown): Promise<ApiResult> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${run.token}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}

async function history(run: Run, from: LocalDate, to: LocalDate): Promise<NutritionHistoryResponse> {
  const result = await api(run, 'GET', `/nutrition/history?from=${from}&to=${to}`);
  assert.equal(result.status, 200, result.text);
  return nutritionHistorySchema.parse(result.body?.data);
}

async function nutritionDay(run: Run, localDate: LocalDate) {
  const result = await api(run, 'GET', `/nutrition/day?date=${localDate}`);
  assert.equal(result.status, 200, result.text);
  return nutritionDaySchema.parse(result.body?.data);
}

async function weeklyReport(run: Run, weekStart: string) {
  const result = await api(run, 'GET', `/weekly-reports?weekStart=${weekStart}`);
  assert.equal(result.status, 200, result.text);
  return weeklyReportResponseSchema.parse(result.body?.data);
}

/** Dias seguidos com ActivityDay terminando hoje (ou ontem, sem nada hoje). */
function consecutiveActiveDays(run: Run): number {
  const active = new Set(mine(run, db.nutrition.activityDays).map(day => String(day.localDate)));
  let cursor = active.has(run.today) ? run.today : addDays(run.today, -1);
  let count = 0;
  while (active.has(cursor)) {
    count += 1;
    cursor = addDays(cursor, -1);
  }
  return count;
}

/** O dia do XPLog: o XP do blend leva o id no logDate ('AAAA-MM-DD_<id>'). */
const LOCAL_DATE_LENGTH = 'AAAA-MM-DD'.length;
const xpDayOf = (log: Doc) => String(log.logDate).slice(0, LOCAL_DATE_LENGTH) as LocalDate;

const xpDays = (run: Run, type: string, days: readonly string[]) =>
  new Set(mine(run, db.nutrition.xpLogs).filter(log => log.xpType === type && days.includes(String(log.logDate))).map(log => String(log.logDate)));

/**
 * Todas as invariantes da Tarefa 5, no estado atual do banco, pelas rotas
 * (relógio em run.now). `where` entra nas mensagens.
 */
async function assertInvariants(run: Run, where: string): Promise<void> {
  const from = run.scenario.from;
  const range = localDateRange(from, run.today);
  const all = await history(run, from, run.today);
  const byDay = new Map(all.days.map(day => [day.localDate, day]));
  const target = userOf(run) as unknown as Parameters<typeof nutrition.getEligibleDayTotals>[0];
  const calorieXp = xpDays(run, 'calorieGoal', range);

  for (const localDate of range) {
    const at = `${run.name} · ${where} · ${localDate}`;
    const logs = mine(run, db.nutrition.foodLogs).filter(log => log.localDate === localDate && !NOT_COUNTED.includes(String(log.status ?? '')));
    const sum = (key: 'calories' | 'protein') => round(logs.reduce((total, log) => total + Number((log.totals as Doc)[key] ?? 0), 0));
    const water = mine(run, db.nutrition.hydrationLogs)
      .filter(log => log.localDate === localDate)
      .reduce((total, log) => total + Number(log.amountMl ?? 0), 0);
    const day = await nutritionDay(run, localDate);
    const row = byDay.get(localDate);
    assert.ok(row, `${at}: dia no histórico`);
    // Soma dos FoodLog == /nutrition/day == /nutrition/history.
    for (const key of ['calories', 'protein'] as const) {
      assert.equal(round(day.totals[key]), sum(key), `${at}: ${key} no /nutrition/day`);
      assert.equal(round(row.totals[key]), sum(key), `${at}: ${key} no histórico`);
    }
    assert.equal(row.logCount, logs.length, `${at}: registros`);
    // Água: registros == dia == histórico.
    assert.equal(day.hydration.totalMl, water, `${at}: água no dia`);
    assert.equal(row.hydrationTotalMl, water, `${at}: água no histórico`);
    // Meta batida: dia == histórico; Constância (nível ≥ meta ⇔ registrou e bateu).
    assert.equal(day.calorieGoal.hit, row.calorieGoal.hit, `${at}: meta dia × histórico`);
    const level = row.completenessLevel ?? DAY_LEVEL.empty;
    assert.equal(level >= DAY_LEVEL.calorieGoal, row.logCount > 0 && row.calorieGoal.hit, `${at}: Constância`);
    // XP da meta: pelos registros que contam (streakEligible), as mesmas regras.
    const eligible = await nutrition.getEligibleDayTotals(target, localDate);
    assert.equal(calorieXp.has(localDate), eligible.calorieGoalHit, `${at}: XP da meta`);
  }

  // Relatórios gravados: cada semana contra o Progresso da MESMA semana.
  const reports = mine(run, db.nutrition.weeklyReports);
  assert.ok(reports.length > 0, `${run.name}: algum relatório`);
  for (const stored of reports) {
    const weekStart = String(stored.weekStartDate) as LocalDate;
    const week = localDateRange(weekStart, addDays(weekStart, 6));
    const at = `${run.name} · ${where} · semana ${weekStart}`;
    const report = await weeklyReport(run, weekStart); // regenera na leitura se ficou velho
    const progress = await history(run, weekStart, addDays(weekStart, 6));
    const progressByDay = new Map(progress.days.map(day => [day.localDate, day]));
    const days = report.data.days ?? [];
    assert.equal(days.length, 7, `${at}: 7 dias`);
    for (const day of days) {
      const row = progressByDay.get(day.localDate as LocalDate);
      assert.ok(row, `${at}: ${day.localDate} no Progresso`);
      assert.equal(round(day.calories), round(row.totals.calories), `${at} ${day.localDate}: kcal relatório × Progresso`);
      assert.equal(round(day.protein), round(row.totals.protein), `${at} ${day.localDate}: proteína`);
      assert.equal(day.logged, row.logCount > 0, `${at} ${day.localDate}: registrado`);
      assert.equal(day.calorieGoalHit, row.calorieGoal.hit, `${at} ${day.localDate}: meta`);
      assert.equal(day.hydrationMl, row.hydrationTotalMl, `${at} ${day.localDate}: água`);
      assert.equal(day.completenessLevel, row.completenessLevel, `${at} ${day.localDate}: Constância`);
      assert.deepEqual(day.diet, row.dietAdherence, `${at} ${day.localDate}: dieta do dia`);
    }
    const cover = report.data.cover;
    assert.ok(cover, `${at}: capa`);
    assert.equal(cover.loggedDays, progress.summary.loggedDays, `${at}: dias registrados`);
    // % da dieta: Progresso (summary) == capa == mapa.
    const followed = progress.summary.dietAdherence?.followedPercent ?? null;
    assert.equal(cover.dietFollowedPercent, followed, `${at}: % dieta capa`);
    assert.equal(report.data.dietMap?.adherence.followedPercent ?? null, followed, `${at}: % dieta mapa`);
    // Água e suplementos.
    assert.equal(report.data.hydration.totalMl, progress.summary.hydration.totalMl, `${at}: água da semana`);
    const progressSupplements = new Map((progress.summary.supplements?.items ?? []).map(item => [item.supplementId, item]));
    for (const item of report.data.supplementItems?.items ?? []) {
      const twin = progressSupplements.get(item.supplementId);
      assert.ok(twin, `${at}: suplemento no Progresso`);
      assert.deepEqual([item.taken, item.partial, item.eligible], [twin.taken, twin.partial, twin.eligible], `${at}: suplemento`);
    }
    assert.equal(report.data.supplementItems?.items.length ?? 0, progressSupplements.size, `${at}: suplementos`);
    // XP da semana: capa == gamificação == soma dos XPLog da semana.
    const weekXp = mine(run, db.nutrition.xpLogs)
      .filter(log => week.includes(xpDayOf(log)))
      .reduce((sum, log) => sum + Number(log.amount ?? 0), 0);
    assert.equal(report.data.gamification.xpEarned, weekXp, `${at}: XP da semana`);
    assert.equal(cover.xpEarned, weekXp, `${at}: XP da capa`);
    // Meta batida: relatório (gravado) == XP, e proteína idem.
    const saved = mine(run, db.nutrition.weeklyReports).find(doc => doc.weekStartDate === weekStart) as Doc;
    const savedNutrition = (saved.data as { nutrition: { calorieGoalHitDays: number; proteinGoalHitDays: number } }).nutrition;
    assert.equal(savedNutrition.calorieGoalHitDays, progress.summary.goalHitDays, `${at}: metas relatório × Progresso`);
    assert.equal(savedNutrition.calorieGoalHitDays, xpDays(run, 'calorieGoal', week).size, `${at}: metas relatório × XP`);
    assert.equal(report.data.nutrition.proteinGoalHitDays, xpDays(run, 'proteinGoal', week).size, `${at}: proteína × XP`);
  }

  // XP total e streak.
  const user = userOf(run);
  const xpTotal = mine(run, db.nutrition.xpLogs).reduce((sum, log) => sum + Number(log.amount ?? 0), 0);
  assert.equal(user.totalXP, xpTotal, `${run.name} · ${where}: totalXP`);
  assert.equal(user.currentStreak, consecutiveActiveDays(run), `${run.name} · ${where}: streak`);
}

async function applyRun(spec: RunSpec): Promise<Run> {
  const userId = new mongoose.Types.ObjectId();
  const now = instantAt(spec.today, spec.timeZone, spec.hour);
  const seed = `cpn45|${spec.name}`;
  db.nutrition.users.push({
    _id: userId,
    email: `cpn45-${randomUUID()}@test.blendi.local`,
    name: 'Conta E2E',
    timezone: spec.timeZone,
    goal: 'Muscle',
    weightGoal: 'maintain',
    locale: 'pt-BR',
    unitSystem: 'metric',
    blendiModel: 'ProPlus',
    dailyCalorieTarget: 2200,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    birthDate: subYears(now, 30),
    biologicalSex: 'female',
    activityLevel: 'moderatelyActive',
    hasRealBodyProfile: true,
    blendCount: 0,
    currentStreak: 0,
    longestStreak: 0,
    totalXP: 0,
    isPro: spec.isPro,
    supplementStack: [],
    createdAt: subYears(now, 1),
    updatedAt: subYears(now, 1),
  });
  const { applyScenario } = await import('./demoSeed/applyScenario.js');
  const { storeWeeklyReport } = await import('../jobs/notifications.jobs.js');
  const scenario = generateScenario({ today: spec.today, timeZone: spec.timeZone, now, seed, periodDays: spec.periodDays });
  for (const day of spec.covers ?? []) assert.ok(scenario.from <= day && day <= spec.today, `${spec.name}: o período cobre ${day}`);
  await applyScenario(userId, scenario, {
    seed,
    stamp: async (collection, id, at, fields) => {
      const doc = arrayOf(collection).find(item => String(item._id) === String(id) && String(item.userId) === String(userId));
      if (doc) for (const field of fields) doc[field] = at;
    },
    storeWeeklyReport,
  });
  return { ...spec, userId, now, scenario, token: '' };
}

/** Token com o relógio já no "agora" do fuso (a validade é conferida nele). */
function withToken(run: Run): Run {
  setClock(run);
  run.token = generateAccessToken(String(run.userId), String(userOf(run).email));
  return run;
}

before(async () => {
  db = installDietMarkingFakes();
  ({ generateAccessToken } = await import('./auth.service.js'));
  nutrition = await import('./nutrition.service.js');
  for (const spec of [...RUN_SPECS, FREE_SPEC]) runs.set(spec.name, await applyRun(spec));

  const { nutritionRouter } = await import('../routes/nutrition.js');
  const { weeklyReportsRouter } = await import('../routes/weeklyReports.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { dietPlanRouter } = await import('../routes/dietPlan.js');
  const { hydrationLogsRouter } = await import('../routes/hydrationLogs.js');
  const { supplementStackRouter } = await import('../routes/supplementStack.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');
  const app = express();
  app.use(express.json());
  app.use('/nutrition', nutritionRouter);
  app.use('/weekly-reports', weeklyReportsRouter);
  app.use('/food-logs', foodLogsRouter);
  app.use('/diet-plan', dietPlanRouter);
  app.use('/hydration-logs', hydrationLogsRouter);
  app.use('/supplement-stack', supplementStackRouter);
  app.use(errorHandler);
  await new Promise<void>(resolve => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  mock.timers.reset();
  await new Promise<void>(resolve => server.close(() => resolve()));
  mock.restoreAll();
});

// ─── Invariantes nos cinco fusos ─────────────────────────────────────────────

for (const spec of RUN_SPECS) {
  describe(`CP-N4.5 — ponta a ponta: ${spec.name}`, () => {
    before(() => {
      withToken(runs.get(spec.name) as Run);
    });
    after(() => mock.timers.reset());

    it('todas as invariantes, em todos os dias do período', async () => {
      await assertInvariants(runs.get(spec.name) as Run, 'cenário');
    });

    it('a hora do toque (loggedAt) ficou no dia do registro, no fuso da conta', () => {
      const run = runs.get(spec.name) as Run;
      const withTime = mine(run, db.nutrition.foodLogs).filter(log => log.loggedAt instanceof Date);
      assert.ok(withTime.length > 0, 'registros com loggedAt');
      for (const log of [...withTime, ...mine(run, db.nutrition.hydrationLogs).filter(item => item.loggedAt instanceof Date)]) {
        const at = (log.loggedAt as Date).getTime();
        const start = startOfLocalDayUtc(log.localDate as LocalDate, run.timeZone).getTime();
        const end = startOfLocalDayUtc(addDays(log.localDate as LocalDate, 1), run.timeZone).getTime();
        assert.ok(at >= start && at < end, `${String(log.localDate)}: ${(log.loggedAt as Date).toISOString()}`);
      }
    });
  });
}

// ─── Edições do dia a dia (São Paulo) ────────────────────────────────────────

describe('CP-N4.5 — ponta a ponta: edições reconferidas (São Paulo)', () => {
  let run: Run;
  let yesterday: LocalDate;
  let queuedId = '';

  before(() => {
    run = withToken(runs.get(SAO_PAULO.name) as Run);
    yesterday = addDays(run.today, -1);
  });
  after(() => mock.timers.reset());

  it('registro pela fila offline com loggedAt (e o reenvio não duplica); Ritmo e ordem pela hora do toque', async () => {
    const rhythmBefore = (await history(run, run.scenario.from, run.today)).summary.mealRhythm;
    const loggedAt = instantAt(yesterday, run.timeZone, 16, 30).toISOString();
    const body = {
      localDate: yesterday,
      mealSlot: 'afternoon_snack',
      clientRequestId: randomUUID(),
      loggedAt,
      items: [{ name: 'Iogurte', calories: 180, protein: 12, carbs: 20, fat: 5 }],
    };
    const created = await api(run, 'POST', '/food-logs', body);
    assert.equal(created.status, 201, created.text);
    const foodLog = (created.body?.data as { foodLog: { id: string; loggedAt: string } }).foodLog;
    queuedId = foodLog.id;
    assert.equal(foodLog.loggedAt, loggedAt);
    const count = mine(run, db.nutrition.foodLogs).length;
    const again = await api(run, 'POST', '/food-logs', body);
    assert.equal(again.status, 200, again.text);
    assert.equal((again.body?.data as { foodLog: { id: string } }).foodLog.id, queuedId);
    assert.equal(mine(run, db.nutrition.foodLogs).length, count, 'reenvio idempotente');

    // Ritmo: domingo (índice 6), 16h — pela hora do toque, não a do envio (11h de segunda).
    const rhythm = (await history(run, run.scenario.from, run.today)).summary.mealRhythm;
    assert.ok(rhythm && rhythmBefore);
    assert.equal(rhythm.cells[6]?.[16], (rhythmBefore.cells[6]?.[16] ?? 0) + 1);
    assert.equal(rhythm.cells[0]?.[11], rhythmBefore.cells[0]?.[11]);
    // /nutrition/day ordena pela hora do toque.
    const day = await nutritionDay(run, yesterday);
    const times = day.logs.map(log => Date.parse(log.loggedAt ?? log.createdAt));
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    await assertInvariants(run, 'fila offline');
  });

  it('editar a quantidade', async () => {
    const result = await api(run, 'PATCH', `/food-logs/${queuedId}`, {
      items: [{ name: 'Iogurte', calories: 360, protein: 24, carbs: 40, fat: 10 }],
    });
    assert.equal(result.status, 200, result.text);
    await assertInvariants(run, 'editar quantidade');
  });

  it('mudar o dia (dentro da janela): a hora do toque do dia antigo sai', async () => {
    const result = await api(run, 'PATCH', `/food-logs/${queuedId}`, { localDate: run.today });
    assert.equal(result.status, 200, result.text);
    const doc = mine(run, db.nutrition.foodLogs).find(log => String(log._id) === queuedId);
    assert.equal(doc?.localDate, run.today);
    assert.equal(doc?.loggedAt, undefined);
    await assertInvariants(run, 'mudar dia');
  });

  it('apagar (o Desfazer do app nem chega ao servidor: o DELETE só sai depois da janela)', async () => {
    await assertInvariants(run, 'antes de apagar (Desfazer = nada mudou)');
    const result = await api(run, 'DELETE', `/food-logs/${queuedId}`);
    assert.equal(result.status, 204, result.text);
    await assertInvariants(run, 'apagar');
  });

  it('marcar a refeição da dieta e trocar a marcação', async () => {
    const mealId = DEMO_DIET_IDS.meals.snack;
    const first = await api(run, 'POST', `/diet-plan/meals/${mealId}/log`, {
      localDate: yesterday,
      status: 'eaten',
      optionId: `${mealId}_${DEMO_DIET_IDS.optionA}`,
      clientRequestId: randomUUID(),
      clientMarkedAt: instantAt(run.today, run.timeZone, 10, 50).toISOString(),
    });
    assert.ok([200, 201].includes(first.status), first.text);
    await assertInvariants(run, 'marcar');
    const second = await api(run, 'POST', `/diet-plan/meals/${mealId}/log`, {
      localDate: yesterday,
      status: 'skipped',
      clientRequestId: randomUUID(),
      clientMarkedAt: instantAt(run.today, run.timeZone, 10, 55).toISOString(),
    });
    assert.ok([200, 201].includes(second.status), second.text);
    const mark = mine(run, db.nutrition.foodLogs).find(log => log.dietMealId === mealId && log.localDate === yesterday);
    assert.equal(mark?.status, 'skipped');
    await assertInvariants(run, 'trocar marcação');
  });

  it('check de suplemento feito sem internet (dia de ontem)', async () => {
    const stack = (userOf(run).supplementStack as Doc[]).filter(item => item.isActive !== false);
    const item = stack[0];
    assert.ok(item);
    const id = String(item.supplementId);
    const had = mine(run, db.nutrition.supplementLogs).some(log => log.supplementId === id && log.logDate === yesterday && Number(log.consumedCount) > 0);
    if (had) {
      const undo = await api(run, 'DELETE', `/supplement-stack/${id}/check`, { localDate: yesterday, clientRequestId: randomUUID() });
      assert.equal(undo.status, 200, undo.text);
      await assertInvariants(run, 'desmarcar suplemento');
    }
    const check = await api(run, 'POST', `/supplement-stack/${id}/check`, { localDate: yesterday, clientRequestId: randomUUID() });
    assert.ok([200, 201].includes(check.status), check.text);
    const log = mine(run, db.nutrition.supplementLogs).find(entry => entry.supplementId === id && entry.logDate === yesterday);
    assert.ok(Number(log?.consumedCount) > 0);
    await assertInvariants(run, 'check de suplemento offline');
  });

  it('água pela fila com a hora do toque: a lista do dia segue a hora em que bebeu', async () => {
    const loggedAt = instantAt(yesterday, run.timeZone, 6, 5).toISOString();
    const result = await api(run, 'POST', '/hydration-logs', { amountMl: 300, clientRequestId: randomUUID(), localDate: yesterday, loggedAt });
    assert.ok([200, 201].includes(result.status), result.text);
    const day = await nutritionDay(run, yesterday);
    const entries = day.hydration.entries ?? [];
    assert.ok(entries.length > 0);
    assert.equal(entries[0]?.loggedAt, loggedAt, 'a mais cedo primeiro');
    await assertInvariants(run, 'água offline');
  });
});

// ─── Grátis ──────────────────────────────────────────────────────────────────

describe('CP-N4.5 — ponta a ponta: grátis', () => {
  let run: Run;
  let lockedBefore: LocalDate;

  before(() => {
    run = withToken(runs.get(FREE_SPEC.name) as Run);
    lockedBefore = addDays(run.today, 1 - FREE_HISTORY_DAYS);
  });
  after(() => mock.timers.reset());

  it('há dados antes do limite (senão o corte não seria testado)', () => {
    assert.ok(run.scenario.from < lockedBefore);
    assert.ok(mine(run, db.nutrition.foodLogs).some(log => String(log.localDate) < lockedBefore));
    assert.ok(mine(run, db.nutrition.weeklyReports).some(doc => String(doc.weekStartDate) < lockedBefore));
  });

  it('/nutrition/history: nada antes do limite; pedido inteiro antes dele volta vazio, sem extras', async () => {
    const cut = await history(run, run.scenario.from, run.today);
    assert.equal(cut.lockedBefore, lockedBefore);
    assert.ok(cut.days.every(day => day.localDate >= lockedBefore));
    const older = await api(run, 'GET', `/nutrition/history?from=${run.scenario.from}&to=${addDays(lockedBefore, -1)}`);
    assert.equal(older.status, 200, older.text);
    const parsed = nutritionHistorySchema.parse(older.body?.data);
    assert.deepEqual(parsed.days, []);
    assert.equal(parsed.summary.dietAdherence, undefined);
    assert.equal(parsed.summary.supplements, undefined);
    assert.doesNotMatch(older.text, /"supplementId"|"followedPercent"/);
  });

  it('relatórios: só semanas dentro do limite; as anteriores 403 sem dado; seções bloqueadas não vêm', async () => {
    const dates = weeklyReportDatesSchema.parse((await api(run, 'GET', '/weekly-reports/dates')).body?.data).dates;
    assert.ok(dates.length > 0);
    assert.ok(dates.every(date => date >= lockedBefore));
    const locked = WEEKLY_REPORT_SECTIONS.filter(section => !(WEEKLY_REPORT_FREE_SECTIONS as readonly string[]).includes(section));
    for (const stored of mine(run, db.nutrition.weeklyReports)) {
      const weekStart = String(stored.weekStartDate);
      const result = await api(run, 'GET', `/weekly-reports?weekStart=${weekStart}`);
      if (weekStart < lockedBefore) {
        assert.equal(result.status, 403, `${weekStart}: ${result.text}`);
        assert.equal(result.body?.data, undefined);
        assert.doesNotMatch(result.text, /"days"|"cover"|"nutrition"/);
        continue;
      }
      assert.equal(result.status, 200, result.text);
      const report = weeklyReportResponseSchema.parse(result.body?.data);
      assert.deepEqual(report.lockedSections, locked);
      assert.equal(report.data.dietMap, undefined);
      assert.equal(report.data.bestDayByGoals, undefined);
      assert.equal(report.data.supplementItems, undefined);
      assert.doesNotMatch(result.text, /"hydrationMl":|"dietMap":|"supplementItems":|"bestDayByGoals":/);
      // A capa (com a comparação) é do grátis também.
      assert.ok(report.data.cover);
    }
    const latest = await api(run, 'GET', '/weekly-reports/latest');
    assert.equal(latest.status, 200, latest.text);
    assert.doesNotMatch(latest.text, /"dietMap":|"supplementItems":|"bestDayByGoals":/);
  });
});
