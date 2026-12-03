// CP-D2 — Saldo do Pantry em GET /users/me (só leitura, mesmo ciclo do controller).
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FREE_PANTRY_SCANS_PER_MONTH } from '@blendi/shared';

import { getNextScanResetDate, getPantryScanStatus } from './pantryScanCycle.utils';
import { serializeUserProfile, type SerializableUser } from './userProfile.utils';

const NOW = new Date('2026-12-02T12:00:00.000Z');

describe('CP-D2 — getPantryScanStatus', () => {
  it('grátis no ciclo: usados, limite da fonte única e data de renovação', () => {
    const status = getPantryScanStatus(
      { isPro: false, scanCount: 2, scanResetDate: new Date('2026-12-20T00:00:00.000Z') },
      NOW
    );
    assert.deepEqual(status, {
      scansUsed: 2,
      scansLimit: FREE_PANTRY_SCANS_PER_MONTH,
      resetDate: '2026-12-20T00:00:00.000Z',
    });
  });

  it('ciclo vencido e ainda não zerado no banco: aparece zerado, com a próxima renovação', () => {
    const status = getPantryScanStatus(
      { isPro: false, scanCount: 3, scanResetDate: new Date('2026-10-15T00:00:00.000Z') },
      NOW
    );
    assert.equal(status?.scansUsed, 0);
    assert.equal(status?.resetDate, '2026-12-15T00:00:00.000Z');
  });

  it('Pro (sem limite) e conta sem ciclo: null', () => {
    assert.equal(getPantryScanStatus({ isPro: true, scanCount: 40, scanResetDate: NOW }, NOW), null);
    assert.equal(getPantryScanStatus({ isPro: false, scanCount: 0, scanResetDate: null }, NOW), null);
  });

  it('getNextScanResetDate continua igual ao do controller (soma meses até passar de agora)', () => {
    assert.equal(
      getNextScanResetDate(new Date('2026-09-02T00:00:00.000Z'), NOW).toISOString(),
      '2027-01-02T00:00:00.000Z'
    );
  });

  it('serializeUserProfile devolve pantryScans sem nenhum outro dado do ciclo', () => {
    const user = {
      _id: '665f1b2c3d4e5f6a7b8c9d0e',
      email: 'user@test.local',
      name: 'User',
      isPro: false,
      scanCount: 1,
      scanResetDate: new Date('2099-01-01T00:00:00.000Z'),
      pantryReadCount: 2,
      dailyCalorieTarget: 2000,
    } as unknown as SerializableUser;

    const profile = serializeUserProfile(user);
    assert.deepEqual(profile.pantryScans, {
      scansUsed: 1,
      scansLimit: FREE_PANTRY_SCANS_PER_MONTH,
      resetDate: '2099-01-01T00:00:00.000Z',
    });
    assert.equal('pantryReadCount' in profile, false);
    assert.equal('scanCount' in profile, false);
  });
});
