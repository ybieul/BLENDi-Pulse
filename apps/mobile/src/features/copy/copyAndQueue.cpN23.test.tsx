// CP-N2.3 — App: copiar (grátis → paywall sem API; Pro → corpo certo; 403
// → paywall; sem internet → aviso), card "Igual a ontem?" (aparece / não
// aparece / dispensa por conta e dia), dias do seletor, aviso da fila (texto
// muda com relógio fixo; lista; "Tentar enviar agora") e Diário com
// registro rápido e água pendentes (sem duplicar com o servidor).

type MockStores = Map<string, string>;
function mockStore(): MockStores {
  const holder = globalThis as { __cpN23CopyStore?: MockStores };
  holder.__cpN23CopyStore ??= new Map();
  return holder.__cpN23CopyStore;
}

jest.mock('../../config/storage', () => ({
  createAppStorage: () => ({
    getString: (key: string) => mockStore().get(key),
    set: (key: string, value: string | number | boolean) => {
      mockStore().set(key, String(value));
    },
    delete: (key: string) => {
      mockStore().delete(key);
    },
  }),
}));
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
const mockCopyFoodLogs = jest.fn();
jest.mock('../../services/nutrition.service', () => ({
  copyFoodLogs: (...args: unknown[]) => mockCopyFoodLogs(...args) as unknown,
}));
jest.mock('../../services/hydration.service', () => ({ logWater: jest.fn() }));
// CP-N4.2 — offlineSubmit também envia o check de suplemento.
jest.mock('../../services/supplementStack.service', () => ({ checkSupplement: jest.fn(), uncheckSupplement: jest.fn() }));
jest.mock('../../hooks/useIsPro', () => ({ useIsPro: () => true, invalidateProStatus: jest.fn() }));
const mockTrackEvent = jest.fn();
jest.mock('../../services/analytics.service', () => ({ trackEvent: (...args: unknown[]) => mockTrackEvent(...args) as unknown }));
const mockShowToast = jest.fn();
jest.mock('../../utils/toast.events', () => ({ showToast: (...args: unknown[]) => mockShowToast(...args) as unknown }));
jest.mock('../../locales/i18n', () => ({
  __esModule: true,
  default: { t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key) },
}));
let mockOnline = true;
jest.mock('../../store/network.store', () => {
  const state = () => ({ isConnected: mockOnline, isInternetReachable: mockOnline });
  const useNetworkStore = (selector: (value: Record<string, unknown>) => unknown) => selector(state());
  useNetworkStore.getState = state;
  return { useNetworkStore };
});
let mockUser: { id: string; timezone: string } | null = { id: 'user-A', timezone: 'America/Sao_Paulo' };
jest.mock('../../store/auth.store', () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ user: mockUser }),
}));
jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
    locale: 'pt-BR',
  }),
}));
jest.mock('../../hooks/useFormatNumbers', () => ({ useFormatNumbers: () => ({ formatCount: (value: number) => String(value) }) }));
jest.mock('../../hooks/useDateFormat', () => ({
  useDateFormat: () => ({ formatTime: () => '10:00', formatDate: (value: string) => value }),
}));
const mockRequestQueueSync = jest.fn();
jest.mock('../../utils/queueSyncRequest.utils', () => ({ requestQueueSync: () => mockRequestQueueSync() as unknown }));

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';
import type { FoodLogResponse, HydrationLogEntry, LocalDate } from '@blendi/shared';

import { PendingQueueNotice } from '../../components/queue/PendingQueueNotice';
import { SameAsYesterdayCard } from '../../components/diary/SameAsYesterdayCard';
import { CopyDayPickerSheet, copyTargetDays } from '../../components/diary/CopyDayPickerSheet';
import { getTutorialBlockerCount, resetTutorialRegistryForTests } from '../tutorial/tutorialRegistry';
import {
  addPendingBlend,
  addPendingFoodLog,
  addPendingHydrationLog,
  clearAllPendingBlends,
  getPendingLogs,
} from '../../utils/pendingBlends.utils';
import { generateClientRequestId } from '../../utils/clientRequestId.utils';
import { buildMealGroups, dayHasFood, pendingWaterEntries } from '../diary/diaryDay.utils';
import { resetPendingBlendsSnapshotForTests, resetPendingLogsSnapshotForTests } from '../diary/usePendingBlends';
import { hasLateItems, visibleQueueItems } from '../queue/queueNotice.utils';
import { dismissSameAsYesterday, isSameAsYesterdayDismissed, summarizeYesterday } from './sameAsYesterday.utils';
import { runCopy } from './useCopyLogs';

const SP = 'America/Sao_Paulo';
const TODAY = '2026-12-15' as LocalDate;
const YESTERDAY = '2026-12-14' as LocalDate;

function log(overrides: Partial<FoodLogResponse> = {}): FoodLogResponse {
  return {
    id: 'l1',
    localDate: YESTERDAY,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ id: 'i', name: 'Arroz', calories: 130, protein: 3, carbs: 28, fat: 0 }],
    totals: { calories: 130, protein: 3, carbs: 28, fat: 0 },
    clientRequestId: 'c1',
    blendLogId: null,
    macroMismatch: false,
    createdAt: '2026-12-14T12:00:00.000Z',
    updatedAt: '2026-12-14T12:00:00.000Z',
    ...overrides,
  };
}

function toastMessage(): string | undefined {
  const calls = mockShowToast.mock.calls as Array<[{ message?: string }]>;
  return calls[0]?.[0]?.message;
}

function deps(overrides: Partial<Parameters<typeof runCopy>[1]> = {}) {
  return {
    // CP-R1 (ajuste 10): de onde veio a cópia (aqui, o Diário).
    entry: 'diary' as const,
    isPro: true,
    openPaywall: jest.fn(),
    onProRevoked: jest.fn(() => Promise.resolve()),
    invalidate: jest.fn(() => Promise.resolve()),
    clientRequestId: '3f2a1c9e-1b2c-4d3e-8f90-1234567890ab',
    ...overrides,
  };
}

beforeEach(() => {
  mockStore().clear();
  mockOnline = true;
  mockUser = { id: 'user-A', timezone: SP };
  mockCopyFoodLogs.mockReset();
  mockShowToast.mockReset();
  mockTrackEvent.mockReset();
  mockRequestQueueSync.mockReset();
  clearAllPendingBlends();
  resetPendingBlendsSnapshotForTests();
  resetPendingLogsSnapshotForTests();
});

describe('CP-N2.3 — copiar', () => {
  it('grátis: abre o paywall e NÃO chama a API', async () => {
    const d = deps({ isPro: false });
    await expect(runCopy({ fromDate: YESTERDAY, toDate: TODAY }, d)).resolves.toBe('paywall');
    expect(d.openPaywall).toHaveBeenCalledTimes(1);
    expect(mockCopyFoodLogs).not.toHaveBeenCalled();
  });

  it('Pro: chama a API com o corpo certo, avisa "Copiado", invalida o destino e manda meal_logged copy por cópia', async () => {
    mockCopyFoodLogs.mockResolvedValue({ foodLogs: [log(), log()], count: 2 });
    const d = deps();
    await expect(runCopy({ fromDate: YESTERDAY, toDate: TODAY, mealSlot: 'lunch' }, d)).resolves.toBe('copied');
    expect(mockCopyFoodLogs).toHaveBeenCalledWith({
      fromDate: YESTERDAY,
      toDate: TODAY,
      clientRequestId: d.clientRequestId,
      mealSlot: 'lunch',
    });
    expect(d.invalidate).toHaveBeenCalledWith(TODAY);
    expect(mockTrackEvent.mock.calls).toEqual([
      ['meal_logged', { source: 'copy', entry: 'diary' }],
      ['meal_logged', { source: 'copy', entry: 'diary' }],
    ]);
    expect(toastMessage()).toContain('copy.done');
  });

  it('sem internet: "Precisa de internet" e nada vai à API nem à fila', async () => {
    mockOnline = false;
    await expect(runCopy({ fromDate: YESTERDAY, toDate: TODAY }, deps())).resolves.toBe('offline');
    expect(mockCopyFoodLogs).not.toHaveBeenCalled();
    expect(getPendingLogs()).toEqual([]);
    expect(toastMessage()).toBe('copy.needsInternet');
  });

  it('403 plan/pro-required (assinatura venceu): relê o perfil e abre o paywall', async () => {
    mockCopyFoodLogs.mockRejectedValue(Object.assign(new Error('x'), { apiCode: 'plan/pro-required', status: 403 }));
    const d = deps();
    await expect(runCopy({ fromDate: YESTERDAY, toDate: TODAY }, d)).resolves.toBe('paywall');
    expect(d.onProRevoked).toHaveBeenCalled();
    expect(d.openPaywall).toHaveBeenCalled();
  });

  it('dias do seletor: hoje até hoje − 30, sem o dia de origem', () => {
    const days = copyTargetDays(TODAY, YESTERDAY);
    expect(days[0]).toBe(TODAY);
    expect(days).not.toContain(YESTERDAY);
    expect(days).toHaveLength(30);
    expect(days[days.length - 1]).toBe('2026-11-15');
  });
});

describe('CP-N2.3 — "Igual a ontem?"', () => {
  it('resumo só com eaten/deviated; nada copiável → null', () => {
    expect(summarizeYesterday([log(), log({ status: 'deviated' }), log({ status: 'skipped' })])).toEqual({ count: 2, kcal: 260 });
    expect(summarizeYesterday([log({ status: 'skipped' })])).toBeNull();
    expect(summarizeYesterday(undefined)).toBeNull();
  });

  it('hoje com comida (servidor ou fila) → card não aparece; só água → aparece', () => {
    expect(dayHasFood([], [], TODAY)).toBe(false);
    expect(dayHasFood([log({ localDate: TODAY })], [], TODAY)).toBe(true);
    addPendingHydrationLog({ amountMl: 250, clientRequestId: generateClientRequestId(), localDate: TODAY });
    expect(dayHasFood([], getPendingLogs(), TODAY)).toBe(false);
    addPendingFoodLog({ localDate: TODAY, mealSlot: 'lunch', clientRequestId: generateClientRequestId(), items: [{ name: 'x', calories: 1, protein: 0, carbs: 0, fat: 0 }] });
    expect(dayHasFood([], getPendingLogs(), TODAY)).toBe(true);
  });

  it('"Agora não" vale só para o dia e a conta', () => {
    dismissSameAsYesterday('user-A', TODAY);
    expect(isSameAsYesterdayDismissed('user-A', TODAY)).toBe(true);
    expect(isSameAsYesterdayDismissed('user-A', '2026-12-16' as LocalDate)).toBe(false);
    expect(isSameAsYesterdayDismissed('user-B', TODAY)).toBe(false);
  });

  it('card: grátis mostra cadeado e o leitor anuncia "Recurso Pro"; os botões chamam quem trata', () => {
    const onCopy = jest.fn();
    const onDismiss = jest.fn();
    render(<SameAsYesterdayCard summary={{ count: 3, kcal: 1500 }} isPro={false} isCopying={false} onCopy={onCopy} onDismiss={onDismiss} />);
    expect(screen.getByTestId('same-as-yesterday-copy').props.accessibilityLabel).toContain('copy.proLocked');
    fireEvent.press(screen.getByTestId('same-as-yesterday-copy'));
    fireEvent.press(screen.getByTestId('same-as-yesterday-dismiss'));
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('CP-N2.3 — Diário com pendentes', () => {
  it('registro rápido pendente entra na refeição gravada com a soma dos itens; o que o servidor já tem aparece uma vez', () => {
    const food = addPendingFoodLog({
      localDate: TODAY,
      mealSlot: 'dinner',
      clientRequestId: generateClientRequestId(),
      items: [
        { name: 'a', calories: 100, protein: 1, carbs: 2, fat: 3 },
        { name: 'b', calories: 50.04, protein: 1, carbs: 2, fat: 3 },
      ],
    });
    const groups = buildMealGroups([], getPendingLogs(), TODAY, new Set());
    const dinner = groups.find(group => group.mealSlot === 'dinner');
    expect(dinner?.rows).toHaveLength(1);
    expect(dinner?.rows[0]).toMatchObject({ kind: 'pending', totals: { calories: 150, protein: 2, carbs: 4, fat: 6 } });

    const already = buildMealGroups([log({ localDate: TODAY, clientRequestId: food.clientRequestId })], getPendingLogs(), TODAY, new Set());
    expect(already.flatMap(group => group.rows).map(row => row.kind)).toEqual(['food']);
  });

  it('água pendente: lista à parte, sem duplicar com o servidor e sem os escondidos (Desfazer)', () => {
    const first = addPendingHydrationLog({ amountMl: 250, clientRequestId: generateClientRequestId(), localDate: TODAY });
    const second = addPendingHydrationLog({ amountMl: 300, clientRequestId: generateClientRequestId(), localDate: TODAY });
    addPendingHydrationLog({ amountMl: 100, clientRequestId: generateClientRequestId(), localDate: YESTERDAY });
    const server: HydrationLogEntry[] = [{ id: 'h1', amountMl: 250, createdAt: '2026-12-15T12:00:00.000Z', clientRequestId: first.clientRequestId }];
    expect(pendingWaterEntries(getPendingLogs(), server, TODAY, new Set()).map(item => item.clientRequestId)).toEqual([second.clientRequestId]);
    expect(pendingWaterEntries(getPendingLogs(), [], TODAY, new Set([`queue:${second.clientRequestId}`]))).toHaveLength(1);
  });
});

describe('CP-N2.3 — aviso de fila parada', () => {
  it('regra com relógio fixo: ontem conta até 12:00; blend 35 h conta, 37 h não', () => {
    addPendingFoodLog({ localDate: YESTERDAY, mealSlot: 'lunch', clientRequestId: generateClientRequestId(), items: [{ name: 'x', calories: 1, protein: 0, carbs: 0, fat: 0 }] });
    const items = getPendingLogs();
    expect(hasLateItems(items, SP, new Date('2026-12-15T14:59:00.000Z'))).toBe(false);
    expect(hasLateItems(items, SP, new Date('2026-12-15T15:00:00.000Z'))).toBe(true);

    clearAllPendingBlends();
    addPendingBlend({
      recipeName: 'S', protein: 1, carbs: 1, fat: 1, calories: 10, blendiModel: 'Lite', durationSeconds: 30,
      clientRequestId: generateClientRequestId(), localDate: YESTERDAY, mealSlot: 'dinner', completedAt: '2026-12-15T02:00:00.000Z',
    });
    const blends = getPendingLogs();
    expect(hasLateItems(blends, SP, new Date('2026-12-16T13:00:00.000Z'))).toBe(false);
    expect(hasLateItems(blends, SP, new Date('2026-12-16T15:00:00.000Z'))).toBe(true);
  });

  it('item de outra conta não aparece no aviso', () => {
    const items = [{ ...addPendingHydrationLog({ amountMl: 1, clientRequestId: generateClientRequestId(), localDate: TODAY }), ownerId: 'user-B' }];
    expect(visibleQueueItems(items, 'user-A')).toEqual([]);
  });

  it('mostra a contagem, troca o texto quando algo não vai contar, lista e pede o envio', () => {
    jest.useFakeTimers({ now: new Date('2026-12-15T14:00:00.000Z') }); // 11:00 em SP
    try {
      addPendingFoodLog({ localDate: YESTERDAY, mealSlot: 'lunch', clientRequestId: generateClientRequestId(), items: [{ name: 'x', calories: 1, protein: 0, carbs: 0, fat: 0 }] });
      addPendingHydrationLog({ amountMl: 250, clientRequestId: generateClientRequestId(), localDate: TODAY });
      render(<PendingQueueNotice />);
      expect(screen.getByTestId('pending-queue-notice-text').props.children).toBe('queue.notice:{"count":2}');

      // 12:01 em SP: o de ontem já não conta (o aviso se refaz a cada minuto).
      act(() => {
        jest.setSystemTime(new Date('2026-12-15T15:01:00.000Z'));
        jest.advanceTimersByTime(60_000);
      });
      expect(screen.getByTestId('pending-queue-notice-text').props.children).toBe('queue.noticeLate');

      fireEvent.press(screen.getByTestId('pending-queue-notice'));
      expect(screen.getByTestId('pending-queue-notice-sheet')).toBeTruthy();
      fireEvent.press(screen.getByTestId('pending-queue-notice-send'));
      expect(mockRequestQueueSync).toHaveBeenCalledTimes(1);

      mockOnline = false;
      fireEvent.press(screen.getByTestId('pending-queue-notice-send'));
      expect(screen.getByTestId('pending-queue-notice-offline')).toBeTruthy();
      expect(mockRequestQueueSync).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('fila vazia: nada na tela', () => {
    render(<PendingQueueNotice />);
    expect(screen.queryByTestId('pending-queue-notice')).toBeNull();
  });
});

// CP-N3.5 — essas folhas não pausavam o tour (achado da análise do N3.5).
describe('CP-N3.5 — folhas pausam o tour', () => {
  beforeEach(() => {
    resetTutorialRegistryForTests();
  });

  it('CopyDayPickerSheet: aberta pausa o tour; fechada libera', () => {
    const props = { today: TODAY, fromDate: YESTERDAY, onPick: jest.fn(), onClose: jest.fn() };
    const view = render(<CopyDayPickerSheet visible {...props} />);
    expect(getTutorialBlockerCount()).toBe(1);
    view.rerender(<CopyDayPickerSheet visible={false} {...props} />);
    expect(getTutorialBlockerCount()).toBe(0);
  });

  it('PendingQueueNotice: a folha aberta pausa o tour; fechada libera', () => {
    addPendingHydrationLog({ amountMl: 250, clientRequestId: generateClientRequestId(), localDate: TODAY });
    render(<PendingQueueNotice />);
    expect(getTutorialBlockerCount()).toBe(0);
    fireEvent.press(screen.getByTestId('pending-queue-notice'));
    expect(getTutorialBlockerCount()).toBe(1);
    act(() => {
      (screen.UNSAFE_getByType(Modal).props as { onRequestClose: () => void }).onRequestClose();
    });
    expect(getTutorialBlockerCount()).toBe(0);
  });

  it('PendingQueueNotice: a fila esvazia com a folha aberta → o aviso some e libera o tour', () => {
    addPendingHydrationLog({ amountMl: 250, clientRequestId: generateClientRequestId(), localDate: TODAY });
    render(<PendingQueueNotice />);
    fireEvent.press(screen.getByTestId('pending-queue-notice'));
    expect(getTutorialBlockerCount()).toBe(1);
    act(() => {
      clearAllPendingBlends();
    });
    expect(screen.queryByTestId('pending-queue-notice')).toBeNull();
    expect(getTutorialBlockerCount()).toBe(0);
  });
});
