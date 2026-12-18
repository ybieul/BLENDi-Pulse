// CP-N0.3a — Ciclo mensal do Pantry Scanner com scanResetDate ausente (mesmo
// problema do achado A4 do CP-N0.3, visto na Tarefa 3). O perfil trocava o
// campo ausente por `new Date()`; o reset filtrava por essa data inventada,
// não casava com nada no banco e o grátis ficava preso no limite para sempre.
// Agora ausente conta como ciclo vencido: zera e grava o ciclo novo (vence
// em 1 mês, a regra do cadastro).
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

const updateOneCalls: Array<{ filter: Record<string, unknown>; update: Record<string, Record<string, unknown>> }> = [];

// CP-N3.4 (item 15) — metas de HOJE no prompt: sem DailyTarget neste teste,
// valem as metas do perfil que o controller já resolveu (o fallback).
mock.module('../services/promptTargets.service', {
  namedExports: { todayTargetsForPrompt: async (_user: unknown, fallback: unknown) => fallback },
});
mock.module('../models/User', {
  namedExports: {
    UserModel: {
      updateOne: (filter: Record<string, unknown>, update: Record<string, Record<string, unknown>>) => {
        updateOneCalls.push({ filter, update });
        return { exec: async () => ({ matchedCount: 1 }) };
      },
    },
  },
});
mock.module('../models/BlendLog', { namedExports: { BlendLogModel: {} } });
mock.module('../models/PantryRead', { namedExports: { PantryReadModel: {} } });
mock.module('../services/aiProvider.service', {
  namedExports: { AiProviderRequestError: class extends Error {}, callAi: async () => ({ content: '{}' }) },
});
mock.module('../services/xp.service', { namedExports: { awardXP: async () => ({ awarded: false }) } });
mock.module('../services/missionProgress.service', { namedExports: { updateMissionProgress: async () => undefined } });

type ControllerModule = typeof import('./pantryScanner.controller.js');
let resetScanCycleIfNeeded: ControllerModule['resetScanCycleIfNeeded'];
type Profile = Parameters<ControllerModule['resetScanCycleIfNeeded']>[0];

before(async () => {
  ({ resetScanCycleIfNeeded } = await import('./pantryScanner.controller.js'));
});

const NOW = new Date('2026-12-07T15:00:00Z');

function profile(overrides: Partial<Profile>): Profile {
  return {
    id: 'user-1',
    isPro: false,
    scanCount: 3,
    monthlyScanPreviewUsage: 1,
    scanResetDate: NOW,
    ...overrides,
  } as Profile;
}

describe('CP-N0.3a — resetScanCycleIfNeeded', () => {
  beforeEach(() => {
    updateOneCalls.length = 0;
  });

  it('scanResetDate ausente → zera, grava ciclo novo (+1 mês) e trava pelo campo ausente', async () => {
    const result = await resetScanCycleIfNeeded(profile({ scanResetDateMissing: true }), NOW);

    assert.equal(result.scanCount, 0);
    assert.equal(result.monthlyScanPreviewUsage, 0);
    assert.equal(result.scanResetDate.toISOString(), '2027-01-07T15:00:00.000Z');
    assert.equal('scanResetDateMissing' in result, false);
    assert.equal(updateOneCalls.length, 1);
    assert.equal(updateOneCalls[0]?.filter.scanResetDate, null);
    assert.equal(updateOneCalls[0]?.update.$set?.scanCount, 0);
    assert.equal(
      (updateOneCalls[0]?.update.$set?.scanResetDate as Date).toISOString(),
      '2027-01-07T15:00:00.000Z'
    );
  });

  it('ciclo em dia → não mexe (igual a antes)', async () => {
    const future = new Date('2026-12-20T00:00:00Z');
    const result = await resetScanCycleIfNeeded(profile({ scanResetDate: future }), NOW);
    assert.equal(result.scanCount, 3);
    assert.equal(updateOneCalls.length, 0);
  });

  it('ciclo vencido → zera e avança mês a mês a partir da data gravada (igual a antes)', async () => {
    const past = new Date('2026-11-01T10:00:00Z');
    const result = await resetScanCycleIfNeeded(profile({ scanResetDate: past }), NOW);
    assert.equal(result.scanCount, 0);
    assert.equal(result.scanResetDate.toISOString(), '2027-01-01T10:00:00.000Z');
    assert.equal((updateOneCalls[0]?.filter.scanResetDate as Date).getTime(), past.getTime());
  });

  it('Pro → nunca mexe, mesmo sem data', async () => {
    const result = await resetScanCycleIfNeeded(profile({ isPro: true, scanResetDateMissing: true }), NOW);
    assert.equal(result.scanCount, 3);
    assert.equal(updateOneCalls.length, 0);
  });
});
