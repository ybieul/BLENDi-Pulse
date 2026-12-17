// CP-N3.3 (revisão independente) — Tela "Comi algo diferente":
//   • item 1: os itens iniciais nascem UMA vez — offline (alimento fora do
//     cache), editar a quantidade continua com a escala linear do servidor;
//   • item 6: aberta pelo card "Hoje" (returnTo 'Home'), sair da tela por
//     qualquer caminho (cabeçalho, voltar do Android) volta para a Home;
//   • item 7: sem "Carregando…" sem fim — refeição que saiu da dieta e dieta
//     do dia que só vem com internet têm estado próprio.

jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
    locale: 'en',
  }),
}));
jest.mock('../../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../../../hooks/useToday', () => ({ useToday: () => '2026-12-16' }));
jest.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { id: string; timezone: string; unitSystem: string } }) => unknown) =>
    selector({ user: { id: 'u1', timezone: 'America/Sao_Paulo', unitSystem: 'metric' } }),
}));
let mockOnline = true;
jest.mock('../../../store/network.store', () => {
  const state = () => ({ isConnected: mockOnline, isInternetReachable: mockOnline });
  const useNetworkStore = (selector: (value: Record<string, unknown>) => unknown) => selector(state());
  useNetworkStore.getState = state;
  return { useNetworkStore };
});
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => false, invalidateProStatus: jest.fn() }));
jest.mock('../../../utils/paywall.utils', () => ({ openPaywall: jest.fn() }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../components/ui/NumericKeyboardAccessory', () => ({
  ...jest.requireActual<object>('../../../components/ui/NumericKeyboardAccessory'),
  NumericKeyboardAccessory: () => null,
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<object>('@react-navigation/native'),
  useNavigation: () => ({}),
}));
jest.mock('../../../config/api', () => ({ api: {} }));
jest.mock('../api/dietPlan.service', () => ({ getDietPlan: jest.fn(() => new Promise(() => undefined)) }));
// O alimento nunca chega (offline): a conta usa a escala linear do servidor.
jest.mock('../api/userFoods.service', () => ({
  getUserFood: jest.fn(() => new Promise(() => undefined)),
  listUserFoods: jest.fn(() => new Promise(() => undefined)),
}));
const mockPlan = jest.fn();
jest.mock('../hooks/useDietPlan', () => ({ useDietPlan: () => ({ data: mockPlan() as unknown }) }));
const mockDayState = jest.fn();
jest.mock('../marking/useDietDay', () => ({
  ...jest.requireActual<object>('../marking/useDietDay'),
  useDietDayView: () => mockDayState() as unknown,
}));
const mockMarker = { tap: jest.fn(), markEaten: jest.fn(), markSkipped: jest.fn(), markDeviated: jest.fn(), unmark: jest.fn() };
jest.mock('../marking/useDietMealMarker', () => ({ useDietMealMarker: () => mockMarker }));

import { act, fireEvent, screen } from '@testing-library/react-native';
import { notifyManager } from '@tanstack/react-query';
import { DIET_DEFAULT_DAY_TYPE_ID, type DietDayResponse, type LocalDate } from '@blendi/shared';

import type { TrackStackScreenProps } from '../../../navigation/types';
import { buildDietDayView } from '../marking/dietDayView';
import { DietDeviationScreen } from './DietDeviationScreen';
import { foodFixture, makeNavigation, renderWithClient } from './dietScreensTestUtils';

const TODAY = '2026-12-16' as LocalDate;
const RICE = foodFixture();
const RICE_150 = { calories: 195, protein: 4.1, carbs: 42, fat: 0.5 };

const PLAN = {
  id: 'd'.repeat(24),
  activeFrom: TODAY,
  activeTo: null,
  meals: [
    {
      id: 'm1',
      name: 'Almoço',
      time: '12:30',
      mealSlot: 'lunch',
      options: [
        {
          id: 'o1',
          label: 'a',
          declaredTotals: null,
          totals: RICE_150,
          items: [
            {
              kind: 'food',
              id: 'i1',
              userFoodId: RICE.id,
              quantity: 150,
              unit: 'g',
              servingId: null,
              food: { name: RICE.name, brand: null, base: RICE.base, archived: false },
              nutrients: RICE_150,
              resolvedGrams: 150,
              resolvedMl: null,
              unresolved: null,
            },
          ],
        },
      ],
    },
  ],
};

function readyState() {
  const day: DietDayResponse = {
    localDate: TODAY,
    dietPlan: { id: PLAN.id, version: 1, revision: 1, activeFrom: TODAY, activeTo: null, status: 'active' },
    dayTypeId: DIET_DEFAULT_DAY_TYPE_ID,
    isPro: false,
    meals: [
      {
        id: 'm1',
        name: 'Almoço',
        time: '12:30',
        mealSlot: 'lunch',
        inDayType: true,
        referenceOptionId: 'o1',
        lastEatenOptionId: null,
        tapOptionId: 'o1',
        options: [{ id: 'o1', label: 'a', totals: RICE_150, totalsSource: 'items', markable: true }],
        mark: null,
      },
    ],
    unmatchedMarks: [],
  };
  return { status: 'ready', view: buildDietDayView({ day, source: 'server', pending: [], sending: new Map() }), plan: PLAN, refetch: jest.fn() };
}

// O React Query avisa os componentes num setTimeout(0) — fora do act() dos
// eventos (aviso "not wrapped in act"). Aqui, avisa na hora, dentro do act.
notifyManager.setScheduler(callback => callback());

type Props = TrackStackScreenProps<'DietDeviation'>;

function renderScreen(params: Record<string, unknown> = {}) {
  const navigation = makeNavigation();
  const parent = { navigate: jest.fn() };
  const route = { key: 'r', name: 'DietDeviation', params: { localDate: TODAY, mealId: 'm1', optionId: 'o1', ...params } };
  const utils = renderWithClient(
    <DietDeviationScreen navigation={{ ...navigation, getParent: () => parent } as unknown as Props['navigation']} route={route as Props['route']} />,
  );
  return { ...utils, navigation, parent };
}

let cleanup: (() => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  mockOnline = true;
  mockPlan.mockReturnValue(PLAN);
  mockDayState.mockReturnValue(readyState());
});

afterEach(() => {
  cleanup?.();
  cleanup = null;
});

describe('CP-N3.3 (revisão) — "Comi algo diferente"', () => {
  it('item 1: offline, editar a quantidade segue a escala linear do servidor (itens iniciais estáveis)', () => {
    mockOnline = false;
    const { queryClient } = renderScreen();
    cleanup = () => queryClient.clear();
    expect(screen.getAllByText(/\b195\b/).length).toBeGreaterThan(0);
    fireEvent.changeText(screen.getByTestId(/^diet-deviation-items-item-.+-quantity$/), '300');
    expect(screen.getAllByText(/\b390\b/).length).toBeGreaterThan(0);
    fireEvent.press(screen.getByTestId('diet-deviation-save'));
    expect(mockMarker.markDeviated).toHaveBeenCalledTimes(1);
    const input = (mockMarker.markDeviated.mock.calls[0] as [unknown, string, { totals: { calories: number } }])[2];
    expect(input.totals.calories).toBe(390);
  });

  it('item 6: aberta pelo card "Hoje", sair da pilha (cabeçalho ou Android) volta para a Home', () => {
    const { parent, unmount, queryClient } = renderScreen({ returnTo: 'Home' });
    cleanup = () => queryClient.clear();
    expect(parent.navigate).not.toHaveBeenCalled();
    act(() => unmount());
    expect(parent.navigate).toHaveBeenCalledWith('Home');
  });

  it('item 6: aberta pelo Diário (sem returnTo), sair não mexe na aba', () => {
    const { parent, unmount, queryClient } = renderScreen();
    cleanup = () => queryClient.clear();
    act(() => unmount());
    expect(parent.navigate).not.toHaveBeenCalled();
  });

  it('item 7: refeição que saiu da dieta deste dia → estado próprio, não "Carregando…"', () => {
    mockPlan.mockReturnValue({ ...PLAN, meals: [] });
    const { queryClient } = renderScreen();
    cleanup = () => queryClient.clear();
    expect(screen.getByTestId('diet-deviation-mealGone')).toBeTruthy();
    expect(screen.getByText('deviation.mealGone')).toBeTruthy();
    expect(screen.queryByText('deviation.loading')).toBeNull();
  });

  it('item 7: dieta de outro dia sem internet → "Precisa de internet"; com internet, carregando', () => {
    mockOnline = false;
    mockPlan.mockReturnValue(undefined);
    mockDayState.mockReturnValue({ status: 'loading', view: null, plan: undefined, refetch: jest.fn() });
    const offline = renderScreen();
    expect(screen.getByTestId('diet-deviation-needsInternet')).toBeTruthy();
    expect(screen.getByText('deviation.needsInternet')).toBeTruthy();
    offline.queryClient.clear();
    offline.unmount();

    mockOnline = true;
    const online = renderScreen();
    cleanup = () => online.queryClient.clear();
    expect(screen.getByTestId('diet-deviation-loading')).toBeTruthy();
  });
});
