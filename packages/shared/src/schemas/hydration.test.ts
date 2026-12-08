// CP-N1.3 — Schema do registro de água.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { QUICK_WATER_GLASS_ML } from '../planLimits';
import { createHydrationLogSchema, HYDRATION_LOG_AMOUNT_MAX_ML } from './hydration';

const ID = '3F1C2A4B-5D6E-4F70-8A9B-0C1D2E3F4A5B';

describe('CP-N1.3 — createHydrationLogSchema', () => {
  it('build antigo: só amountMl (ou nada) continua válido', () => {
    assert.deepEqual(createHydrationLogSchema.parse({ amountMl: 300 }), { amountMl: 300 });
    assert.deepEqual(createHydrationLogSchema.parse({}), { amountMl: QUICK_WATER_GLASS_ML });
    assert.deepEqual(createHydrationLogSchema.parse({ amountMl: null }), { amountMl: QUICK_WATER_GLASS_ML });
  });

  it('build novo: id em minúsculas e dia local', () => {
    const parsed = createHydrationLogSchema.parse({ amountMl: 250, clientRequestId: ID, localDate: '2026-12-08' });
    assert.equal(parsed.clientRequestId, ID.toLowerCase());
    assert.equal(parsed.localDate, '2026-12-08');
  });

  it('faixa de antes: inteiro de 1 a 5000, sempre a mesma chave de erro', () => {
    assert.equal(createHydrationLogSchema.safeParse({ amountMl: HYDRATION_LOG_AMOUNT_MAX_ML }).success, true);
    for (const amountMl of [0, -1, 1.5, HYDRATION_LOG_AMOUNT_MAX_ML + 1, '250', true]) {
      const result = createHydrationLogSchema.safeParse({ amountMl });
      assert.equal(result.success, false, String(amountMl));
      assert.equal(result.error?.issues[0]?.message, 'errors.validation.integer');
      assert.deepEqual(result.error?.issues[0]?.path, ['amountMl']);
    }
  });

  it('id que não é UUID e dia fora do formato são recusados', () => {
    assert.equal(createHydrationLogSchema.safeParse({ clientRequestId: 'abc' }).success, false);
    assert.equal(createHydrationLogSchema.safeParse({ localDate: '08/12/2026' }).success, false);
    assert.equal(createHydrationLogSchema.safeParse({ localDate: '2026-02-30' }).success, false);
  });
});
