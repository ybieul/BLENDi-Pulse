// CP-N4.1 — Dia antigo no Diário: fora da janela de escrita abre só para
// consulta (nada que grave), fora do plano mostra o convite, e o limite de
// navegação segue o plano.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  BACKDATE_MAX_DAYS,
  PLAN_PRO_REQUIRED_CODE,
  addDays,
  progressPeriodSpan,
  type FoodLogResponse,
  type LocalDate,
  type NutritionDayResponse,
} from '@blendi/shared';

const TODAY = '2026-12-28' as LocalDate;
const LAST_WRITABLE = addDays(TODAY, -BACKDATE_MAX_DAYS);
const OLD = addDays(LAST_WRITABLE, -1);

let mockIsPro = true;
const mockDietPlan = jest.fn<void, unknown[]>();
jest.mock('../../features/diet/marking/useDiaryDietPlan', () => ({
  useDiaryDietPlan: (...args: unknown[]) => {
    mockDietPlan(...args);
    return { renderPlanned: () => null, dietRow: () => null, sheet: null, unmarkPending: () => undefined };
  },
}));
jest.mock('../../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => 'light' }));
jest.mock('../../hooks/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key, locale: 'pt-BR' }) }));
jest.mock('../../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro, invalidateProStatus: jest.fn() }));
jest.mock('../../hooks/useUnits', () => ({ useUnits: () => ({ displayVolume: (ml: number) => `${ml} ml`, displayHydration: (ml: number) => `${ml} ml` }) }));
jest.mock('../../store/auth.store', () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ user: { id: 'u1', timezone: 'America/Sao_Paulo' } }),
}));
jest.mock('../../features/copy/useCopyLogs', () => ({ useCopyLogs: () => ({ copy: jest.fn(), isCopying: false, isPro: mockIsPro }) }));
jest.mock('../../features/copy/sameAsYesterday.utils', () => ({
  dismissSameAsYesterday: jest.fn(), isSameAsYesterdayDismissed: () => true, summarizeYesterday: () => null,
}));
jest.mock('../../features/diary/usePendingBlends', () => ({ usePendingLogs: () => [] }));
jest.mock('../../features/diary/diaryUndo', () => ({
  diaryItemKey: (item: { kind: string; id?: string }) => `${item.kind}:${item.id ?? ''}`,
  scheduleDiaryDeletion: jest.fn(),
  useHiddenDiaryKeys: () => new Set<string>(),
}));
jest.mock('../../features/tutorial/TutorialAnchor', () => ({ TutorialAnchor: ({ children }: { children: ReactNode }) => children }));
jest.mock('../../features/tutorial/useTutorialScrollRef', () => ({ useTutorialScrollRef: () => ({ current: null }) }));
jest.mock('../../utils/offlineSubmit.utils', () => ({ isOfflineNow: () => false, logWaterOrQueue: jest.fn(), toggleSupplementOrQueue: jest.fn() }));
jest.mock('../../utils/pendingBlends.utils', () => ({
  pendingLogType: () => 'blend',
  isPendingLogOfCurrentAccount: () => true,
  isPendingMealLog: () => true,
  getPendingSupplementChecks: () => [],
}));
jest.mock('../../utils/toast.events', () => ({ showToast: jest.fn() }));
jest.mock('../queue/PendingQueueNotice', () => ({ PendingQueueNotice: () => null }));
jest.mock('../track/MyStackSection', () => ({ MyStackSection: () => null }));
jest.mock('./DiaryEditSheet', () => ({ DiaryEditSheet: () => null }));
jest.mock('./CopyDayPickerSheet', () => ({ CopyDayPickerSheet: () => null }));
jest.mock('./DiarySummaryCard', () => ({ DiarySummaryCard: () => null }));
jest.mock('../track/HydrationSection', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View: MockView } = require('react-native') as typeof import('react-native');
  return { HydrationSection: () => <MockView testID="hydration-section" /> };
});
jest.mock('../ui', () => ({ RecipeCardSkeleton: () => null }));
jest.mock('../../hooks/useSupplementStack', () => ({
  supplementStackKey: (date: string) => ['supplementStack', date],
  useSupplementStack: () => ({ data: [], isRefetching: false, refetch: jest.fn(), isPlaceholderData: false }),
}));
jest.mock('../../services/supplementStack.service', () => ({
  checkSupplement: jest.fn(), uncheckSupplement: jest.fn(), SupplementStackServiceError: class extends Error {},
}));
const mockHydrationWeek = jest.fn(() => Promise.resolve({ dailyBreakdown: [] }));
jest.mock('../../services/hydration.service', () => ({
  getHydrationHistory: () => mockHydrationWeek(), HydrationServiceError: class extends Error {},
}));
const mockGetDay = jest.fn<Promise<NutritionDayResponse>, [LocalDate]>();
jest.mock('../../services/nutrition.service', () => ({ getNutritionDay: (date: LocalDate) => mockGetDay(date) }));

import { DiaryDayView } from './DiaryDayView';

notifyManager.setScheduler(callback => act(callback));

function dayOf(localDate: LocalDate): NutritionDayResponse {
  const log = {
    id: 'l1', localDate, mealSlot: 'lunch', source: 'manual', status: 'eaten', items: [{ id: 'i', name: 'Arroz' }],
    totals: { calories: 100, protein: 1, carbs: 1, fat: 1 }, clientRequestId: 'r1', createdAt: `${localDate}T12:00:00.000Z`,
  } as unknown as FoodLogResponse;
  return {
    localDate, logs: [log], totals: { calories: 100, protein: 1, carbs: 1, fat: 1 }, targets: { calories: 2000 },
    hydration: { totalMl: 300, targetMl: 2000, entries: [{ id: 'w1', amountMl: 300, createdAt: `${localDate}T12:00:00.000Z` }] },
    supplements: { taken: 1, planned: 2 },
  } as unknown as NutritionDayResponse;
}

const onUnlock = jest.fn();
let client: QueryClient;
async function open(date: LocalDate) {
  render(
    <QueryClientProvider client={client}>
      <DiaryDayView today={TODAY} dateRequest={{ date }} onManageStack={jest.fn()} onUnlockHistory={onUnlock} />
    </QueryClientProvider>,
  );
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockIsPro = true;
  mockGetDay.mockImplementation(date => Promise.resolve(dayOf(date)));
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
});
afterEach(() => client.clear());

const WRITE_CONTROLS = ['diary-add-lunch', 'diary-meal-options-lunch', 'diary-copy-day', 'hydration-section'];
const actionsOf = (testID: string) =>
  (screen.getByTestId(testID).props.accessibilityActions as Array<{ name: string }>).map(action => action.name);

describe('CP-N4.1 — dia antigo', () => {
  it('fora da janela de escrita: mostra os registros e nenhum controle que grava', async () => {
    await open(OLD);
    expect(screen.getByTestId('diary-read-only')).toBeTruthy();
    expect(screen.getByText('Arroz')).toBeTruthy();
    for (const id of WRITE_CONTROLS) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByText('diary.supplements.manage')).toBeNull();
    expect(screen.getByTestId('diary-past-water')).toBeTruthy();
    expect(actionsOf('diary-row-food:l1')).toEqual([]);
    expect(actionsOf('diary-water-w1')).toEqual([]);
    expect(mockDietPlan).toHaveBeenLastCalledWith(OLD, TODAY, { readOnly: true });
    expect(mockHydrationWeek).not.toHaveBeenCalled();
  });

  it('último dia da janela: tudo continua editável, no grátis também', async () => {
    mockIsPro = false;
    await open(LAST_WRITABLE);
    expect(screen.queryByTestId('diary-read-only')).toBeNull();
    for (const id of WRITE_CONTROLS) expect(screen.getByTestId(id)).toBeTruthy();
    expect(actionsOf('diary-row-food:l1')).toEqual(['edit', 'delete']);
  });

  it('já abre no dia pedido, sem buscar hoje antes', async () => {
    await open(OLD);
    expect(mockGetDay.mock.calls.map(([date]) => date)).toEqual([OLD]);
  });

  it('Pro anda para trás até onde o Progresso mostra; grátis para no limite do plano', async () => {
    const oldest = progressPeriodSpan(90, TODAY).from;
    await open(addDays(oldest, -10));
    expect(mockGetDay).toHaveBeenCalledWith(oldest);
    screen.unmount();
    mockGetDay.mockClear();
    mockIsPro = false;
    await open(addDays(oldest, -10));
    expect(mockGetDay).toHaveBeenCalledWith(LAST_WRITABLE);
    expect(screen.getByTestId('diary-date-previous').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('403 do plano: convite do histórico em vez de "erro ao carregar"', async () => {
    mockGetDay.mockRejectedValue(Object.assign(new Error('x'), { apiCode: PLAN_PRO_REQUIRED_CODE, status: 403 }));
    await open(OLD);
    expect(await screen.findByTestId('diary-day-locked', {}, { timeout: 4000 })).toBeTruthy();
    fireEvent.press(screen.getByTestId('locked-overlay'));
    expect(onUnlock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('diary-day-error')).toBeNull();
  });
});
