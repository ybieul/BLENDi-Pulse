// CP-N2.3 — Corpo de POST /food-logs/copy.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { copyFoodLogsSchema, foodLogSchema, hydrationLogEntrySchema } from '../index';

const ID = '3f2a1c9e-1b2c-4d3e-8f90-1234567890ab';

describe('CP-N2.3 — copyFoodLogsSchema', () => {
  it('dia inteiro, refeição ou logIds', () => {
    assert.ok(copyFoodLogsSchema.safeParse({ fromDate: '2026-12-14', toDate: '2026-12-15', clientRequestId: ID }).success);
    assert.ok(copyFoodLogsSchema.safeParse({ fromDate: '2026-12-14', toDate: '2026-12-15', clientRequestId: ID, mealSlot: 'lunch' }).success);
    assert.ok(
      copyFoodLogsSchema.safeParse({ fromDate: '2026-12-14', toDate: '2026-12-15', clientRequestId: ID, logIds: ['a'.repeat(24)] }).success,
    );
  });

  it('recusa: mesmo dia, logIds + mealSlot, id inválido, campo a mais', () => {
    for (const body of [
      { fromDate: '2026-12-14', toDate: '2026-12-14', clientRequestId: ID },
      { fromDate: '2026-12-14', toDate: '2026-12-15', clientRequestId: ID, mealSlot: 'lunch', logIds: ['a'.repeat(24)] },
      { fromDate: '2026-12-14', toDate: '2026-12-15', clientRequestId: 'x' },
      { fromDate: '2026-12-14', toDate: '2026-12-15', clientRequestId: ID, logIds: [] },
      { fromDate: '2026-12-14', toDate: '2026-12-15', clientRequestId: ID, targetMealSlot: 'lunch' },
    ]) {
      assert.equal(copyFoodLogsSchema.safeParse(body).success, false, JSON.stringify(body));
    }
  });

  it('campos novos das respostas são opcionais (cache antigo continua válido)', () => {
    assert.ok(hydrationLogEntrySchema.safeParse({ id: 'h', amountMl: 250, createdAt: '2026-12-14T12:00:00.000Z' }).success);
    assert.ok(foodLogSchema.shape.copiedFromId.safeParse(undefined).success);
  });
});
