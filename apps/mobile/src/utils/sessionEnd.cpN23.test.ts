// CP-N2.3 — Fim da sessão (achados #5 e #13): o Desfazer do Diário é limpo
// (nada escondido nem pendente; o apagar na janela NÃO vai ao servidor; um
// apagar que já estava no ar não mexe no estado da conta seguinte) e o 2º
// refetch das missões é um timer só, cancelado no desmontar e no logout.
import { QueryClient } from '@tanstack/react-query';
import type { LocalDate } from '@blendi/shared';

const mockDeleteFoodLog = jest.fn<Promise<void>, [string]>();
const mockShowToast = jest.fn<void, unknown[]>();
const mockDismissToast = jest.fn<void, unknown[]>();
const mockHold = jest.fn<void, [string]>();
const mockRelease = jest.fn<void, [string]>();
const mockInvalidate = jest.fn<Promise<void>, unknown[]>();

jest.mock('../services/nutrition.service', () => ({
  deleteFoodLog: (id: string) => mockDeleteFoodLog(id),
}));
jest.mock('../services/hydration.service', () => ({ deleteHydrationLog: jest.fn() }));
jest.mock('./diaryServerDelete.utils', () => ({ deleteServerBlendByClientRequestId: jest.fn() }));
jest.mock('../services/analytics.service', () => ({ trackEvent: jest.fn() }));
jest.mock('./toast.events', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args),
  dismissToastByKey: (...args: unknown[]) => mockDismissToast(...args),
}));
jest.mock('./pendingBlends.utils', () => ({
  removePendingBlendByClientRequestId: () => true,
  holdPendingBlend: (id: string) => mockHold(id),
  releasePendingBlend: (id: string) => mockRelease(id),
}));
jest.mock('../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../config/queryClient', () => ({
  queryClient: { invalidateQueries: (...args: unknown[]) => mockInvalidate(...args) },
}));

import {
  bindDiaryUndoQueryClient,
  getHiddenDiaryKeys,
  resetDiaryUndoForTests,
  scheduleDiaryDeletion,
  UNDO_WINDOW_MS,
} from '../features/diary/diaryUndo';
import { runSessionEndHandlers } from './sessionEnd.utils';
import { cancelPendingMissionRefetch, handleMissionResponse, hasPendingMissionRefetch } from './xp.utils';

const DAY = '2026-12-10' as LocalDate;

async function flushPromises(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

beforeEach(() => {
  jest.useFakeTimers();
  [mockDeleteFoodLog, mockShowToast, mockDismissToast, mockHold, mockRelease, mockInvalidate].forEach(mock => mock.mockReset());
  mockDeleteFoodLog.mockResolvedValue(undefined);
  mockInvalidate.mockResolvedValue(undefined);
  resetDiaryUndoForTests();
  const queryClient = new QueryClient();
  jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
  bindDiaryUndoQueryClient(queryClient);
  cancelPendingMissionRefetch();
});

afterEach(() => {
  resetDiaryUndoForTests();
  cancelPendingMissionRefetch();
  jest.useRealTimers();
});

describe('CP-N2.3 #5 — Desfazer limpo no logout', () => {
  it('apagar na janela: some do escondido, nada vai ao servidor depois, toast fechado', async () => {
    scheduleDiaryDeletion({ kind: 'food', id: 'f1', localDate: DAY });
    expect(getHiddenDiaryKeys().size).toBe(1);

    runSessionEndHandlers();
    expect(getHiddenDiaryKeys().size).toBe(0);
    expect(mockDismissToast).toHaveBeenCalledWith('diary-undo');

    jest.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    await flushPromises();
    expect(mockDeleteFoodLog).not.toHaveBeenCalled();
  });

  it('item da fila segurado pelo Desfazer: a marca de segurado sai (a fila vai para o stash da conta)', () => {
    scheduleDiaryDeletion({ kind: 'queue', clientRequestId: 'abc', localDate: DAY, logType: 'food' });
    expect(mockHold).toHaveBeenCalledWith('abc');
    runSessionEndHandlers();
    expect(mockRelease).toHaveBeenCalledWith('abc');
    expect(getHiddenDiaryKeys().size).toBe(0);
  });

  it('apagar que já estava no ar quando a conta saiu: a falha não mostra aviso nem mexe no estado novo', async () => {
    let failDelete: (error: Error) => void = () => undefined;
    mockDeleteFoodLog.mockImplementation(() => new Promise<void>((_resolve, reject) => {
      failDelete = reject;
    }));
    scheduleDiaryDeletion({ kind: 'food', id: 'f1', localDate: DAY });
    jest.advanceTimersByTime(UNDO_WINDOW_MS);
    await flushPromises();
    expect(mockDeleteFoodLog).toHaveBeenCalledTimes(1);

    runSessionEndHandlers();
    // A conta seguinte apaga outro item (fica escondido na janela dela).
    scheduleDiaryDeletion({ kind: 'food', id: 'g2', localDate: DAY });
    mockShowToast.mockClear();

    failDelete(Object.assign(new Error('offline'), { translationKey: 'errors.network' }));
    await flushPromises();
    expect(mockShowToast).not.toHaveBeenCalled();
    expect([...getHiddenDiaryKeys()]).toEqual(['food:g2']);
  });
});

describe('CP-N2.3 #13 — 2º refetch das missões', () => {
  it('vários registros seguidos: UM timer só (não empilha)', () => {
    for (let i = 0; i < 20; i += 1) handleMissionResponse();
    expect(mockInvalidate).toHaveBeenCalledTimes(20);
    jest.advanceTimersByTime(2_000);
    expect(mockInvalidate).toHaveBeenCalledTimes(21);
    expect(hasPendingMissionRefetch()).toBe(false);
  });

  it('cancelado (desmontar): não dispara depois', () => {
    handleMissionResponse();
    expect(hasPendingMissionRefetch()).toBe(true);
    cancelPendingMissionRefetch();
    jest.advanceTimersByTime(10_000);
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
  });

  it('logout também cancela', () => {
    handleMissionResponse();
    runSessionEndHandlers();
    expect(hasPendingMissionRefetch()).toBe(false);
    jest.advanceTimersByTime(10_000);
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
  });
});
