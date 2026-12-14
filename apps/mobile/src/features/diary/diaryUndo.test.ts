// CP-N2.1 — Apagar com Desfazer: nada vai ao servidor na janela; Desfazer não
// chama a API e manda `log_undone` sem dados; a janela acabando chama a rota
// certa; falha devolve o item com aviso; item da fila sai só da fila;
// segundo plano confirma; as chaves do 5e são invalidadas.
import { QueryClient } from '@tanstack/react-query';
import type { LocalDate } from '@blendi/shared';

const mockDeleteFoodLog = jest.fn<Promise<void>, [string]>();
const mockDeleteHydrationLog = jest.fn<Promise<void>, [string]>();
const mockDeleteServerBlend = jest.fn<Promise<boolean>, [string, string]>();
const mockTrackEvent = jest.fn<void, unknown[]>();
const mockShowToast = jest.fn<void, unknown[]>();
const mockDismissToast = jest.fn<void, unknown[]>();
const mockRemoveByRequestId = jest.fn<boolean, [string]>();
const mockHold = jest.fn<void, [string]>();
const mockRelease = jest.fn<void, [string]>();

jest.mock('../../services/nutrition.service', () => ({
  deleteFoodLog: (id: string) => mockDeleteFoodLog(id),
}));
jest.mock('../../services/hydration.service', () => ({
  deleteHydrationLog: (id: string) => mockDeleteHydrationLog(id),
}));
jest.mock('../../utils/diaryServerDelete.utils', () => ({
  deleteServerBlendByClientRequestId: (id: string, date: string) => mockDeleteServerBlend(id, date),
}));
jest.mock('../../services/analytics.service', () => ({
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args),
}));
jest.mock('../../utils/toast.events', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args),
  dismissToastByKey: (...args: unknown[]) => mockDismissToast(...args),
}));
jest.mock('../../utils/pendingBlends.utils', () => ({
  removePendingBlendByClientRequestId: (id: string) => mockRemoveByRequestId(id),
  holdPendingBlend: (id: string) => mockHold(id),
  releasePendingBlend: (id: string) => mockRelease(id),
}));
jest.mock('../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));

import {
  UNDO_WINDOW_MS,
  bindDiaryUndoQueryClient,
  flushDiaryDeletions,
  getHiddenDiaryKeys,
  resetDiaryUndoForTests,
  scheduleDiaryDeletion,
  undoDiaryDeletion,
  diaryItemKey,
} from './diaryUndo';
import { diaryInvalidationKeys } from '../../utils/diaryInvalidation.utils';

const DAY = '2026-12-10' as LocalDate;
let queryClient: QueryClient;
const hiddenSnapshot = (): ReadonlySet<string> => getHiddenDiaryKeys();

async function flushPromises(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

beforeEach(() => {
  jest.useFakeTimers();
  [mockDeleteFoodLog, mockDeleteHydrationLog, mockDeleteServerBlend, mockTrackEvent, mockShowToast,
    mockDismissToast, mockRemoveByRequestId, mockHold, mockRelease].forEach(mock => mock.mockReset());
  mockDeleteFoodLog.mockResolvedValue(undefined);
  mockDeleteHydrationLog.mockResolvedValue(undefined);
  mockDeleteServerBlend.mockResolvedValue(true);
  resetDiaryUndoForTests();
  queryClient = new QueryClient();
  jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
  bindDiaryUndoQueryClient(queryClient);
});

afterEach(() => {
  resetDiaryUndoForTests();
  queryClient.clear();
  jest.useRealTimers();
});

describe('CP-N2.1 — apagar com Desfazer', () => {
  it('apagar esconde na hora e não fala com o servidor; Desfazer devolve sem API e manda log_undone sem dados', async () => {
    const target = { kind: 'food' as const, id: 'f1', localDate: DAY };
    scheduleDiaryDeletion(target);
    expect(hiddenSnapshot().has('food:f1')).toBe(true);
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'diary.deleted', duration: UNDO_WINDOW_MS, forceCustom: true }),
    );

    undoDiaryDeletion(diaryItemKey(target));
    jest.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    await flushPromises();

    expect(mockDeleteFoodLog).not.toHaveBeenCalled();
    expect(hiddenSnapshot().has('food:f1')).toBe(false);
    expect(mockTrackEvent).toHaveBeenCalledWith('log_undone', {});
  });

  it('o "Desfazer" do toast chama o mesmo desfazer', () => {
    scheduleDiaryDeletion({ kind: 'water', id: 'w1', localDate: DAY });
    const options = mockShowToast.mock.calls[0]?.[0] as { action: { label: string; onPress: () => void } };
    expect(options.action.label).toBe('diary.undo');
    options.action.onPress();
    jest.advanceTimersByTime(UNDO_WINDOW_MS);
    expect(mockDeleteHydrationLog).not.toHaveBeenCalled();
  });

  it('a janela acabando apaga pela rota certa: comida → DELETE /food-logs, água → DELETE /hydration-logs', async () => {
    scheduleDiaryDeletion({ kind: 'food', id: 'f1', localDate: DAY });
    jest.advanceTimersByTime(UNDO_WINDOW_MS);
    await flushPromises();
    expect(mockDeleteFoodLog).toHaveBeenCalledWith('f1');

    scheduleDiaryDeletion({ kind: 'water', id: 'w1', localDate: DAY });
    jest.advanceTimersByTime(UNDO_WINDOW_MS);
    await flushPromises();
    expect(mockDeleteHydrationLog).toHaveBeenCalledWith('w1');
    expect(hiddenSnapshot().size).toBe(0);
  });

  it('falha no servidor devolve o item e avisa', async () => {
    mockDeleteFoodLog.mockRejectedValueOnce(new Error('offline'));
    scheduleDiaryDeletion({ kind: 'food', id: 'f1', localDate: DAY });
    jest.advanceTimersByTime(UNDO_WINDOW_MS);
    await flushPromises();
    expect(hiddenSnapshot().has('food:f1')).toBe(false);
    expect(mockShowToast).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'diary.deleteFailed' }));
  });

  it('blend da fila: segurado na janela; confirmado sai só da fila (sem servidor)', async () => {
    mockRemoveByRequestId.mockReturnValue(true);
    const id = '22222222-2222-4222-8222-222222222222';
    scheduleDiaryDeletion({ kind: 'queue', clientRequestId: id, localDate: DAY });
    expect(mockHold).toHaveBeenCalledWith(id);
    jest.advanceTimersByTime(UNDO_WINDOW_MS);
    await flushPromises();
    expect(mockRemoveByRequestId).toHaveBeenCalledWith(id);
    expect(mockDeleteServerBlend).not.toHaveBeenCalled();
    expect(mockDeleteFoodLog).not.toHaveBeenCalled();
  });

  it('blend da fila que já tinha sido enviado: apaga o que chegou ao servidor', async () => {
    mockRemoveByRequestId.mockReturnValue(false);
    const id = '22222222-2222-4222-8222-222222222222';
    scheduleDiaryDeletion({ kind: 'queue', clientRequestId: id, localDate: DAY });
    await flushDiaryDeletions();
    expect(mockDeleteServerBlend).toHaveBeenCalledWith(id, DAY);
  });

  it('Desfazer de um item da fila solta o envio', () => {
    const id = '22222222-2222-4222-8222-222222222222';
    scheduleDiaryDeletion({ kind: 'queue', clientRequestId: id, localDate: DAY });
    undoDiaryDeletion(`queue:${id}`);
    expect(mockRelease).toHaveBeenCalledWith(id);
    expect(mockRemoveByRequestId).not.toHaveBeenCalled();
  });

  it('segundo plano / saída da tela confirma na hora (flush)', async () => {
    scheduleDiaryDeletion({ kind: 'food', id: 'f1', localDate: DAY });
    await flushDiaryDeletions();
    expect(mockDeleteFoodLog).toHaveBeenCalledWith('f1');
    expect(mockDismissToast).toHaveBeenCalled();
  });

  it('apagar outro item confirma o anterior na hora', async () => {
    scheduleDiaryDeletion({ kind: 'food', id: 'f1', localDate: DAY });
    scheduleDiaryDeletion({ kind: 'food', id: 'f2', localDate: DAY });
    await flushPromises();
    expect(mockDeleteFoodLog).toHaveBeenCalledWith('f1');
    expect(mockDeleteFoodLog).not.toHaveBeenCalledWith('f2');
  });

  it('depois de apagar, invalida as chaves do 5e (dia, período, perfil, missões, relatório e água/blend)', async () => {
    scheduleDiaryDeletion({ kind: 'water', id: 'w1', localDate: DAY });
    await flushDiaryDeletions();
    const invalidated = (queryClient.invalidateQueries as jest.Mock).mock.calls.map(
      ([filters]: [{ queryKey: unknown[] }]) => filters.queryKey,
    );
    expect(invalidated).toEqual(diaryInvalidationKeys([DAY], 'water'));
    expect(invalidated).toEqual(
      expect.arrayContaining([
        ['nutritionDay', DAY],
        ['nutritionHistory'],
        ['userProfile'],
        ['dailyMissions'],
        ['weeklyReportLatest'],
        ['weeklyReport'],
        ['hydrationToday'],
        ['hydrationHistory'],
      ]),
    );
    expect(diaryInvalidationKeys([DAY], 'food')).toEqual(
      expect.arrayContaining([['blendLogsToday'], ['blendHistory']]),
    );
  });
});
