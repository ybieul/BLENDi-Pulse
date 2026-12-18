// CP-N3.4 (revisão) — backfill da conclusão do onboarding com coleções em
// memória: marca contas SEM data (campo ausente ou null explícito) que têm
// atividade (blend, corpo real ou FoodLog); null sem atividade fica pending;
// data gravada nunca muda; dry-run não grava; idempotente.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  backfillOnboardingCompleted,
  type OnboardingBackfillCollections,
} from './onboardingBackfill.service';

type Doc = Record<string, unknown>;

/** O filtro `{ campo: null }` do Mongo casa ausente OU null. */
function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([key, value]) => {
    if (value === null) return doc[key] === null || doc[key] === undefined;
    return doc[key] === value;
  });
}

function fakeCollections(users: Doc[], foodLogUserIds: string[]): OnboardingBackfillCollections {
  return {
    users: {
      async *find(filter: Doc) {
        for (const user of users.filter(doc => matches(doc, filter))) yield { ...user };
      },
      async bulkWrite(operations: Doc[]) {
        let modifiedCount = 0;
        for (const operation of operations) {
          const { filter, update } = operation.updateOne as { filter: Doc; update: { $set: Doc } };
          const target = users.find(doc => matches(doc, filter));
          if (!target) continue;
          Object.assign(target, update.$set);
          modifiedCount += 1;
        }
        return { modifiedCount };
      },
    },
    foodLogs: {
      async findOne(filter: Doc) {
        return foodLogUserIds.includes(String(filter.userId)) ? { _id: 'log' } : null;
      },
    },
  };
}

describe('CP-N3.4 — backfill onboardingCompletedAt', () => {
  const updatedAt = new Date('2026-06-01T00:00:00.000Z');
  const done = new Date('2026-01-01T00:00:00.000Z');
  const seed = (): Doc[] => [
    { _id: 'oldBlend', blendCount: 3, updatedAt },
    { _id: 'oldIdle', blendCount: 0 },
    { _id: 'pendingBody', onboardingCompletedAt: null, hasRealBodyProfile: true, updatedAt },
    { _id: 'pendingLog', onboardingCompletedAt: null, blendCount: 0, updatedAt },
    { _id: 'pendingIdle', onboardingCompletedAt: null, blendCount: 0 },
    { _id: 'completed', onboardingCompletedAt: done, blendCount: 9 },
  ];
  const byId = (users: Doc[], id: string) => users.find(user => user._id === id) as Doc;

  it('dry-run só conta; --apply marca ausente e null COM atividade; idempotente', async () => {
    const users = seed();
    const collections = fakeCollections(users, ['pendingLog']);

    const dry = await backfillOnboardingCompleted(collections, { apply: false });
    assert.equal(dry.scanned, 5);
    assert.equal(dry.scannedPending, 3);
    assert.equal(dry.toMark, 3);
    assert.equal(dry.inactiveLeftUnknown, 2);
    assert.equal(dry.written, 0);
    assert.equal('onboardingCompletedAt' in byId(users, 'oldBlend'), false);

    const applied = await backfillOnboardingCompleted(collections, { apply: true });
    assert.equal(applied.written, 3);
    assert.equal((byId(users, 'oldBlend').onboardingCompletedAt as Date).getTime(), updatedAt.getTime());
    assert.ok(byId(users, 'pendingBody').onboardingCompletedAt instanceof Date);
    assert.ok(byId(users, 'pendingLog').onboardingCompletedAt instanceof Date);
    assert.equal(byId(users, 'pendingIdle').onboardingCompletedAt, null);
    assert.equal('onboardingCompletedAt' in byId(users, 'oldIdle'), false);
    assert.equal((byId(users, 'completed').onboardingCompletedAt as Date).getTime(), done.getTime());

    const again = await backfillOnboardingCompleted(collections, { apply: true });
    assert.equal(again.toMark, 0);
    assert.equal(again.written, 0);
  });
});
