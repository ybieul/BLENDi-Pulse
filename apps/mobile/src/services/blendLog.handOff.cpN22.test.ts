// CP-N2.2 — Qual falha de POST /blend-logs encerra o blend para o "+ Registrar":
// só a recusa definitiva. Erro de rede ou 5xx quem encerra é a entrada na fila.
import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios';

const mockPost = jest.fn();
jest.mock('../config/api', () => ({ api: { post: (...args: unknown[]) => mockPost(...args) as unknown } }));
jest.mock('./analytics.service', () => ({ trackEvent: jest.fn() }));
jest.mock('../utils/xp.utils', () => ({ handleMissionResponse: jest.fn(), handleXPResponse: jest.fn() }));
jest.mock('../utils/error.utils', () => ({
  getApiErrorTranslationKey: () => 'errors.network.server',
  readRetryAfterMs: () => undefined,
}));

import { addPendingBlend, clearAllPendingBlends, resetBlendHandOffForTests, wasBlendHandedOff } from '../utils/pendingBlends.utils';
import { createBlendLog } from './blendLog.service';

const START = Date.parse('2026-12-14T12:00:00.000Z');
const input = {
  protein: 0, carbs: 0, fat: 0, calories: 0, blendiModel: 'Lite' as const, durationSeconds: 30,
  completedAt: '2026-12-14T12:00:30.000Z',
};
function httpError(status: number, code: string): AxiosError {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError('x', undefined, config, null, { status, data: { success: false, code }, statusText: '', headers: {}, config } as AxiosResponse);
}

beforeEach(() => {
  clearAllPendingBlends();
  resetBlendHandOffForTests();
});

it('recusa definitiva encerra o blend, mas não o próximo', async () => {
  mockPost.mockRejectedValue(httpError(409, 'foodLog/daily-limit'));
  await expect(createBlendLog(input)).rejects.toBeDefined();
  expect(wasBlendHandedOff(START)).toBe(true);
  expect(wasBlendHandedOff(START + 60_000)).toBe(false);
});

it('falha passageira não encerra; a entrada na fila encerra', async () => {
  mockPost.mockRejectedValue(httpError(503, 'server/unavailable'));
  await expect(createBlendLog(input)).rejects.toBeDefined();
  expect(wasBlendHandedOff(START)).toBe(false);
  addPendingBlend(input);
  expect(wasBlendHandedOff(START)).toBe(true);
});

it('reenvio de um blend antigo não apaga a marca do mais novo', () => {
  addPendingBlend(input);
  addPendingBlend({ ...input, completedAt: '2026-12-13T12:00:00.000Z' });
  expect(wasBlendHandedOff(START)).toBe(true);
});
