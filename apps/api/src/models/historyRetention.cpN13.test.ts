// CP-N1.3 — Guarda da retenção: água, suplementos e relatório semanal NÃO
// expiram mais (histórico da pessoa, apagado só com a conta); XP, missões e
// conversas continuam com 90 dias e notificações com 3 dias. E os índices
// novos da água (dia local e id do envio).
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type mongoose from 'mongoose';

import { ConversationModel } from './Conversation';
import { DailyMissionModel } from './DailyMission';
import { HydrationLogModel } from './HydrationLog';
import { NotificationLogModel } from './NotificationLog';
import { SupplementLogModel } from './SupplementLog';
import { WeeklyReportModel } from './WeeklyReport';
import { XPLogModel } from './XPLog';

type AnyModel = mongoose.Model<never>;

function ttlValues(model: AnyModel): number[] {
  return model.schema
    .indexes()
    .map(([, options]) => (options as { expireAfterSeconds?: number }).expireAfterSeconds)
    .filter((value): value is number => typeof value === 'number');
}

const NINETY_DAYS = 90 * 24 * 60 * 60;
const THREE_DAYS = 3 * 24 * 60 * 60;

describe('CP-N1.3 — prazo de expiração dos modelos', () => {
  it('água, suplementos e relatório semanal: nenhum índice com expireAfterSeconds', () => {
    for (const model of [HydrationLogModel, SupplementLogModel, WeeklyReportModel] as unknown as AnyModel[]) {
      assert.deepEqual(ttlValues(model), [], model.modelName);
    }
  });

  it('XP, missões e conversas continuam com 90 dias; notificações com 3 dias', () => {
    assert.deepEqual(ttlValues(XPLogModel as unknown as AnyModel), [NINETY_DAYS]);
    assert.deepEqual(ttlValues(DailyMissionModel as unknown as AnyModel), [NINETY_DAYS]);
    assert.deepEqual(ttlValues(ConversationModel as unknown as AnyModel), [NINETY_DAYS]);
    assert.deepEqual(ttlValues(NotificationLogModel as unknown as AnyModel), [THREE_DAYS]);
  });

  it('água: índice (userId, localDate) e único parcial (userId, clientRequestId) só quando é texto', () => {
    const indexes = HydrationLogModel.schema.indexes();
    assert.ok(indexes.some(([keys]) => JSON.stringify(keys) === JSON.stringify({ userId: 1, localDate: 1 })));
    const unique = indexes.find(([keys]) => JSON.stringify(keys) === JSON.stringify({ userId: 1, clientRequestId: 1 }));
    assert.ok(unique);
    assert.equal(unique[1].unique, true);
    assert.deepEqual(unique[1].partialFilterExpression, { clientRequestId: { $type: 'string' } });
  });
});
