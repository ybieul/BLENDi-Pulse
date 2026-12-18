// CP-N3.4 (Tarefa 7) — Preparação da aderência à dieta (tabela): o que conta
// como marcação da dieta e o instante dela. O histórico é do bloco 4.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dietMarkInstant, isDietMealAdherenceMark, type DietAdherenceLogLike } from '../index';

const CREATED = '2026-12-17T12:00:00.000Z';
const MARKED = '2026-12-17T11:58:00.000Z';

const log = (overrides: Partial<DietAdherenceLogLike> = {}): DietAdherenceLogLike => ({
  source: 'diet_plan',
  status: 'eaten',
  dietMealId: 'breakfast',
  createdAt: CREATED,
  ...overrides,
});

describe('CP-N3.4 — isDietMealAdherenceMark', () => {
  it('conta: diet_plan + dietMealId + status conhecido (eaten, skipped, deviated)', () => {
    for (const status of ['eaten', 'skipped', 'deviated']) {
      assert.equal(isDietMealAdherenceMark(log({ status })), true, status);
    }
  });

  it('não conta: cópia sem vínculo (inclusive copy + deviated) e outras origens', () => {
    const rows: Array<[string, Partial<DietAdherenceLogLike>]> = [
      ['copy', { source: 'copy' }],
      ['copy + deviated', { source: 'copy', status: 'deviated' }],
      ['copy sem dietMealId', { source: 'copy', dietMealId: null }],
      ['manual', { source: 'manual' }],
      ['user_food', { source: 'user_food' }],
      ['saved_meal', { source: 'saved_meal' }],
      ['blend', { source: 'blend' }],
    ];
    for (const [label, overrides] of rows) assert.equal(isDietMealAdherenceMark(log(overrides)), false, label);
  });

  it('não conta: diet_plan sem dietMealId', () => {
    for (const dietMealId of [undefined, null, '']) {
      assert.equal(isDietMealAdherenceMark(log({ dietMealId })), false, String(dietMealId));
    }
  });

  it('não conta: status desconhecido', () => {
    for (const status of ['planned', 'EATEN', '', 'unknown']) {
      assert.equal(isDietMealAdherenceMark(log({ status })), false, status);
    }
  });
});

describe('CP-N3.4 — dietMarkInstant', () => {
  it('clientMarkedAt tem prioridade sobre createdAt (string ou Date)', () => {
    assert.equal(dietMarkInstant({ clientMarkedAt: MARKED, createdAt: CREATED })?.toISOString(), MARKED);
    assert.equal(dietMarkInstant({ clientMarkedAt: new Date(MARKED), createdAt: new Date(CREATED) })?.toISOString(), MARKED);
  });

  it('sem clientMarkedAt (cópia vinculada) ou inválido: createdAt', () => {
    assert.equal(dietMarkInstant({ createdAt: CREATED })?.toISOString(), CREATED);
    assert.equal(dietMarkInstant({ clientMarkedAt: null, createdAt: CREATED })?.toISOString(), CREATED);
    assert.equal(dietMarkInstant({ clientMarkedAt: 'não é data', createdAt: CREATED })?.toISOString(), CREATED);
    assert.equal(dietMarkInstant({ clientMarkedAt: new Date(Number.NaN), createdAt: new Date(CREATED) })?.toISOString(), CREATED);
  });

  it('nenhuma data válida: null', () => {
    assert.equal(dietMarkInstant({ clientMarkedAt: null, createdAt: 'xx' }), null);
    assert.equal(dietMarkInstant({ clientMarkedAt: 'yy', createdAt: new Date(Number.NaN) }), null);
  });
});
