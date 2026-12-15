// CP-N2.2 — Contrato: as respostas REAIS de GET /users/me e
// GET /daily-missions passam pelos schemas do shared, os mesmos que o app usa
// para conferir o cache guardado no aparelho. Mudou a resposta de um jeito
// que o app não aceita, este teste falha antes de chegar ao aparelho.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';

import { DAILY_MISSIONS_PER_DAY, dailyMissionSchema, userProfileResponseSchema } from '@blendi/shared';

import { DailyMissionModel } from '../models/DailyMission';
import { UserModel } from '../models/User';

const USER_ID = '665f1b2c3d4e5f6a7b8c9d0e';

type Doc = Record<string, unknown>;
type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

let storedUser: Doc;
let getMe: Handler;
let getDailyMissions: Handler;

/** Usuário como o `.lean()` devolve: sem os padrões do schema. */
function legacyUser(overrides: Doc = {}): Doc {
  return {
    _id: new mongoose.Types.ObjectId(USER_ID),
    email: 'user@test.local',
    name: 'User',
    blendiModel: 'Lite',
    goal: 'Wellness',
    locale: 'en',
    unitSystem: 'metric',
    timezone: 'America/Sao_Paulo',
    dailyProteinTarget: 120,
    dailyCalorieTarget: 2000,
    ...overrides,
  };
}

function fullUser(): Doc {
  return legacyUser({
    firstName: 'User',
    lastName: 'Test',
    nameNeedsConfirmation: false,
    hasProfilePhoto: true,
    profilePhotoUpdatedAt: new Date('2026-11-01T10:00:00Z'),
    blendiModel: 'ProPlus',
    blendiOwnership: 'blendi',
    otherBlenderModel: null,
    dietaryPreferences: ['vegan'],
    allergies: { common: ['milk'], custom: ['kiwi'] },
    goal: 'WeightLoss',
    weightGoal: 'lose',
    weight: 80,
    height: 175,
    targetWeight: 72,
    activityLevel: 'moderatelyActive',
    birthDate: new Date('1990-06-15T00:00:00Z'),
    biologicalSex: 'female',
    hasRealBodyProfile: true,
    dailyCarbTarget: 180,
    dailyFatTarget: 60,
    dailyHydrationTarget: 2500,
    isPro: false,
    subscriptionPlan: 'annual',
    subscriptionExpiresAt: new Date('2026-10-01T00:00:00Z'),
    scanCount: 1,
    scanResetDate: new Date('2099-01-01T00:00:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    blendCount: 12,
    totalXP: 900,
    longestStreak: 8,
    lastLevelUp: { level: 2, awardedAt: new Date('2026-11-02T00:00:00Z') },
    lastCleanedAt: new Date('2026-12-01T00:00:00Z'),
  });
}

function query(value: () => unknown) {
  const chain = { select: () => chain, lean: async () => value() };
  return chain;
}

/** Chama o controller e devolve o corpo como o app recebe (JSON de verdade). */
async function call(handler: Handler): Promise<{ status: number; body: { success: boolean; data: Doc } }> {
  let status = 0;
  let body: unknown;
  const res = {
    status(code: number) { status = code; return res; },
    json(payload: unknown) { body = JSON.parse(JSON.stringify(payload)); return res; },
    setHeader() { return res; },
  };
  await handler(
    { user: { sub: USER_ID }, headers: {}, query: {}, params: {} } as unknown as Request,
    res as unknown as Response,
    (err?: unknown) => { if (err) throw err; }
  );
  return { status, body: body as { success: boolean; data: Doc } };
}

before(async () => {
  mock.method(UserModel, 'findById', () => query(() => storedUser));
  mock.method(DailyMissionModel, 'findOne', async () =>
    new DailyMissionModel({
      userId: new mongoose.Types.ObjectId(USER_ID),
      missionDate: '2026-12-14',
      missions: Array.from({ length: DAILY_MISSIONS_PER_DAY }, (_, index) => ({
        missionId: `mission-${index}`,
        type: `type-${index}`,
        titleKey: `missions.m${index}.title`,
        descriptionKey: `missions.m${index}.description`,
        requirement: 1,
        progress: index === 0 ? 1 : 0,
        completed: index === 0,
        xpReward: 20,
      })),
      createdAt: new Date('2026-12-14T12:00:00Z'),
    })
  );
  getMe = (await import('./user.controller.js')).getMe as Handler;
  getDailyMissions = (await import('./dailyMission.controller.js')).getDailyMissions as Handler;
});

after(() => mock.restoreAll());

beforeEach(() => {
  storedUser = fullUser();
});

describe('CP-N2.2 — contrato de GET /users/me', () => {
  it('conta completa', async () => {
    const { status, body } = await call(getMe);
    assert.equal(status, 200);
    assert.equal(body.success, true);
    const parsed = userProfileResponseSchema.safeParse(body.data);
    assert.deepEqual(parsed.error?.issues ?? [], []);
    // Todo campo que a API devolve está descrito no schema (nada some calado).
    assert.deepEqual(
      Object.keys(body.data.user as Doc).sort(),
      Object.keys(parsed.data?.user ?? {}).sort()
    );
  });

  it('conta antiga, sem os campos que vieram depois', async () => {
    storedUser = legacyUser();
    const { body } = await call(getMe);
    assert.deepEqual(userProfileResponseSchema.safeParse(body.data).error?.issues ?? [], []);
  });

  it('conta com outro liquidificador e sem objetivo de peso', async () => {
    storedUser = legacyUser({ blendiOwnership: 'other', otherBlenderModel: 'Ninja', weightGoal: undefined });
    const { body } = await call(getMe);
    assert.deepEqual(userProfileResponseSchema.safeParse(body.data).error?.issues ?? [], []);
  });

  it('CP-N2.2a: conta com o BLENDi Burst', async () => {
    storedUser = legacyUser({ blendiModel: 'Burst', blendiOwnership: 'blendi' });
    const { body } = await call(getMe);
    const parsed = userProfileResponseSchema.safeParse(body.data);
    assert.deepEqual(parsed.error?.issues ?? [], []);
    assert.equal(parsed.data?.user.blendiModel, 'Burst');
  });
});

describe('CP-N2.2 — contrato de GET /daily-missions', () => {
  it('a resposta real passa pelo schema', async () => {
    const { status, body } = await call(getDailyMissions);
    assert.equal(status, 200);
    const parsed = dailyMissionSchema.safeParse(body.data.dailyMission);
    assert.deepEqual(parsed.error?.issues ?? [], []);
    assert.equal(parsed.data?.missions.length, DAILY_MISSIONS_PER_DAY);
    assert.equal(parsed.data?.completedCount, 1);
  });
});
