// CP-N1.4a — Ponto único de efeitos e streak pelos dias com registro
// (servidor Express real com o errorHandler; FoodLog, BlendLog, HydrationLog,
// SupplementLog, ActivityDay e User em memória; relógio simulado):
// qualquer registro conta (comida, "Pulei", blend, água, suplemento), zera
// de verdade, tolerância até as 12:00, apagar e mudar a data recalculam,
// reenvio não recalcula, leitura pelo streak efetivo, /blend-logs/today pelo
// dia gravado e nada de dado nos logs.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import express from 'express';
import mongoose from 'mongoose';

import { installNutritionFakes, type FakeDb } from './nutritionTestFakes';

// ─── XP e missões simulados (fora do escopo; antes de importar os controllers)

mock.module('./xp.service', {
  namedExports: {
    // CP-N1.4b — tirar XP (fora do escopo deste teste).
    revokeXP: async () => ({ revoked: false, amount: 0, newTotalXP: 0 }),
    awardXP: async () => ({ awarded: false, amount: 0, newTotalXP: 0, leveledUp: false, newLevel: null }),
  },
});
mock.module('./missionProgress.service', {
  namedExports: { updateMissionProgress: async () => undefined },
});

const SP = 'America/Sao_Paulo'; // UTC−3
const AKL = 'Pacific/Auckland'; // dezembro: UTC+13
const SECRET = 'Comida-Secreta-ZQX';

let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];

type DayEffects = typeof import('./dayEffects.service.js');
let onDayChanged: DayEffects['onDayChanged'];
let serializeUserProfile: typeof import('../utils/userProfile.utils.js').serializeUserProfile;
let generateAccessToken: (sub: string, email: string) => string;

interface UserFixture {
  _id: mongoose.Types.ObjectId;
  timezone: string;
  [key: string]: unknown;
}
let user: UserFixture;
let token: string;

function addUser(overrides: Partial<UserFixture> = {}): { user: UserFixture; token: string } {
  const created: UserFixture = {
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
    ...overrides,
  };
  db.users.push(created);
  return { user: created, token: generateAccessToken(String(created._id), 'cpn14a@test.blendi.local') };
}

/** Relógio: `local` é a hora de parede em São Paulo (UTC−3). */
function setClockSP(local: string): Date {
  const instant = new Date(`${local}:00-03:00`);
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: instant });
  return instant;
}

const stored = () => db.users.find(doc => String(doc._id) === String(user._id)) as Record<string, unknown>;
const activeDays = (owner = user) =>
  db.activityDays.filter(doc => String(doc.userId) === String(owner._id)).map(doc => doc.localDate).sort();

before(async () => {
  db = installNutritionFakes();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  const { configureLogger } = await import('../utils/logger.js');
  configureLogger({ minLevel: 'debug' });
  ({ generateAccessToken } = await import('./auth.service.js'));
  ({ onDayChanged } = await import('./dayEffects.service.js'));
  ({ serializeUserProfile } = await import('../utils/userProfile.utils.js'));
  const { blendLogsRouter } = await import('../routes/blendLogs.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { hydrationLogsRouter } = await import('../routes/hydrationLogs.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/blend-logs', blendLogsRouter);
  app.use('/food-logs', foodLogsRouter);
  app.use('/hydration-logs', hydrationLogsRouter);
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
  setClockSP('2026-12-08T15:00');
  db.reset();
  logged.length = 0;
  ({ user, token } = addUser());
});

afterEach(() => {
  mock.timers.reset();
});

interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; data?: Record<string, unknown> } | null;
}

async function call(
  path: string,
  init: { method?: string; body?: unknown; auth?: string } = {}
): Promise<ApiResult> {
  const headers: Record<string, string> = { Authorization: `Bearer ${init.auth ?? token}` };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const ITEM = { name: SECRET, calories: 130, protein: 2.7, carbs: 28, fat: 0.3 };

async function postFood(localDate: string, auth?: string) {
  const result = await call('/food-logs', {
    method: 'POST',
    body: { localDate, mealSlot: 'lunch', clientRequestId: randomUUID(), items: [ITEM] },
    auth,
  });
  assert.ok(result.status === 201 || result.status === 200, JSON.stringify(result.body));
  return result;
}

const foodLogId = (result: ApiResult) => (result.body?.data?.foodLog as { id: string }).id;

/** Registro gravado direto no banco (origens que o app ainda não cria, ex. "Pulei"). */
function insertFood(localDate: string, overrides: Record<string, unknown> = {}) {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId: user._id,
    localDate,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ _id: new mongoose.Types.ObjectId(), ...ITEM }],
    totals: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
    clientRequestId: randomUUID(),
    streakEligible: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.foodLogs.push(doc);
  return doc;
}

// CP-N1.4b: o resultado também leva `goals` (XP das metas); aqui só o streak.
const recompute = async (localDates: string[]) => {
  const { currentStreak, longestStreak } = await onDayChanged({
    userId: user._id,
    timeZone: user.timezone,
    localDates,
    now: new Date(),
  });
  return { currentStreak, longestStreak };
};

describe('CP-N1.4a — streak pelos dias com registro', () => {
  it('registro hoje → 1 (e o dia vira ActivityDay)', async () => {
    await postFood('2026-12-08');
    assert.equal(stored().currentStreak, 1);
    assert.equal(stored().longestStreak, 1);
    assert.equal(stored().lastStreakDate, '2026-12-08');
    assert.deepEqual(activeDays(), ['2026-12-08']);
    assert.equal(db.foodLogs[0]?.streakEligible, true);
  });

  it('ontem + hoje → 2', async () => {
    setClockSP('2026-12-07T20:00');
    await postFood('2026-12-07');
    setClockSP('2026-12-08T09:00');
    await postFood('2026-12-08');
    assert.equal(stored().currentStreak, 2);
    assert.equal(stored().longestStreak, 2);
  });

  it('pular um dia → 1 no registro novo; 0 na leitura sem registro (zera de verdade)', async () => {
    setClockSP('2026-12-05T20:00');
    await postFood('2026-12-05');
    setClockSP('2026-12-06T20:00');
    await postFood('2026-12-06');
    assert.equal(stored().currentStreak, 2);

    // 07 sem registro. Leitura no dia 08: o gravado (2) é de anteontem → 0.
    setClockSP('2026-12-08T09:00');
    assert.equal(serializeUserProfile(stored() as never).currentStreak, 0);
    assert.equal(serializeUserProfile(stored() as never).streakDays, 0);

    await postFood('2026-12-08');
    assert.equal(stored().currentStreak, 1);
    assert.equal(stored().longestStreak, 2);
  });

  it('ontem às 11:59 do dia seguinte → conta', async () => {
    setClockSP('2026-12-08T11:59');
    await postFood('2026-12-07');
    assert.equal(db.foodLogs[0]?.streakEligible, true);
    assert.deepEqual(activeDays(), ['2026-12-07']);
    assert.equal(stored().currentStreak, 1);
    assert.equal(stored().lastStreakDate, '2026-12-07');
  });

  it('ontem às 12:00 → não conta (mas entra no diário)', async () => {
    setClockSP('2026-12-08T12:00');
    await postFood('2026-12-07');
    assert.equal(db.foodLogs.length, 1);
    assert.equal(db.foodLogs[0]?.streakEligible, false);
    assert.deepEqual(activeDays(), []);
    assert.equal(stored().currentStreak, 0);
  });

  it('dia de 30 dias atrás → não conta (entra no diário)', async () => {
    await postFood('2026-11-08');
    assert.equal(db.foodLogs.length, 1);
    assert.deepEqual(activeDays(), []);
    assert.equal(stored().currentStreak, 0);
  });

  it('"Pulei" (status skipped) conta', async () => {
    insertFood('2026-12-08', { status: 'skipped', source: 'manual' });
    const result = await recompute(['2026-12-08']);
    assert.deepEqual(result, { currentStreak: 1, longestStreak: 1 });
    assert.deepEqual(activeDays(), ['2026-12-08']);
  });

  it('só água conta (POST /hydration-logs); CP-N2.3: o reenvio recalcula de novo e o streak não muda', async () => {
    const body = { amountMl: 250, clientRequestId: randomUUID(), localDate: '2026-12-08' };
    const first = await call('/hydration-logs', { method: 'POST', body });
    assert.equal(first.status, 201);
    assert.equal(stored().currentStreak, 1);
    assert.equal(db.hydrationLogs[0]?.streakEligible, true);
    const updatesAfterFirst = db.calls.streakUpdates;
    const revisionAfterFirst = stored().streakRevision;

    const again = await call('/hydration-logs', { method: 'POST', body });
    assert.equal(again.status, 200);
    // Passou de novo pelo ponto único (acerta o dia se a 1ª vez tivesse caído
    // no meio), e o resultado é o mesmo: idempotente.
    assert.equal(db.calls.streakUpdates, updatesAfterFirst + 1);
    assert.equal(stored().streakRevision, Number(revisionAfterFirst) + 1);
    assert.equal(stored().currentStreak, 1);
    assert.equal(db.hydrationLogs.length, 1);
  });

  it('água de ontem depois das 12:00 → não conta', async () => {
    const result = await call('/hydration-logs', {
      method: 'POST',
      body: { amountMl: 250, clientRequestId: randomUUID(), localDate: '2026-12-07' },
    });
    assert.equal(result.status, 201);
    assert.equal(db.hydrationLogs[0]?.streakEligible, false);
    assert.deepEqual(activeDays(), []);
  });

  it('só suplemento conta', async () => {
    db.supplementLogs.push({
      _id: new mongoose.Types.ObjectId(),
      userId: user._id,
      supplementId: 'creatina',
      supplementName: 'Creatina',
      logDate: '2026-12-08',
      consumedCount: 1,
      streakEligible: true,
      createdAt: new Date(),
    });
    assert.deepEqual(await recompute(['2026-12-08']), { currentStreak: 1, longestStreak: 1 });
  });

  it('registro marcado como NÃO elegível não cria o dia; registro antigo sem o campo conta', async () => {
    insertFood('2026-12-08', { streakEligible: false });
    await recompute(['2026-12-08']);
    assert.deepEqual(activeDays(), []);

    const legacy = insertFood('2026-12-08');
    delete (legacy as Record<string, unknown>).streakEligible;
    await recompute(['2026-12-08']);
    assert.deepEqual(activeDays(), ['2026-12-08']);
  });

  it('CP-N1.5: blend sem localDate (dado de teste antigo) não deixa o dia ativo', async () => {
    db.blendLogs.push({
      _id: new mongoose.Types.ObjectId(),
      userId: user._id,
      recipeName: SECRET,
      protein: 30,
      carbs: 40,
      fat: 8,
      calories: 350,
      createdAt: new Date('2026-12-08T02:30:00Z'), // 07/12 23:30 em SP
    });
    await recompute(['2026-12-07', '2026-12-08']);
    assert.deepEqual(activeDays(), []);
  });

  it('dois recálculos ao mesmo tempo (fila offline: ontem e hoje) → o mais velho não sobrescreve o mais novo', async () => {
    const { ActivityDayModel } = await import('../models/ActivityDay.js');
    insertFood('2026-12-07');
    insertFood('2026-12-08');

    // O 1º recálculo lê os dias ANTES do 2º criar o dia 08, mas só termina
    // depois que o 2º gravou.
    const originalFind = ActivityDayModel.find.bind(ActivityDayModel) as (filter: unknown) => {
      sort(spec: unknown): unknown;
      limit(count: number): unknown;
      lean(): Promise<unknown>;
    };
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let snapshotTaken!: () => void;
    const taken = new Promise<void>(resolve => { snapshotTaken = resolve; });
    let held = false;
    const spy = mock.method(ActivityDayModel, 'find', (filter: unknown) => {
      const inner = originalFind(filter);
      if (held) return inner;
      held = true;
      const query = {
        sort(spec: unknown) { inner.sort(spec); return query; },
        limit(count: number) { inner.limit(count); return query; },
        select() { return query; },
        async lean() {
          const snapshot = await inner.lean();
          snapshotTaken();
          await gate;
          return snapshot;
        },
      };
      return query;
    });
    try {
      const older = recompute(['2026-12-07']);
      await taken;
      const newer = await recompute(['2026-12-08']);
      assert.equal(newer.currentStreak, 2);
      release();
      await older;
    } finally {
      spy.mock.restore();
    }
    assert.equal(stored().currentStreak, 2);
    assert.equal(stored().lastStreakDate, '2026-12-08');
    assert.equal(stored().longestStreak, 2);
  });

  it('streak longo lido em lotes (90 dias seguidos)', async () => {
    for (let index = 0; index < 90; index += 1) {
      const date = new Date(Date.UTC(2026, 11, 8 - index)).toISOString().slice(0, 10);
      db.activityDays.push({ _id: new mongoose.Types.ObjectId(), userId: user._id, localDate: date });
    }
    // Um dia solto antes do buraco não muda nada.
    db.activityDays.push({ _id: new mongoose.Types.ObjectId(), userId: user._id, localDate: '2026-01-01' });
    insertFood('2026-12-08');
    assert.equal((await recompute(['2026-12-08'])).currentStreak, 90);
  });
});

describe('CP-N1.4a — apagar e mudar a data recalculam', () => {
  async function threeDays() {
    setClockSP('2026-12-06T20:00');
    const first = await postFood('2026-12-06');
    setClockSP('2026-12-07T20:00');
    const middle = await postFood('2026-12-07');
    setClockSP('2026-12-08T15:00');
    const last = await postFood('2026-12-08');
    assert.equal(stored().currentStreak, 3);
    return { first, middle, last };
  }

  it('apagar o único registro de hoje → o streak volta ao de ontem', async () => {
    const { last } = await threeDays();
    const deleted = await call(`/food-logs/${foodLogId(last)}`, { method: 'DELETE' });
    assert.equal(deleted.status, 204);
    assert.equal(stored().currentStreak, 2);
    assert.equal(stored().lastStreakDate, '2026-12-07');
    assert.equal(stored().longestStreak, 3);
    assert.deepEqual(activeDays(), ['2026-12-06', '2026-12-07']);
  });

  it('apagar o registro de um dia do meio → quebra a sequência; longestStreak não diminui', async () => {
    const { middle } = await threeDays();
    await call(`/food-logs/${foodLogId(middle)}`, { method: 'DELETE' });
    assert.equal(stored().currentStreak, 1);
    assert.equal(stored().longestStreak, 3);
    assert.deepEqual(activeDays(), ['2026-12-06', '2026-12-08']);
  });

  it('apagar com outro registro no mesmo dia → o dia continua ativo', async () => {
    const one = await postFood('2026-12-08');
    await postFood('2026-12-08');
    await call(`/food-logs/${foodLogId(one)}`, { method: 'DELETE' });
    assert.deepEqual(activeDays(), ['2026-12-08']);
    assert.equal(stored().currentStreak, 1);
  });

  it('PATCH de data: dia antigo e dia novo recalculados, com a elegibilidade do instante da edição', async () => {
    const created = await postFood('2026-12-08');
    assert.deepEqual(activeDays(), ['2026-12-08']);

    // 15:00: mover para ontem já não conta (passou das 12:00).
    const moved = await call(`/food-logs/${foodLogId(created)}`, { method: 'PATCH', body: { localDate: '2026-12-07' } });
    assert.equal(moved.status, 200);
    assert.equal(db.foodLogs[0]?.streakEligible, false);
    assert.deepEqual(activeDays(), []);
    assert.equal(stored().currentStreak, 0);
    assert.equal(stored().longestStreak, 1);

    // Volta para hoje → conta de novo.
    await call(`/food-logs/${foodLogId(created)}`, { method: 'PATCH', body: { localDate: '2026-12-08' } });
    assert.equal(db.foodLogs[0]?.streakEligible, true);
    assert.deepEqual(activeDays(), ['2026-12-08']);
    assert.equal(stored().currentStreak, 1);
  });

  it('PATCH de data antes das 12:00 para ontem → continua contando', async () => {
    setClockSP('2026-12-08T10:00');
    const created = await postFood('2026-12-08');
    await call(`/food-logs/${foodLogId(created)}`, { method: 'PATCH', body: { localDate: '2026-12-07' } });
    assert.equal(db.foodLogs[0]?.streakEligible, true);
    assert.deepEqual(activeDays(), ['2026-12-07']);
    assert.equal(stored().currentStreak, 1);
  });

  it('CP-N2.3: reenvio do POST /food-logs recalcula de novo (idempotente) e conserta um dia que ficou sem recálculo', async () => {
    const body = { localDate: '2026-12-08', mealSlot: 'lunch', clientRequestId: randomUUID(), items: [ITEM] };
    await call('/food-logs', { method: 'POST', body });
    const streak = stored().currentStreak;
    const revision = stored().streakRevision;
    const again = await call('/food-logs', { method: 'POST', body });
    assert.equal(again.status, 200);
    assert.equal(stored().streakRevision, Number(revision) + 1);
    assert.equal(stored().currentStreak, streak);

    // A 1ª vez gravou e caiu antes de recalcular (simulado: o dia ativo some).
    db.activityDays.length = 0;
    const repaired = await call('/food-logs', { method: 'POST', body });
    assert.equal(repaired.status, 200);
    assert.equal(stored().currentStreak, streak);
    assert.ok(db.activityDays.length > 0, 'o reenvio refez o dia ativo');
  });
});

describe('CP-N1.4a — blend', () => {
  const BLEND = { recipeName: SECRET, protein: 31, carbs: 45, fat: 9, calories: 387, blendiModel: 'ProPlus', durationSeconds: 60 };

  it('criação: resposta com o streak novo, no mesmo formato; CP-N2.3: reenvio 200 recalcula de novo com o mesmo resultado', async () => {
    setClockSP('2026-12-07T20:00');
    await postFood('2026-12-07');
    setClockSP('2026-12-08T15:00');

    const body = { ...BLEND, clientRequestId: randomUUID(), localDate: '2026-12-08', portionFraction: 1 };
    const created = await call('/blend-logs', { method: 'POST', body });
    assert.equal(created.status, 201);
    const data = created.body?.data as Record<string, unknown>;
    assert.deepEqual(Object.keys(data).sort(), [
      'blendCount', 'currentStreak', 'leveledUp', 'log', 'longestStreak', 'newLevel', 'totalBlends', 'xpAwarded',
    ]);
    assert.equal(data.currentStreak, 2);
    assert.equal(data.longestStreak, 2);
    const blendFoodLog = db.foodLogs.find(doc => doc.source === 'blend');
    assert.equal(blendFoodLog?.streakEligible, true);

    const revision = stored().streakRevision;
    const updates = db.calls.streakUpdates;
    const replay = await call('/blend-logs', { method: 'POST', body });
    assert.equal(replay.status, 200);
    assert.equal(stored().streakRevision, Number(revision) + 1);
    assert.equal(db.calls.streakUpdates, updates + 1);
    assert.equal((replay.body?.data as Record<string, unknown>).currentStreak, 2);
    assert.equal((replay.body?.data as Record<string, unknown>).xpAwarded, 0);
    assert.equal(db.blendLogs.length, 1);
  });

  it('reenvio com o streak gravado velho responde o efetivo (0)', async () => {
    const body = { ...BLEND, clientRequestId: randomUUID(), localDate: '2026-12-08', portionFraction: 1 };
    await call('/blend-logs', { method: 'POST', body });
    setClockSP('2026-12-11T09:00');
    token = generateAccessToken(String(user._id), 'cpn14a@test.blendi.local');
    const replay = await call('/blend-logs', { method: 'POST', body });
    assert.equal(replay.status, 200);
    assert.equal((replay.body?.data as Record<string, unknown>).currentStreak, 0);
  });

  it('blend de ontem que passou pela fila e chegou depois das 12:00 → no diário, sem streak', async () => {
    const body = { ...BLEND, clientRequestId: randomUUID(), localDate: '2026-12-07', portionFraction: 1 };
    const created = await call('/blend-logs', { method: 'POST', body });
    assert.equal(created.status, 201);
    assert.equal(db.foodLogs[0]?.streakEligible, false);
    assert.equal((created.body?.data as Record<string, unknown>).currentStreak, 0);
  });

  it('DELETE /blend-logs/:id recalcula (era o único registro de hoje)', async () => {
    const body = { ...BLEND, clientRequestId: randomUUID(), localDate: '2026-12-08', portionFraction: 1 };
    const created = await call('/blend-logs', { method: 'POST', body });
    assert.equal(stored().currentStreak, 1);
    const id = ((created.body?.data as Record<string, unknown>).log as { id: string }).id;
    assert.equal((await call(`/blend-logs/${id}`, { method: 'DELETE' })).status, 204);
    assert.equal(stored().currentStreak, 0);
    assert.equal(stored().longestStreak, 1);
    assert.deepEqual(activeDays(), []);
  });

  it('conciliação: elegível pelo instante do BLEND, não pela hora do job', async () => {
    const { ensureFoodLogForBlend } = await import('./blendFoodLog.service.js');
    const blend = {
      _id: new mongoose.Types.ObjectId(),
      userId: user._id,
      recipeName: SECRET,
      protein: 30,
      carbs: 40,
      fat: 8,
      calories: 350,
      localDate: '2026-12-07',
      createdAt: new Date('2026-12-07T23:00:00Z'), // 07/12 20:00 em SP
    };
    db.blendLogs.push(blend);
    // Job rodando 08/12 15:00 (depois das 12:00).
    const outcome = await ensureFoodLogForBlend(blend as never, stored() as never, new Date());
    assert.equal(outcome.created, true);
    assert.equal(db.foodLogs[0]?.streakEligible, true);
    assert.deepEqual(activeDays(), ['2026-12-07']);
    assert.equal(stored().currentStreak, 1);
  });
});

describe('CP-N1.4a — /blend-logs/today pelo dia gravado', () => {
  function insertBlend(owner: UserFixture, fields: Record<string, unknown>) {
    db.blendLogs.push({
      _id: new mongoose.Types.ObjectId(),
      userId: owner._id,
      recipeName: 'x',
      protein: 1,
      carbs: 1,
      fat: 1,
      calories: 10,
      blendiModel: 'Lite',
      durationSeconds: 30,
      ...fields,
    });
  }

  it('SP: entra o blend de hoje (mesmo criado ontem pela fila); CP-N1.5: o sem localDate não entra', async () => {
    insertBlend(user, { localDate: '2026-12-08', createdAt: new Date('2026-12-08T02:00:00Z'), calories: 100 }); // criado 07/12 23:00
    insertBlend(user, { localDate: '2026-12-07', createdAt: new Date('2026-12-08T13:00:00Z'), calories: 200 }); // dia de ontem
    insertBlend(user, { createdAt: new Date('2026-12-08T12:00:00Z'), calories: 400 }); // sem localDate, hoje 09:00
    insertBlend(user, { createdAt: new Date('2026-12-08T02:00:00Z'), calories: 800 }); // sem localDate, ontem 23:00
    const result = await call('/blend-logs/today');
    assert.equal(result.status, 200);
    assert.equal(result.body?.data?.blendCount, 1);
    assert.equal(result.body?.data?.totalCalories, 100);
  });

  it('Auckland: o "hoje" é o da conta (08/12 15:00 em SP = 09/12 07:00 em Auckland)', async () => {
    const { user: kiwi, token: kiwiToken } = addUser({ timezone: AKL });
    insertBlend(kiwi, { localDate: '2026-12-09', createdAt: new Date('2026-12-08T17:00:00Z'), calories: 100 });
    insertBlend(kiwi, { localDate: '2026-12-08', createdAt: new Date('2026-12-08T10:00:00Z'), calories: 200 });
    insertBlend(kiwi, { createdAt: new Date('2026-12-08T11:30:00Z'), calories: 400 }); // sem localDate: não entra
    const result = await call('/blend-logs/today', { auth: kiwiToken });
    assert.equal(result.body?.data?.blendCount, 1);
    assert.equal(result.body?.data?.totalCalories, 100);
  });
});

describe('CP-N1.4a — leitura e logs', () => {
  it('conta com lastStreakDate de anteontem → o perfil mostra 0; de ontem → o gravado', () => {
    Object.assign(stored(), { currentStreak: 6, longestStreak: 9, lastStreakDate: '2026-12-06' });
    assert.equal(serializeUserProfile(stored() as never).currentStreak, 0);
    assert.equal(serializeUserProfile(stored() as never).longestStreak, 9);
    Object.assign(stored(), { lastStreakDate: '2026-12-07' });
    assert.equal(serializeUserProfile(stored() as never).currentStreak, 6);
  });

  it('recálculo que falha não derruba o registro: 201 e só o evento, sem dado', async () => {
    const original = db.activityDays.push;
    db.activityDays.push = () => {
      throw new Error(`falha forçada ${SECRET} 2026-12-08`);
    };
    try {
      const result = await postFood('2026-12-08');
      assert.equal(result.status, 201);
    } finally {
      db.activityDays.push = original;
    }
    const line = logged.find(entry => entry.includes('background/task-failed'));
    assert.ok(line, 'deveria logar o evento');
    // (A data aparece no timestamp de toda linha; o que não pode sair é a
    // mensagem do erro, que carrega o dado.)
    for (const secret of [SECRET, 'falha forçada', String(user._id)]) {
      assert.equal(logged.join('\n').includes(secret), false, secret);
    }
  });
});
