// CP-D2 — Saldo do Pantry: a fonte mais nova vence (leitura da sessão ×
// GET /users/me × usuário salvo), ciclo vencido conta como zerado, nada de
// número chutado quando nenhuma fonte sabe.
// Só as funções puras; o store real puxaria a config da API.
jest.mock('../store/auth.store', () => ({ useAuthStore: jest.fn() }));

import { getRemainingPantryScans, resolvePantryScanStatus } from './usePantryScanStatus';

const NOW = Date.parse('2026-12-02T12:00:00.000Z');
const FUTURE = '2026-12-20T00:00:00.000Z';

describe('CP-D2 — resolvePantryScanStatus', () => {
  it('a fonte com dataUpdatedAt maior vence', () => {
    const status = resolvePantryScanStatus(
      [
        { status: { scansUsed: 3, scansLimit: 3, resetDate: FUTURE }, updatedAt: 200 },
        { status: { scansUsed: 1, scansLimit: 3, resetDate: FUTURE }, updatedAt: 100 },
        { status: { scansUsed: 0, scansLimit: 3, resetDate: FUTURE }, updatedAt: -1 },
      ],
      NOW,
    );
    expect(status?.scansUsed).toBe(3);
    expect(getRemainingPantryScans(status)).toBe(0);
  });

  it('sem leitura na sessão, vale o /users/me; sem ele, o usuário salvo', () => {
    expect(
      resolvePantryScanStatus(
        [
          { status: null, updatedAt: 0 },
          { status: { scansUsed: 2, scansLimit: 3, resetDate: FUTURE }, updatedAt: 50 },
          { status: { scansUsed: 0, scansLimit: 3 }, updatedAt: -1 },
        ],
        NOW,
      )?.scansUsed,
    ).toBe(2);
    expect(
      resolvePantryScanStatus(
        [
          { status: undefined, updatedAt: 0 },
          { status: undefined, updatedAt: 0 },
          { status: { scansUsed: 1, scansLimit: 3 }, updatedAt: -1 },
        ],
        NOW,
      )?.scansUsed,
    ).toBe(1);
  });

  it('ciclo vencido: zerado (o backend zera na próxima leitura)', () => {
    const status = resolvePantryScanStatus(
      [{ status: { scansUsed: 3, scansLimit: 3, resetDate: '2026-11-30T00:00:00.000Z' }, updatedAt: 1 }],
      NOW,
    );
    expect(getRemainingPantryScans(status)).toBe(3);
  });

  it('nenhuma fonte (ou Pro, que vem null do /users/me): sem número', () => {
    const status = resolvePantryScanStatus([{ status: null, updatedAt: 1 }], NOW);
    expect(status).toBeNull();
    expect(getRemainingPantryScans(status)).toBeNull();
  });
});
