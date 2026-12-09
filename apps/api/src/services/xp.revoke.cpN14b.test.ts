// CP-N1.4b — Tirar XP (revokeXP) e chave explícita no awardXP (XPLog e User
// em memória; push simulado). Tirar devolve o total certo, tirar duas vezes
// não tira em dobro, o total nunca fica negativo, o nível desce sem
// notificação e subir de novo a um nível já avisado não avisa de novo (nem
// push, nem leveledUp na resposta).
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

import { LEVEL_THRESHOLDS, calculateLevel } from '@blendi/shared';
import mongoose from 'mongoose';

import { installNutritionFakes, type FakeDb } from './nutritionTestFakes';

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

const SP = 'America/Sao_Paulo';
const LEVEL_2 = LEVEL_THRESHOLDS[2] as number; // 100 XP

let db: FakeDb;
let awardXP: typeof import('./xp.service.js').awardXP;
let revokeXP: typeof import('./xp.service.js').revokeXP;
let userId: string;

const stored = () => db.users.find(doc => String(doc._id) === userId) as Record<string, unknown>;

before(async () => {
  db = installNutritionFakes();
  ({ awardXP, revokeXP } = await import('./xp.service.js'));
});

beforeEach(() => {
  db.reset();
  pushes.length = 0;
  const _id = new mongoose.Types.ObjectId();
  userId = String(_id);
  db.users.push({ _id, timezone: SP, totalXP: 0, pushToken: 'ExponentPushToken[cpn14b]', locale: 'pt-BR' });
});

describe('CP-N1.4b — revokeXP', () => {
  it('tira o amount gravado no XPLog e devolve o total certo', async () => {
    await awardXP(userId, 'proteinGoal', SP, undefined, { logDate: '2026-12-08' });
    await awardXP(userId, 'calorieGoal', SP, undefined, { logDate: '2026-12-08' });
    assert.equal(stored().totalXP, 13);

    const result = await revokeXP(userId, 'proteinGoal', '2026-12-08');
    assert.deepEqual(result, { revoked: true, amount: 8, newTotalXP: 5 });
    assert.equal(stored().totalXP, 5);
    assert.deepEqual(db.xpLogs.map(log => log.xpType), ['calorieGoal']);
  });

  it('tirar duas vezes (ou ao mesmo tempo) não tira em dobro', async () => {
    await awardXP(userId, 'hydrationGoal', SP, undefined, { logDate: '2026-12-08' });
    await awardXP(userId, 'proteinGoal', SP, undefined, { logDate: '2026-12-08' });
    const [a, b] = await Promise.all([
      revokeXP(userId, 'hydrationGoal', '2026-12-08'),
      revokeXP(userId, 'hydrationGoal', '2026-12-08'),
    ]);
    assert.deepEqual([a.amount, b.amount].sort(), [0, 5]);
    const again = await revokeXP(userId, 'hydrationGoal', '2026-12-08');
    assert.deepEqual(again, { revoked: false, amount: 0, newTotalXP: 8 });
    assert.equal(stored().totalXP, 8);
  });

  it('sem XPLog (nunca dado, outra chave, expirado): não faz nada', async () => {
    await awardXP(userId, 'proteinGoal', SP, undefined, { logDate: '2026-12-07' });
    const result = await revokeXP(userId, 'proteinGoal', '2026-12-08');
    assert.equal(result.revoked, false);
    assert.equal(stored().totalXP, 8);
  });

  it('o total nunca fica negativo (conta com totalXP menor que o XPLog)', async () => {
    await awardXP(userId, 'proteinGoal', SP, undefined, { logDate: '2026-12-08' });
    stored().totalXP = 3; // ajuste manual/dado antigo
    const result = await revokeXP(userId, 'proteinGoal', '2026-12-08');
    assert.equal(result.newTotalXP, 0);
    assert.equal(stored().totalXP, 0);
  });

  it('o nível desce sem notificação; subir de novo ao mesmo nível não avisa de novo', async () => {
    stored().totalXP = LEVEL_2 - 5;
    const up = await awardXP(userId, 'proteinGoal', SP, undefined, { logDate: '2026-12-08' });
    assert.equal(up.leveledUp, true);
    assert.equal(up.newLevel, 2);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pushes.length, 1, 'a primeira subida avisa');
    assert.equal((stored().lastLevelUp as { level: number }).level, 2);

    const down = await revokeXP(userId, 'proteinGoal', '2026-12-08');
    assert.equal(calculateLevel(down.newTotalXP).level, 1, 'o nível desce');
    assert.equal((stored().lastLevelUp as { level: number }).level, 2, 'lastLevelUp não desce');

    const upAgain = await awardXP(userId, 'proteinGoal', SP, undefined, { logDate: '2026-12-08' });
    assert.equal(upAgain.awarded, true);
    assert.equal(calculateLevel(upAgain.newTotalXP).level, 2);
    assert.equal(upAgain.leveledUp, false, 'sem nova celebração no app');
    assert.equal(upAgain.newLevel, null);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pushes.length, 1, 'sem novo push');
  });
});

describe('CP-N1.4b — awardXP com chave explícita', () => {
  it('a chave do dia da meta é idempotente (segunda vez não dá)', async () => {
    const first = await awardXP(userId, 'proteinGoal', SP, undefined, { logDate: '2026-12-07' });
    const second = await awardXP(userId, 'proteinGoal', SP, undefined, { logDate: '2026-12-07' });
    assert.equal(first.awarded, true);
    assert.equal(second.awarded, false);
    assert.equal(stored().totalXP, 8);
  });

  it('aceita a chave do blend (`YYYY-MM-DD_blend_<id>`) e recusa formato inválido', async () => {
    const blendId = new mongoose.Types.ObjectId();
    const result = await awardXP(userId, 'blend', SP, undefined, { logDate: `2026-12-08_blend_${String(blendId)}` });
    assert.equal(result.amount, 10);
    await assert.rejects(awardXP(userId, 'blend', SP, undefined, { logDate: '08/12/2026' }), RangeError);
    await assert.rejects(awardXP(userId, 'blend', SP, undefined, { logDate: '2026-12-08_a_b_c' }), RangeError);
  });

  it('sem chave: como antes (hoje; blend com sufixo aleatório)', async () => {
    await awardXP(userId, 'blend', SP);
    await awardXP(userId, 'blend', SP);
    assert.equal(db.xpLogs.length, 2);
    for (const log of db.xpLogs) assert.match(String(log.logDate), /^\d{4}-\d{2}-\d{2}_[a-z0-9]+$/);
  });

  it('o schema do XPLog aceita as chaves novas', async () => {
    const { XPLogModel } = await import('../models/XPLog.js');
    const doc = new XPLogModel({
      userId: new mongoose.Types.ObjectId(),
      xpType: 'blend',
      logDate: `2026-12-08_blend_${String(new mongoose.Types.ObjectId())}`,
      amount: 10,
    });
    assert.equal(doc.validateSync(), undefined);
    const legacy = new XPLogModel({ userId: new mongoose.Types.ObjectId(), xpType: 'blend', logDate: '2026-12-08_lx3abc', amount: 10 });
    assert.equal(legacy.validateSync(), undefined);
  });
});
