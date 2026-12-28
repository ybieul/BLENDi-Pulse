// CP-N4.4 — Relatório semanal no redesign: contrato, mapa da dieta, melhor
// dia, suplementos pelo histórico do stack, corte do grátis (dados não vão),
// /dates no grátis, regeneração na leitura, job para grátis e Pro, notificação
// do grátis e coerência com o Progresso (/nutrition/history da mesma semana).
// Servidor Express real, coleções em memória, relógio simulado em São Paulo.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  WEEKLY_HEADLINE_FREE_SKIPPED,
  WEEKLY_HEADLINE_KEYS,
  WEEKLY_REPORT_ACTIVE_WITHIN_DAYS,
  WEEKLY_REPORT_FREE_SECTIONS,
  WEEKLY_REPORT_GENERATOR_VERSION,
  WEEKLY_REPORT_SECTIONS,
  addDays,
  hydrationSeries,
  localDateRange,
  nutritionHistorySchema,
  startOfLocalDayUtc,
  weeklyReportDatesSchema,
  weeklyReportResponseSchema,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { WeeklyReportModel } from '../models/WeeklyReport';
import { installNutritionFakes, type FakeDb } from './nutritionTestFakes';

// ─── Missões e push simulados (antes de importar os controllers) ─────────────

mock.module('./missionProgress.service', {
  namedExports: { updateMissionProgress: async () => undefined },
});
const pushes: Array<{ to: string; body: string }> = [];
mock.module('./pushNotification.service', {
  namedExports: {
    sendNotificationBatch: async (messages: Array<{ pushToken: string; body: string }>) => {
      pushes.push(...messages.map(message => ({ to: message.pushToken, body: message.body })));
      return { successfulTokens: messages.map(message => message.pushToken), invalidTokens: [] };
    },
    cleanInvalidTokens: async () => undefined,
  },
});

const SP = 'America/Sao_Paulo'; // UTC−3
const SECRET_SUPPLEMENT = 'Vitamina-Secreta-N44';
const SECRET_MEAL = 'Refeicao-Secreta-N44';
const HOUR_MS = 3_600_000;
// Hoje: segunda 28/12, 10h (dentro do horário de geração). Semana: 21–27/12.
const NOW_LOCAL = '2026-12-28T10:00';
const WEEK = '2026-12-21' as LocalDate;
const WEEK_END = '2026-12-27' as LocalDate;
const DAYS = localDateRange(WEEK, WEEK_END);
const D = (index: number) => DAYS[index] as LocalDate;

type Doc = Record<string, unknown>;
let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];
const notificationLogs: Doc[] = [];
let generateAccessToken: (sub: string, email: string) => string;
let jobs: typeof import('../jobs/notifications.jobs.js');

function setClockSP(local: string): Date {
  const instant = new Date(`${local}:00-03:00`);
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: instant });
  return instant;
}

interface Account {
  user: Doc & { _id: mongoose.Types.ObjectId };
  token: string;
}

function addUser(isPro: boolean, extra: Doc = {}): Account {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    email: `n44-${randomUUID()}@test.blendi.local`,
    timezone: SP,
    goal: 'Muscle',
    weightGoal: 'gain',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    blendCount: 0,
    currentStreak: 3,
    lastStreakDate: WEEK_END,
    longestStreak: 3,
    totalXP: 120,
    isPro,
    locale: 'pt-BR',
    pushToken: `ExponentPushToken[${randomUUID()}]`,
    supplementStack: [] as Doc[],
    ...extra,
  };
  db.users.push(user);
  return { user, token: generateAccessToken(String(user._id), String(user.email)) };
}

function addFood(account: Account, localDate: LocalDate, totals: Partial<Record<'calories' | 'protein' | 'carbs' | 'fat', number>>, extra: Doc = {}) {
  const createdAt = new Date(startOfLocalDayUtc(localDate, SP).getTime() + 12 * HOUR_MS);
  db.foodLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account.user._id,
    localDate,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [],
    totals: { calories: 0, protein: 0, carbs: 0, fat: 0, ...totals },
    clientRequestId: randomUUID(),
    createdAt,
    updatedAt: createdAt,
    ...extra,
  });
}

function addMark(account: Account, localDate: LocalDate, dietMealId: string, status: string, portionFraction?: number) {
  addFood(account, localDate, { calories: 400, protein: 30, carbs: 40, fat: 10 }, {
    source: 'diet_plan',
    dietMealId,
    status,
    ...(portionFraction !== undefined && { portionFraction }),
  });
}

function addDiet(account: Account, activeFrom: string, meals: Doc[], activeTo?: string) {
  db.dietPlans.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account.user._id,
    activeFrom,
    ...(activeTo && { activeTo }),
    status: activeTo ? 'archived' : 'active',
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos', weekdays: [] }],
    meals,
  });
}

function addWater(account: Account, localDate: LocalDate, amountMl: number) {
  db.hydrationLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account.user._id,
    localDate,
    amountMl,
    createdAt: new Date(startOfLocalDayUtc(localDate, SP).getTime() + 9 * HOUR_MS),
  });
}

function addSupplementLog(account: Account, logDate: LocalDate, supplementId: string) {
  db.supplementLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account.user._id,
    supplementId,
    supplementName: SECRET_SUPPLEMENT,
    snapshotDosage: '1',
    snapshotDailyTargetCount: 1,
    logDate,
    consumedCount: 1,
    streakEligible: true,
    createdAt: new Date(startOfLocalDayUtc(logDate, SP).getTime() + 8 * HOUR_MS),
  });
}

/** Semana "cheia" de uma conta: dieta com duas versões, água, suplemento que entrou na quinta. */
/** CP-N4.4 — um dia de atividade (o job só gera para quem teve atividade recente). */
function addActivity(account: Account, localDate: LocalDate) {
  db.activityDays.push({ _id: new mongoose.Types.ObjectId(), userId: account.user._id, localDate });
}

function seedWeek(account: Account) {
  addDiet(account, '2026-11-01', [
    { id: 'breakfast', name: 'Café', time: '07:30' },
    { id: 'lunch', name: SECRET_MEAL, time: '12:30' },
  ], D(3));
  addDiet(account, D(3), [
    { id: 'breakfast', name: 'Café da manhã', time: '07:00' },
    { id: 'snack', name: 'Lanche', time: '16:00' },
  ]);
  // seg: tudo seguido + proteína e água em dia → melhor dia.
  addMark(account, D(0), 'breakfast', 'eaten');
  addMark(account, D(0), 'lunch', 'eaten');
  addFood(account, D(0), { calories: 1250, protein: 100, carbs: 120, fat: 40 });
  addWater(account, D(0), 2600);
  // ter: em parte e diferente.
  addMark(account, D(1), 'breakfast', 'eaten', 0.5);
  addMark(account, D(1), 'lunch', 'deviated');
  addWater(account, D(1), 1200);
  // qua: pulou o almoço.
  addMark(account, D(2), 'lunch', 'skipped');
  addFood(account, D(2), { calories: 900, protein: 50, carbs: 100, fat: 30 });
  // qui em diante: versão nova; quinta comeu o lanche.
  addMark(account, D(3), 'snack', 'eaten');
  addFood(account, D(4), { calories: 1800, protein: 120, carbs: 180, fat: 60 });
  // Suplemento que entrou na quinta: tomado qui, sex e sáb.
  account.user.supplementStack = [
    { supplementId: 'sup-new', name: SECRET_SUPPLEMENT, dosage: '1', dailyTargetCount: 1, timing: 'morning', isActive: true, order: 0, addedAt: D(3) },
  ];
  for (const index of [3, 4, 5]) addSupplementLog(account, D(index), 'sup-new');
}

interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; data?: Record<string, unknown> } | null;
  text: string;
}

async function call(account: Account, path: string): Promise<ApiResult> {
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${account.token}` } });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}

async function storeFor(account: Account, weekStart: LocalDate = WEEK) {
  await jobs.storeWeeklyReport(account.user._id, weekStart, addDays(weekStart, 6), new Date());
  return db.weeklyReports.find(doc => String(doc.userId) === String(account.user._id) && doc.weekStartDate === weekStart) as Doc & {
    data: Record<string, unknown>;
  };
}

async function reportOf(account: Account, weekStart: LocalDate = WEEK) {
  const result = await call(account, `/weekly-reports?weekStart=${weekStart}`);
  assert.equal(result.status, 200, result.text);
  const parsed = weeklyReportResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  return { report: parsed.data, text: result.text };
}

// ─── Servidor ────────────────────────────────────────────────────────────────

before(async () => {
  db = installNutritionFakes();
  const { NotificationLogModel } = await import('../models/NotificationLog.js');
  const same = (doc: Doc, filter: Doc) => Object.entries(filter).every(([key, value]) => String(doc[key]) === String(value));
  mock.method(NotificationLogModel, 'exists', async (filter: Doc) => (notificationLogs.some(doc => same(doc, filter)) ? { _id: 1 } : null));
  mock.method(NotificationLogModel, 'create', async (doc: Doc) => {
    notificationLogs.push(doc);
    return doc;
  });
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  const { configureLogger } = await import('../utils/logger.js');
  configureLogger({ minLevel: 'debug' });
  ({ generateAccessToken } = await import('./auth.service.js'));
  jobs = await import('../jobs/notifications.jobs.js');
  const { weeklyReportsRouter } = await import('../routes/weeklyReports.js');
  const { nutritionRouter } = await import('../routes/nutrition.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');

  const app = express();
  app.use(express.json());
  app.use('/weekly-reports', weeklyReportsRouter);
  app.use('/nutrition', nutritionRouter);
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

beforeEach(() => {
  setClockSP(NOW_LOCAL);
  db.reset();
  logged.length = 0;
  pushes.length = 0;
  notificationLogs.length = 0;
});

afterEach(() => {
  mock.timers.reset();
});

// ─── Contrato e regras ───────────────────────────────────────────────────────

describe('CP-N4.4 — gerador v3 e contrato', () => {
  it('o relatório traz dias, capa, mapa, melhor dia e suplementos, e passa no schema do shared', async () => {
    const pro = addUser(true);
    seedWeek(pro);
    const doc = await storeFor(pro);
    assert.equal(doc.generatorVersion, WEEKLY_REPORT_GENERATOR_VERSION);
    const { report } = await reportOf(pro);
    const { data } = report;
    assert.equal(data.days?.length, 7);
    assert.ok(WEEKLY_HEADLINE_KEYS.includes(data.cover?.headline.key as never));
    assert.equal(data.cover?.loggedDays, 5);
    assert.equal(report.lockedSections, undefined);
    // Campos antigos continuam (builds antigos leem).
    assert.equal(typeof data.nutrition.avgProteinPerDay, 'number');
    assert.equal(data.hydration.dailyBreakdown.length, 7);
  });

  it('mapa da dieta: versões na semana, cada status e o resumo da semana', async () => {
    const pro = addUser(true);
    seedWeek(pro);
    await storeFor(pro);
    const { report } = await reportOf(pro);
    const map = report.data.dietMap;
    assert.ok(map);
    assert.deepEqual(map.meals.map(meal => meal.id), ['breakfast', 'lunch', 'snack']);
    assert.equal(map.meals[0]?.name, 'Café da manhã', 'nome da versão mais recente');
    const row = (id: string) => map.cells[map.meals.findIndex(meal => meal.id === id)] ?? [];
    assert.deepEqual(row('breakfast').slice(0, 2), [{ status: 'eaten' }, { status: 'partial', fraction: 0.5 }]);
    assert.deepEqual(row('lunch').slice(0, 4).map(cell => cell.status), ['eaten', 'deviated', 'skipped', 'notPlanned']);
    assert.deepEqual(row('snack').slice(2, 5).map(cell => cell.status), ['notPlanned', 'eaten', 'unmarked']);
    // 6 planejadas até quarta (2 × 3) + 8 de quinta a domingo (2 × 4) = 14; seguidas: seg 2, ter 1 (em parte), qui 1 = 4.
    assert.equal(map.adherence.planned, 14);
    assert.equal(map.adherence.followed, 4);
  });

  it('melhor dia por metas, com o motivo estruturado', async () => {
    const pro = addUser(true);
    seedWeek(pro);
    await storeFor(pro);
    const { report } = await reportOf(pro);
    const best = report.data.bestDayByGoals;
    assert.equal(best?.localDate, D(0));
    assert.deepEqual(best?.reason.meals, { followed: 2, planned: 2 });
    assert.equal(best?.reason.waterMl, 2600);
  });

  it('sem nenhuma meta batida: sem melhor dia; sem dieta: sem mapa', async () => {
    const pro = addUser(true);
    addFood(pro, D(0), { calories: 300, protein: 10 });
    await storeFor(pro);
    const { report } = await reportOf(pro);
    assert.equal(report.data.bestDayByGoals, null);
    assert.equal(report.data.dietMap, null);
  });

  it('suplemento que entrou no meio da semana conta só os dias em que estava no stack (por id)', async () => {
    const pro = addUser(true);
    seedWeek(pro);
    await storeFor(pro);
    const { report } = await reportOf(pro);
    assert.deepEqual(report.data.supplementItems?.items, [
      { supplementId: 'sup-new', name: SECRET_SUPPLEMENT, taken: 3, partial: 0, eligible: 4 },
    ]);
  });
});

// ─── Coerência com o Progresso ───────────────────────────────────────────────

describe('CP-N4.4 — coerência com o Progresso', () => {
  it('a mesma semana dá os mesmos números no Progresso e no relatório', async () => {
    const pro = addUser(true);
    seedWeek(pro);
    await storeFor(pro);
    const { report } = await reportOf(pro);
    const history = await call(pro, `/nutrition/history?from=${WEEK}&to=${WEEK_END}`);
    assert.equal(history.status, 200, history.text);
    const progress = nutritionHistorySchema.parse(history.body?.data);

    assert.equal(report.data.cover?.avgCalories, progress.summary.averages?.calories);
    assert.equal(report.data.cover?.dietFollowedPercent, progress.summary.dietAdherence?.followedPercent);
    assert.equal(report.data.dietMap?.adherence.followed, progress.summary.dietAdherence?.followed);
    assert.equal(report.data.blendCaloriesShare, progress.summary.blendCaloriesShare);

    const fromReport = hydrationSeries(
      (report.data.days ?? []).map(day => ({ localDate: day.localDate as LocalDate, totalMl: day.hydrationMl ?? 0, targetMl: day.targets.hydrationMl ?? 0 })),
      addDays(WEEK_END, 1)
    );
    const fromProgress = hydrationSeries(
      progress.days.map(day => ({ localDate: day.localDate, totalMl: day.hydrationTotalMl, targetMl: day.targets.hydrationMl })),
      addDays(WEEK_END, 1)
    );
    assert.equal(fromReport.goalDays, fromProgress.goalDays);
    assert.equal(fromReport.averageMl, fromProgress.averageMl);

    const progressSupplement = progress.summary.supplements?.items.find(item => item.supplementId === 'sup-new');
    const reportSupplement = report.data.supplementItems?.items.find(item => item.supplementId === 'sup-new');
    assert.equal(reportSupplement?.taken, progressSupplement?.taken);
    assert.equal(reportSupplement?.eligible, progressSupplement?.eligible);
  });
});

// ─── Grátis ──────────────────────────────────────────────────────────────────

describe('CP-N4.4 — grátis: relatório resumido', () => {
  it('as seções bloqueadas não vão na resposta (nem os dados de água e dieta de cada dia)', async () => {
    const free = addUser(false);
    seedWeek(free);
    await storeFor(free);
    const { report, text } = await reportOf(free);
    const locked = WEEKLY_REPORT_SECTIONS.filter(section => !(WEEKLY_REPORT_FREE_SECTIONS as readonly string[]).includes(section));
    assert.deepEqual(report.lockedSections, locked);
    assert.equal(report.data.dietMap, undefined);
    assert.equal(report.data.bestDayByGoals, undefined);
    assert.equal(report.data.supplementItems, undefined);
    for (const day of report.data.days ?? []) {
      assert.equal(day.hydrationMl, undefined);
      assert.equal(day.targets.hydrationMl, undefined);
      assert.equal(day.diet, undefined);
      assert.equal(day.completenessLevel, undefined);
    }
    assert.deepEqual(report.data.hydration, { totalMl: 0, avgDailyMl: 0, goalHitDays: 0, dailyBreakdown: [0, 0, 0, 0, 0, 0, 0] });
    assert.equal(report.data.supplements.adherenceRate, 0);
    assert.equal(report.data.gamification.currentStreak, 0);
    // Nada do que é bloqueado sai em texto.
    assert.doesNotMatch(text, new RegExp(SECRET_SUPPLEMENT));
    assert.doesNotMatch(text, new RegExp(SECRET_MEAL));
    assert.doesNotMatch(text, /"waterMl":|"hydrationMl":|"dietMap":|"supplementItems":|"bestDayByGoals":/);
    // A capa e a Nutrição por dia vêm.
    assert.equal(report.data.cover?.loggedDays, 5);
    assert.equal(report.data.days?.[0]?.calories, 2050);
  });

  it('frase da capa: o grátis nunca recebe uma regra de seção bloqueada (água, suplementos)', async () => {
    const seed = (account: Account) => {
      for (const index of [0, 1, 2, 3, 4]) addWater(account, D(index), 2600);
      addFood(account, D(5), { calories: 600, protein: 20 });
      addFood(account, D(6), { calories: 600, protein: 20 });
    };
    const pro = addUser(true);
    const free = addUser(false);
    seed(pro);
    seed(free);
    await storeFor(pro);
    await storeFor(free);
    const proReport = await reportOf(pro);
    const freeReport = await reportOf(free);
    assert.equal(proReport.report.data.cover?.headline.key, 'waterStrong');
    const freeKey = freeReport.report.data.cover?.headline.key ?? '';
    assert.ok(!(WEEKLY_HEADLINE_FREE_SKIPPED as readonly string[]).includes(freeKey), freeKey);
    assert.equal(freeKey, 'started');
    // A frase do grátis fica guardada, mas nunca vai na resposta.
    assert.doesNotMatch(proReport.text, /freeHeadline/);
    assert.doesNotMatch(freeReport.text, /freeHeadline|waterStrong/);
  });

  it('/dates: o grátis vê só as semanas dentro do limite (o mesmo corte do Progresso); o Pro vê todas', async () => {
    const free = addUser(false);
    const pro = addUser(true);
    const weeks = ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21'] as LocalDate[];
    for (const account of [free, pro]) for (const week of weeks) await storeFor(account, week);

    const freeDates = weeklyReportDatesSchema.parse((await call(free, '/weekly-reports/dates')).body?.data).dates;
    // Hoje 28/12: o grátis abre a partir de 29/11 (FREE_HISTORY_DAYS contando hoje).
    assert.deepEqual(freeDates, ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']);
    const proDates = weeklyReportDatesSchema.parse((await call(pro, '/weekly-reports/dates')).body?.data).dates;
    assert.deepEqual(proDates, weeks);

    const older = await call(free, '/weekly-reports?weekStart=2026-11-23');
    assert.equal(older.status, 403);
    assert.equal(older.body?.code, 'plan/pro-required');
    assert.equal((await call(pro, '/weekly-reports?weekStart=2026-11-23')).status, 200);
  });

  it('/latest do grátis: o último relatório dentro do limite, resumido', async () => {
    const free = addUser(false);
    seedWeek(free);
    await storeFor(free);
    const result = await call(free, '/weekly-reports/latest');
    assert.equal(result.status, 200);
    assert.equal(result.body?.data?.hasReport, true);
    assert.ok(Array.isArray(result.body?.data?.lockedSections));
  });
});

// ─── Regeneração na leitura ──────────────────────────────────────────────────

describe('CP-N4.4 — regeneração na leitura (decisão 3)', () => {
  async function legacy(account: Account, weekStart: LocalDate, extra: Doc = {}) {
    await WeeklyReportModel.create({
      userId: account.user._id,
      weekStartDate: weekStart,
      weekEndDate: addDays(weekStart, 6),
      isProAtGeneration: true,
      generatorVersion: 2,
      data: {
        nutrition: { blendCount: 0, avgProteinPerDay: 1, proteinGoalHitDays: 0, calorieGoalHitDays: 0, bestDay: { date: weekStart, proteinAmount: 0 } },
        hydration: { totalMl: 0, avgDailyMl: 0, goalHitDays: 0, dailyBreakdown: [0, 0, 0, 0, 0, 0, 0] },
        supplements: { adherenceRate: 0, perfectDays: 0, bySupplementName: {}, topSupplement: '', bottomSupplement: '' },
        gamification: { xpEarned: 0, currentLevel: 7, missionsCompleted: 0, blendDaysInWeek: 0, currentStreak: 42, levelUpOccurred: true },
      },
      ...extra,
    });
    return db.weeklyReports[db.weeklyReports.length - 1] as Doc & { data: Record<string, Doc> };
  }

  it('relatório recente antigo vira novo na hora, com a foto da geração; segunda leitura não regera; nada notifica', async () => {
    const pro = addUser(true);
    seedWeek(pro);
    const doc = await legacy(pro, WEEK);
    const { report } = await reportOf(pro);
    assert.ok(report.data.cover, 'a resposta já é a nova');
    assert.ok(report.data.dietMap);
    assert.equal(report.data.gamification.currentLevel, 7, 'nível da geração');
    assert.equal(report.data.gamification.currentStreak, 42, 'streak da geração');
    assert.equal(report.data.gamification.levelUpOccurred, true);
    assert.equal(doc.generatorVersion, WEEKLY_REPORT_GENERATOR_VERSION);
    const firstRegeneration = doc.regeneratedAt as Date;
    assert.ok(firstRegeneration instanceof Date);
    assert.equal(String(doc._id), report.id, 'mesmo documento');

    setClockSP('2026-12-28T10:05');
    await reportOf(pro);
    assert.equal((doc.regeneratedAt as Date).getTime(), firstRegeneration.getTime(), 'a segunda leitura não regera');
    assert.equal(pushes.length, 0);
    assert.equal(notificationLogs.length, 0);
  });

  it('semana além das 13: mostra só o que tem, sem regerar e sem erro', async () => {
    const pro = addUser(true);
    const old = '2026-09-28' as LocalDate; // 14 semanas antes da atual
    const doc = await legacy(pro, old);
    const { report } = await reportOf(pro, old);
    assert.equal(report.data.cover, undefined);
    assert.equal(report.data.days, undefined);
    assert.equal(doc.generatorVersion, 2);
  });

  it('o limite das 13 semanas: a 13ª ainda é refeita', async () => {
    const pro = addUser(true);
    const edge = '2026-10-05' as LocalDate; // 12 semanas antes da atual = a 13ª contando a atual
    const doc = await legacy(pro, edge);
    await reportOf(pro, edge);
    assert.equal(doc.generatorVersion, WEEKLY_REPORT_GENERATOR_VERSION);
  });
});

// ─── Job e notificações ──────────────────────────────────────────────────────

describe('CP-N4.4 — job para grátis e Pro, notificação do grátis', () => {
  it('gera para os dois planos; o grátis com dia registrado recebe o aviso resumido; sem registro, não', async () => {
    const pro = addUser(true);
    const freeActive = addUser(false);
    const freeEmpty = addUser(false);
    addFood(pro, D(1), { calories: 1500, protein: 90 });
    addFood(freeActive, D(2), { calories: 800, protein: 40 });
    // Ativo no prazo, mas nada na semana do relatório: gera, sem aviso.
    addActivity(freeEmpty, addDays(WEEK, -30));
    await jobs.runWeeklyReportJob(new Date());

    const owners = db.weeklyReports.map(doc => String(doc.userId)).sort();
    assert.deepEqual(owners, [pro, freeActive, freeEmpty].map(account => String(account.user._id)).sort());
    const byOwner = (account: Account) => db.weeklyReports.find(doc => String(doc.userId) === String(account.user._id)) as Doc;
    assert.equal(byOwner(pro).isProAtGeneration, true);
    assert.equal(byOwner(freeActive).isProAtGeneration, false);

    const tokens = pushes.map(push => push.to);
    assert.ok(tokens.includes(String(pro.user.pushToken)));
    assert.ok(tokens.includes(String(freeActive.user.pushToken)));
    assert.ok(!tokens.includes(String(freeEmpty.user.pushToken)), 'grátis sem dia registrado não é avisado');
    const freeBody = pushes.find(push => push.to === freeActive.user.pushToken)?.body ?? '';
    assert.match(freeBody, /1 de 7/);
    assert.doesNotMatch(freeBody, /suplement|Nível/i);
  });

  it('teto de 1 por semana: rodar de novo não gera nem avisa; a regeneração nunca avisa', async () => {
    const free = addUser(false);
    addFood(free, D(1), { calories: 800, protein: 40 });
    await jobs.runWeeklyReportJob(new Date());
    assert.equal(pushes.length, 1);
    setClockSP('2026-12-28T11:00');
    await jobs.runWeeklyReportJob(new Date());
    assert.equal(db.weeklyReports.length, 1);
    assert.equal(pushes.length, 1);

    (db.weeklyReports[0] as Doc).staleAt = new Date();
    setClockSP('2026-12-28T12:00');
    await jobs.runWeeklyReportJob(new Date());
    assert.equal((db.weeklyReports[0] as Doc).staleAt, undefined, 'refeito');
    assert.equal(pushes.length, 1);
  });

  it('conta criada depois da semana não recebe relatório dela; falha de uma conta não derruba as outras', async () => {
    const fresh = addUser(true, { createdAt: new Date('2026-12-28T11:00:00Z') });
    const broken = addUser(true, { timezone: 'Fuso/Invalido' });
    const ok = addUser(false);
    addFood(ok, D(0), { calories: 500 });
    await jobs.runWeeklyReportJob(new Date());
    const owners = new Set(db.weeklyReports.map(doc => String(doc.userId)));
    assert.ok(!owners.has(String(fresh.user._id)));
    assert.ok(!owners.has(String(broken.user._id)));
    assert.ok(owners.has(String(ok.user._id)));
  });

  it(`só gera para quem teve atividade nos últimos ${WEEKLY_REPORT_ACTIVE_WITHIN_DAYS} dias (dia de atividade ou registro)`, async () => {
    const today = '2026-12-28' as LocalDate;
    const never = addUser(true);
    const stale = addUser(false);
    const byActivityDay = addUser(false);
    const byWater = addUser(true);
    const bySupplement = addUser(false);
    addActivity(stale, addDays(today, -(WEEKLY_REPORT_ACTIVE_WITHIN_DAYS + 1)));
    addActivity(byActivityDay, addDays(today, -WEEKLY_REPORT_ACTIVE_WITHIN_DAYS));
    addWater(byWater, addDays(today, -60), 500);
    addSupplementLog(bySupplement, addDays(today, -10), 'sup-x');
    await jobs.runWeeklyReportJob(new Date());
    const owners = new Set(db.weeklyReports.map(doc => String(doc.userId)));
    for (const account of [never, stale]) {
      assert.ok(!owners.has(String(account.user._id)), 'sem atividade no prazo: sem relatório');
      assert.ok(!pushes.some(push => push.to === account.user.pushToken), 'e sem notificação');
    }
    for (const account of [byActivityDay, byWater, bySupplement]) assert.ok(owners.has(String(account.user._id)));
  });

  it('nenhum log da suíte leva alimento, suplemento ou id da conta', () => {
    const text = logged.join('\n');
    assert.doesNotMatch(text, new RegExp(`${SECRET_SUPPLEMENT}|${SECRET_MEAL}`));
  });
});
