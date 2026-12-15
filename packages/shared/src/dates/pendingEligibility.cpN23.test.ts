// CP-N2.3 — "Vai contar quando chegar?" (aviso da fila no app): a MESMA
// conta que a API faz na gravação. Relógio fixo: antes e depois das 12:00;
// blend com 35 h e 37 h.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isPendingLogStreakEligible, isStreakEligible, resolveBlendEligibilityInstant } from './index';

const SP = 'America/Sao_Paulo'; // UTC−3
const at = (iso: string) => new Date(iso);

describe('CP-N2.3 — isPendingLogStreakEligible', () => {
  it('registro rápido/água de ontem: conta antes das 12:00, não depois', () => {
    const before = at('2026-12-15T14:59:00.000Z'); // 11:59 em SP
    const after = at('2026-12-15T15:00:00.000Z'); // 12:00 em SP
    for (const kind of ['food', 'hydration'] as const) {
      assert.equal(isPendingLogStreakEligible({ kind, localDate: '2026-12-14' }, SP, before), true, kind);
      assert.equal(isPendingLogStreakEligible({ kind, localDate: '2026-12-14' }, SP, after), false, kind);
      assert.equal(isPendingLogStreakEligible({ kind, localDate: '2026-12-15' }, SP, after), true, kind);
      assert.equal(isPendingLogStreakEligible({ kind, localDate: '2026-12-13' }, SP, before), false, kind);
    }
  });

  it('registro manual nunca usa completedAt (decisão 3)', () => {
    const now = at('2026-12-15T18:00:00.000Z');
    assert.equal(
      isPendingLogStreakEligible({ kind: 'food', localDate: '2026-12-14', completedAt: '2026-12-15T02:00:00.000Z' }, SP, now),
      false,
    );
  });

  it('blend de ontem às 23:00: com 35 h ainda conta; com 37 h não', () => {
    const completedAt = '2026-12-15T02:00:00.000Z'; // 14/12 23:00 em SP
    const at35h = at('2026-12-16T13:00:00.000Z');
    const at37h = at('2026-12-16T15:00:00.000Z');
    const blend = { kind: 'blend' as const, localDate: '2026-12-14', completedAt };
    assert.equal(isPendingLogStreakEligible(blend, SP, at35h), true);
    assert.equal(isPendingLogStreakEligible(blend, SP, at37h), false);
  });

  it('é exatamente a conta da API (isStreakEligible + resolveBlendEligibilityInstant)', () => {
    const completedAt = '2026-12-14T20:00:00.000Z';
    for (const hours of [1, 12, 20, 30, 35, 36, 37, 48]) {
      const now = new Date(Date.parse(completedAt) + hours * 3_600_000);
      const api = isStreakEligible('2026-12-14', SP, resolveBlendEligibilityInstant(completedAt, now));
      assert.equal(isPendingLogStreakEligible({ kind: 'blend', localDate: '2026-12-14', completedAt }, SP, now), api, String(hours));
    }
  });
});
