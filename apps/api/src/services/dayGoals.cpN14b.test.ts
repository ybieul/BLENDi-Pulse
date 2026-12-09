// CP-N1.4b — XP e missões a partir do diário (servidor Express real com o
// errorHandler; FoodLog, BlendLog, HydrationLog, SupplementLog, DailyTarget,
// ActivityDay, XPLog, DailyMission e User em memória; xp.service REAL;
// missões simuladas — a lógica de conclusão/bônus é a de sempre; relógio
// simulado em São Paulo):
// metas pelo dia inteiro só com registros elegíveis, XP de meta e de blend
// que dão e tiram, missão de meta que não volta atrás, completedAt com limite
// de 36 h, reenvio sem XP, formatos de resposta iguais e nada de dado nos logs.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import { LEVEL_THRESHOLDS, calculateLevel } from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { SupplementLogModel } from '../models/SupplementLog';
import { XPLogModel } from '../models/XPLog';
import { installNutritionFakes, type FakeDb } from './nutritionTestFakes';

// ─── Missões e push simulados (antes de importar os controllers) ─────────────

const missionCalls: string[] = [];
let db: FakeDb;

mock.module('./missionProgress.service', {
  namedExports: {
    // Como a de verdade com requirement 1: conclui a missão do dia, uma vez.
    updateMissionProgress: async (userId: string, missionType: string) => {
      missionCalls.push(missionType);
      const doc = db.dailyMissions.find(item => String(item.userId) === userId);
      const mission = (doc?.missions as Array<{ type: string; completed: boolean }> | undefined)?.find(
        item => item.type === missionType
      );
      if (mission) mission.completed = true;
    },
  },
});
const pushes: unknown[] = [];
mock.module('./pushNotification.service', {
  namedExports: {
    sendNotificationBatch: async (messages: unknown[]) => {
      pushes.push(...messages);
      return { invalidTokens: [] };
    },
    cleanInvalidTokens: async () => undefined,
  },
});

const SP = 'America/Sao_Paulo'; // UTC−3
const SECRET = 'Comida-Secreta-QWZ';
const TODAY = '2026-12-08';
const YESTERDAY = '2026-12-07';

let server: Server;
let baseUrl: string;
const logged: string[] = [];
let generateAccessToken: (sub: string, email: string) => string;

type Doc = Record<string, unknown>;
interface UserFixture {
  _id: mongoose.Types.ObjectId;
  timezone: string;
  [key: string]: unknown;
}
let user: UserFixture;
let token: string;

const STACK = [
  { supplementId: 'sup-a', name: 'Creatina', dosage: '1', timing: 'morning', isActive: true, order: 0 },
  { supplementId: 'sup-b', name: 'Ômega', dosage: '2', dailyTargetCount: 2, timing: 'night', isActive: true, order: 1 },
  { supplementId: 'sup-c', name: 'Inativo', dosage: '1', timing: 'night', isActive: false, order: 2 },
];

function addUser(overrides: Partial<UserFixture> = {}): void {
  user = {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    blendCount: 0,
    currentStreak: 0,
    longestStreak: 0,
    totalXP: 0,
    supplementStack: STACK.map(item => ({ ...item })),
    ...overrides,
  };
  db.users.push(user);
  token = generateAccessToken(String(user._id), 'cpn14b@test.blendi.local');
  // Missões de hoje com as quatro de meta (a seleção real é de 3; aqui tanto faz).
  db.dailyMissions.push({
    _id: new mongoose.Types.ObjectId(),
    userId: user._id,
    missionDate: TODAY,
    missions: ['hitProteinGoal', 'hitCalorieGoal', 'hitHydrationGoal', 'completeSuppStack', 'makeBlend'].map(type => ({
      type,
      completed: false,
    })),
  });
}

/** Relógio: `local` é a hora de parede em São Paulo (UTC−3). */
function setClockSP(local: string): Date {
  const instant = new Date(`${local}:00-03:00`);
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: instant });
  return instant;
}

const stored = () => db.users.find(doc => String(doc._id) === String(user._id)) as Doc;
const totalXP = () => Number(stored().totalXP ?? 0);
const xpKeys = () => db.xpLogs.map(log => `${String(log.xpType)}@${String(log.logDate)}`).sort();
const mission = (type: string) =>
  (db.dailyMissions[0]?.missions as Array<{ type: string; completed: boolean }>).find(item => item.type === type);

// ─── SupplementLog com documento do Mongoose (save/deleteOne) ────────────────

function installSupplementDocs(): void {
  const asDocument = (row: Doc) => {
    const doc: Doc = {
      ...row,
      async save() {
        for (const [key, value] of Object.entries(doc)) if (typeof value !== 'function') row[key] = value;
      },
      async deleteOne() {
        const index = db.supplementLogs.indexOf(row);
        if (index !== -1) db.supplementLogs.splice(index, 1);
      },
      toObject: () => ({ ...row }),
    };
    return doc;
  };
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  mock.method(SupplementLogModel, 'findOne', async (filter: Doc) => {
    const row = db.supplementLogs.find(
      item => same(item.userId, filter.userId) && item.supplementId === filter.supplementId && item.logDate === filter.logDate
    );
    return row ? asDocument(row) : null;
  });
  mock.method(SupplementLogModel, 'create', async (input: Doc) => {
    if (
      db.supplementLogs.some(
        item => same(item.userId, input.userId) && item.supplementId === input.supplementId && item.logDate === input.logDate
      )
    ) {
      throw Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
    }
    const row: Doc = { _id: new mongoose.Types.ObjectId(), ...input, createdAt: new Date() };
    db.supplementLogs.push(row);
    return asDocument(row);
  });
}

// ─── Servidor ────────────────────────────────────────────────────────────────

before(async () => {
  db = installNutritionFakes();
  installSupplementDocs();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  const { configureLogger } = await import('../utils/logger.js');
  configureLogger({ minLevel: 'debug' });
  ({ generateAccessToken } = await import('./auth.service.js'));
  const { blendLogsRouter } = await import('../routes/blendLogs.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { hydrationLogsRouter } = await import('../routes/hydrationLogs.js');
  const { supplementStackRouter } = await import('../routes/supplementStack.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/blend-logs', blendLogsRouter);
  app.use('/food-logs', foodLogsRouter);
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

beforeEach(() => {
  setClockSP(`${TODAY}T15:00`);
  db.reset();
  logged.length = 0;
  missionCalls.length = 0;
  pushes.length = 0;
  addUser();
});

afterEach(() => {
  mock.timers.reset();
});

interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; data?: Record<string, unknown> } | null;
}

async function call(path: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function postFood(localDate: string, macros: { protein?: number; calories?: number }, extra: Doc = {}) {
  const result = await call('/food-logs', {
    method: 'POST',
    body: {
      localDate,
      mealSlot: 'lunch',
      clientRequestId: randomUUID(),
      items: [{ name: SECRET, calories: macros.calories ?? 100, protein: macros.protein ?? 0, carbs: 0, fat: 0 }],
      ...extra,
    },
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return (result.body?.data?.foodLog as { id: string }).id;
}

const BLEND = { recipeName: SECRET, protein: 160, carbs: 40, fat: 10, calories: 900, blendiModel: 'Lite', durationSeconds: 60 };

async function postBlend(body: Doc = {}) {
  return call('/blend-logs', {
    method: 'POST',
    body: { ...BLEND, clientRequestId: randomUUID(), localDate: TODAY, mealSlot: 'lunch', ...body },
  });
}

async function postWater(amountMl: number, extra: Doc = {}) {
  return call('/hydration-logs', { method: 'POST', body: { amountMl, clientRequestId: randomUUID(), localDate: TODAY, ...extra } });
}

// ─── Metas pelo dia inteiro ──────────────────────────────────────────────────

describe('CP-N1.4b — metas do dia pelo diário inteiro', () => {
  it('meta de proteína batida só com comida manual (sem blend) → XP e missão', async () => {
    await postFood(TODAY, { protein: 100 });
    assert.deepEqual(xpKeys(), []);
    await postFood(TODAY, { protein: 60 });
    assert.deepEqual(xpKeys(), [`proteinGoal@${TODAY}`]);
    assert.equal(totalXP(), 8);
    assert.deepEqual(missionCalls, ['hitProteinGoal']);
    assert.equal(mission('hitProteinGoal')?.completed, true);

    // Mais um registro: nada repetido (XP já dado, missão já concluída).
    await postFood(TODAY, { protein: 10 });
    assert.equal(totalXP(), 8);
    assert.deepEqual(missionCalls, ['hitProteinGoal']);
  });

  it('blend com portionFraction 0,5 que não bate a meta (a receita inteira bateria) → sem XP de meta', async () => {
    const half = await postBlend({ portionFraction: 0.5 });
    assert.equal(half.status, 201);
    assert.equal(half.body?.data?.xpAwarded, 10, 'só o XP do blend');
    assert.deepEqual(xpKeys().filter(key => !key.startsWith('blend@')), []);

    // Mesmo blend inteiro (outra conta): bate.
    addUser();
    const full = await postBlend({ portionFraction: 1 });
    assert.equal(full.body?.data?.xpAwarded, 18, 'blend 10 + proteína 8');
  });

  it('apagar o registro que fazia a meta bater → XP da meta sai; missão continua concluída; nível desce sem notificação', async () => {
    stored().totalXP = (LEVEL_THRESHOLDS[2] as number) - 5;
    stored().pushToken = 'ExponentPushToken[cpn14b]';
    const id = await postFood(TODAY, { protein: 160 });
    assert.equal(calculateLevel(totalXP()).level, 2);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pushes.length, 1, 'a subida avisa uma vez');
    assert.equal(mission('hitProteinGoal')?.completed, true);

    const removed = await call(`/food-logs/${id}`, { method: 'DELETE' });
    assert.equal(removed.status, 204);
    assert.deepEqual(xpKeys(), []);
    assert.equal(calculateLevel(totalXP()).level, 1, 'o nível desce');
    assert.equal(mission('hitProteinGoal')?.completed, true, 'missão não volta atrás');
    assert.deepEqual(missionCalls, ['hitProteinGoal']);

    // Subir de novo ao nível 2 não avisa de novo.
    await postFood(TODAY, { protein: 160 });
    assert.equal(calculateLevel(totalXP()).level, 2);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pushes.length, 1);
  });

  it('calorias WeightLoss: só entre 90% e 100% com o goal DO DIA (meta gravada), e sai ao passar', async () => {
    // Perfil Muscle, mas o dia foi gravado com WeightLoss: vale o do dia.
    db.dailyTargets.push({
      userId: user._id,
      localDate: TODAY,
      calories: 2000,
      protein: 150,
      carbs: 200,
      fat: 60,
      hydrationMl: 2500,
      goal: 'WeightLoss',
      source: 'user_profile',
    });
    await postFood(TODAY, { calories: 1700 });
    assert.deepEqual(xpKeys(), [], '85%: fora da faixa');
    await postFood(TODAY, { calories: 150 });
    assert.deepEqual(xpKeys(), [`calorieGoal@${TODAY}`], '92,5%: na faixa');
    assert.deepEqual(missionCalls, ['hitCalorieGoal']);
    await postFood(TODAY, { calories: 200 });
    assert.deepEqual(xpKeys(), [], '102,5%: passou, o XP sai');
    assert.equal(totalXP(), 0);
    assert.equal(mission('hitCalorieGoal')?.completed, true, 'missão não volta atrás');
  });

  it('"Pulei" não soma na meta (mesma regra do diário)', async () => {
    const result = await call('/food-logs', {
      method: 'POST',
      body: { localDate: TODAY, mealSlot: 'lunch', clientRequestId: randomUUID(), items: [{ name: SECRET, calories: 2500, protein: 200, carbs: 0, fat: 0 }] },
    });
    assert.equal(result.status, 201);
    const row = db.foodLogs[0] as Doc;
    row.status = 'skipped';
    await postFood(TODAY, { protein: 1 });
    assert.deepEqual(xpKeys(), []);
  });
});

// ─── Elegibilidade ───────────────────────────────────────────────────────────

describe('CP-N1.4b — só registros elegíveis dão XP e missão', () => {
  it('registro atrasado (ontem depois das 12h) → sem XP nem missão', async () => {
    setClockSP(`${TODAY}T13:00`);
    await postFood(YESTERDAY, { protein: 200, calories: 2100 });
    assert.deepEqual(xpKeys(), []);
    assert.deepEqual(missionCalls, []);
    assert.equal(db.foodLogs[0]?.streakEligible, false);
  });

  it('ontem até as 12h dá XP para ONTEM, sem missão (missão é só de hoje)', async () => {
    setClockSP(`${TODAY}T10:00`);
    await postFood(YESTERDAY, { protein: 200 });
    assert.deepEqual(xpKeys(), [`proteinGoal@${YESTERDAY}`]);
    assert.deepEqual(missionCalls, []);
  });

  it('registro atrasado não tira XP; apagar o registro elegível tira (o atrasado não conta na meta)', async () => {
    setClockSP(`${TODAY}T10:00`);
    const eligibleId = await postFood(YESTERDAY, { protein: 160 });
    assert.deepEqual(xpKeys(), [`proteinGoal@${YESTERDAY}`]);

    setClockSP(`${TODAY}T13:00`);
    await postFood(YESTERDAY, { protein: 300 });
    assert.deepEqual(xpKeys(), [`proteinGoal@${YESTERDAY}`], 'o atrasado não mexe');

    await call(`/food-logs/${eligibleId}`, { method: 'DELETE' });
    assert.deepEqual(xpKeys(), [], 'sem o elegível, a meta não bate (o atrasado não soma)');
    assert.equal(totalXP(), 0);
  });

  it('WeightLoss: registro atrasado que passaria de 100% não tira o XP de calorias (decisão do Gabriel)', async () => {
    stored().goal = 'WeightLoss';
    setClockSP(`${TODAY}T10:00`);
    await postFood(YESTERDAY, { calories: 1900 });
    assert.deepEqual(xpKeys(), [`calorieGoal@${YESTERDAY}`]);
    setClockSP(`${TODAY}T13:00`);
    await postFood(YESTERDAY, { calories: 800 });
    assert.deepEqual(xpKeys(), [`calorieGoal@${YESTERDAY}`]);
  });

  it('PATCH de registro antigo não dá XP de um dia passado; PATCH de hoje dá', async () => {
    db.foodLogs.push({
      _id: new mongoose.Types.ObjectId(),
      userId: user._id,
      localDate: '2026-12-05',
      mealSlot: 'lunch',
      source: 'manual',
      status: 'eaten',
      items: [{ _id: new mongoose.Types.ObjectId(), name: SECRET, calories: 100, protein: 100, carbs: 0, fat: 0 }],
      totals: { calories: 100, protein: 100, carbs: 0, fat: 0 },
      clientRequestId: randomUUID(),
      streakEligible: true,
      createdAt: new Date('2026-12-05T15:00:00-03:00'),
      updatedAt: new Date('2026-12-05T15:00:00-03:00'),
    });
    const oldId = String(db.foodLogs[0]?._id);
    const items = [{ name: SECRET, calories: 100, protein: 200, carbs: 0, fat: 0 }];
    assert.equal((await call(`/food-logs/${oldId}`, { method: 'PATCH', body: { items } })).status, 200);
    assert.deepEqual(xpKeys(), []);

    const todayId = await postFood(TODAY, { protein: 10 });
    assert.equal((await call(`/food-logs/${todayId}`, { method: 'PATCH', body: { items } })).status, 200);
    assert.deepEqual(xpKeys(), [`proteinGoal@${TODAY}`]);
  });

  it('PATCH que tira o registro do dia da meta: o dia antigo perde o XP', async () => {
    setClockSP(`${TODAY}T10:00`);
    const id = await postFood(TODAY, { protein: 160 });
    assert.deepEqual(xpKeys(), [`proteinGoal@${TODAY}`]);
    await call(`/food-logs/${id}`, { method: 'PATCH', body: { localDate: YESTERDAY } });
    assert.deepEqual(xpKeys(), [`proteinGoal@${YESTERDAY}`], 'sai de hoje; ontem até as 12h ainda conta');
  });
});

// ─── Blend ───────────────────────────────────────────────────────────────────

describe('CP-N1.4b — XP do blend ligado ao blend', () => {
  it('blend novo e elegível: XP na chave do blend; DELETE /blend-logs tira', async () => {
    const created = await postBlend({ protein: 20, calories: 200 });
    const blendId = (created.body?.data?.log as { id: string }).id;
    assert.deepEqual(xpKeys(), [`blend@${TODAY}_blend_${blendId}`]);
    assert.equal(totalXP(), 10);
    assert.deepEqual(missionCalls, ['makeBlend']);

    assert.equal((await call(`/blend-logs/${blendId}`, { method: 'DELETE' })).status, 204);
    assert.deepEqual(xpKeys(), []);
    assert.equal(totalXP(), 0);
  });

  it('DELETE /food-logs/:id do blend também tira o XP do blend e o da meta', async () => {
    await postBlend();
    assert.equal(totalXP(), 18);
    const foodLogId = String(db.foodLogs[0]?._id);
    assert.equal((await call(`/food-logs/${foodLogId}`, { method: 'DELETE' })).status, 204);
    assert.deepEqual(xpKeys(), []);
    assert.equal(totalXP(), 0);
  });

  it('blend antigo (XP com sufixo aleatório) apagado: o XP fica', async () => {
    const legacyId = new mongoose.Types.ObjectId();
    db.blendLogs.push({ _id: legacyId, userId: user._id, ...BLEND, createdAt: new Date(`${TODAY}T09:00:00-03:00`) });
    db.xpLogs.push({ _id: new mongoose.Types.ObjectId(), userId: user._id, xpType: 'blend', logDate: `${TODAY}_lx3abc9`, amount: 10 });
    stored().totalXP = 10;
    assert.equal((await call(`/blend-logs/${String(legacyId)}`, { method: 'DELETE' })).status, 204);
    assert.deepEqual(xpKeys(), [`blend@${TODAY}_lx3abc9`]);
    assert.equal(totalXP(), 10);
  });

  it('reenvio do mesmo blend (200): nenhum XP novo, nenhuma missão', async () => {
    const clientRequestId = randomUUID();
    const first = await postBlend({ clientRequestId });
    const xpAfterFirst = totalXP();
    const again = await postBlend({ clientRequestId });
    assert.equal(again.status, 200);
    assert.equal(again.body?.data?.xpAwarded, 0);
    assert.equal(totalXP(), xpAfterFirst);
    assert.deepEqual(Object.keys(again.body?.data ?? {}).sort(), Object.keys(first.body?.data ?? {}).sort());
    assert.equal(missionCalls.filter(type => type === 'makeBlend').length, 1);
  });

  it('formato da resposta do blend igual ao de antes', async () => {
    const created = await postBlend();
    assert.deepEqual(Object.keys(created.body?.data ?? {}).sort(), [
      'blendCount', 'currentStreak', 'leveledUp', 'log', 'longestStreak', 'newLevel', 'totalBlends', 'xpAwarded',
    ]);
  });
});

// ─── completedAt ─────────────────────────────────────────────────────────────

describe('CP-N1.4b — hora do fim do blend (completedAt)', () => {
  it('feito ontem às 23:00 e enviado hoje às 13:00 → conta (streak e XP do blend)', async () => {
    setClockSP(`${TODAY}T13:00`);
    const result = await postBlend({ localDate: YESTERDAY, completedAt: `${YESTERDAY}T23:00:00-03:00`, protein: 20, calories: 200 });
    assert.equal(result.status, 201);
    const blendId = (result.body?.data?.log as { id: string }).id;
    assert.equal(db.foodLogs[0]?.streakEligible, true);
    assert.deepEqual(db.activityDays.map(day => day.localDate), [YESTERDAY]);
    assert.equal(result.body?.data?.currentStreak, 1);
    assert.deepEqual(xpKeys(), [`blend@${YESTERDAY}_blend_${blendId}`]);
    assert.equal(result.body?.data?.xpAwarded, 10);
  });

  it('sem completedAt, o mesmo blend é atrasado (nada de streak, XP nem missão)', async () => {
    setClockSP(`${TODAY}T13:00`);
    const result = await postBlend({ localDate: YESTERDAY });
    assert.equal(db.foodLogs[0]?.streakEligible, false);
    assert.equal(result.body?.data?.xpAwarded, 0);
    assert.deepEqual(xpKeys(), []);
    assert.deepEqual(missionCalls, []);
  });

  it('completedAt de 3 dias atrás → ignorado (usa agora → atrasado)', async () => {
    setClockSP(`${TODAY}T13:00`);
    const result = await postBlend({ localDate: YESTERDAY, completedAt: '2026-12-05T13:00:00-03:00' });
    assert.equal(result.status, 201);
    assert.equal(db.foodLogs[0]?.streakEligible, false);
    assert.deepEqual(xpKeys(), []);
  });

  it('completedAt no futuro além de 5 min → ignorado', async () => {
    setClockSP(`${TODAY}T13:00`);
    // "Ontem 23:00" com a data errada não pode virar hoje: o blend é de ontem.
    await postBlend({ localDate: YESTERDAY, completedAt: `${TODAY}T13:10:00-03:00` });
    assert.equal(db.foodLogs[0]?.streakEligible, false);
  });

  it('completedAt inválido → 400 de validação no campo', async () => {
    const result = await postBlend({ completedAt: 'ontem' });
    assert.equal(result.status, 400);
  });

  it('registro manual não aceita completedAt (é ignorado): retroativo continua atrasado', async () => {
    setClockSP(`${TODAY}T13:00`);
    await postFood(YESTERDAY, { protein: 200 }, { completedAt: `${YESTERDAY}T23:00:00-03:00` });
    assert.equal(db.foodLogs[0]?.streakEligible, false);
    assert.deepEqual(xpKeys(), []);
  });
});

// ─── Água e suplemento ───────────────────────────────────────────────────────

describe('CP-N1.4b — água e suplemento pelo ponto único', () => {
  it('água: meta batida dá XP e missão uma vez; resposta no mesmo formato; reenvio sem XP', async () => {
    const first = await postWater(2000);
    assert.equal(first.body?.data?.xpAwarded, 0);
    const clientRequestId = randomUUID();
    const hit = await postWater(600, { clientRequestId });
    assert.equal(hit.status, 201);
    assert.deepEqual(Object.keys(hit.body?.data ?? {}).sort(), ['goalMl', 'leveledUp', 'log', 'newLevel', 'totalMl', 'xpAwarded']);
    assert.equal(hit.body?.data?.xpAwarded, 5);
    assert.deepEqual(missionCalls, ['hitHydrationGoal']);

    const more = await postWater(300);
    assert.equal(more.body?.data?.xpAwarded, 0);
    const replay = await postWater(600, { clientRequestId });
    assert.equal(replay.status, 200);
    assert.equal(replay.body?.data?.xpAwarded, 0);
    assert.equal(totalXP(), 5);
    assert.deepEqual(missionCalls, ['hitHydrationGoal']);
  });

  it('água de ontem (antes das 12h) dá XP da meta de ONTEM; a resposta segue com o total de hoje', async () => {
    setClockSP(`${TODAY}T09:00`);
    const result = await postWater(2600, { localDate: YESTERDAY });
    assert.equal(result.body?.data?.totalMl, 0);
    assert.equal(result.body?.data?.xpAwarded, 5);
    assert.deepEqual(xpKeys(), [`hydrationGoal@${YESTERDAY}`]);
    assert.deepEqual(missionCalls, []);
  });

  it('suplementos: todos os ativos com a dose do dia → XP e missão uma vez; a 2ª dose (200) também conta; uncheck tira', async () => {
    const a = await call('/supplement-stack/sup-a/check', { method: 'POST' });
    assert.equal(a.status, 201);
    assert.deepEqual(Object.keys(a.body?.data ?? {}).sort(), ['leveledUp', 'log', 'newLevel', 'xpAwarded']);
    assert.equal(a.body?.data?.xpAwarded, 0);

    const b1 = await call('/supplement-stack/sup-b/check', { method: 'POST' });
    assert.equal(b1.body?.data?.xpAwarded, 0, 'sup-b precisa de 2 doses');

    const b2 = await call('/supplement-stack/sup-b/check', { method: 'POST' });
    assert.equal(b2.status, 200);
    assert.deepEqual(Object.keys(b2.body?.data ?? {}).sort(), ['log', 'xpAwarded']);
    assert.equal(b2.body?.data?.xpAwarded, 5, 'antes este caminho nunca dava XP');
    assert.deepEqual(xpKeys(), [`supplementGoal@${TODAY}`]);
    assert.deepEqual(missionCalls, ['completeSuppStack']);

    const extra = await call('/supplement-stack/sup-b/check', { method: 'POST' });
    assert.equal(extra.body?.data?.xpAwarded, 0);
    assert.deepEqual(missionCalls, ['completeSuppStack']);

    const undo = await call('/supplement-stack/sup-b/check', { method: 'DELETE' });
    assert.equal(undo.status, 200);
    assert.deepEqual(xpKeys(), []);
    assert.equal(mission('completeSuppStack')?.completed, true, 'missão não volta atrás');

    const redo = await call('/supplement-stack/sup-b/check', { method: 'POST' });
    assert.equal(redo.body?.data?.xpAwarded, 5);
    assert.deepEqual(missionCalls, ['completeSuppStack']);
  });
});

// ─── Logs ────────────────────────────────────────────────────────────────────

describe('CP-N1.4b — logs sem dado de registro', () => {
  it('falha nas metas: o registro grava (201), o streak responde e o log não leva dado', async () => {
    const original = XPLogModel.find;
    (XPLogModel as unknown as { find: () => never }).find = () => {
      throw new Error(`${SECRET} ${TODAY}`);
    };
    try {
      const result = await postBlend();
      assert.equal(result.status, 201);
      assert.equal(result.body?.data?.currentStreak, 1);
      assert.equal(result.body?.data?.xpAwarded, 10, 'o XP do blend não depende das metas');
    } finally {
      (XPLogModel as unknown as { find: typeof original }).find = original;
    }
    // O carimbo de hora do logger leva a data do relógio: fora da conta.
    const text = logged.join('\n').replace(/"timestamp":"[^"]*"/g, '');
    assert.match(text, /background\/task-failed/);
    assert.ok(!text.includes(SECRET), text);
    assert.ok(!text.includes(TODAY), text);
    assert.ok(!text.includes(String(user._id)), text);
  });

  it('fluxo normal não loga alimento, dia, id nem quantidade', async () => {
    await postFood(TODAY, { protein: 160 });
    await postBlend();
    await postWater(2600);
    const text = logged.join('\n').replace(/"timestamp":"[^"]*"/g, '');
    for (const forbidden of [SECRET, TODAY, String(user._id), '2600']) assert.ok(!text.includes(forbidden), forbidden);
  });
});
