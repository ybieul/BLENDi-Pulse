// CP-N3.3 (Tarefa 5, G4) — Tela "Comi algo diferente" (DietDeviationScreen):
//   • começa pelos itens da opção; editar a quantidade muda o total AO VIVO;
//   • tirar item; sem itens não salva;
//   • adicionar um "total" avulso junto com o alimento (G4: pode misturar);
//   • salvar envia a marcação 'deviated' com os itens e o total do aparelho;
//   • toque duplo em Salvar marca uma vez só;
//   • refeição que não existe mais na dieta: estado próprio (sem "Carregando…" sem fim).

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
jest.mock('../../../store/network.store', () => {
  const state = () => ({ isConnected: true, isInternetReachable: true });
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
// O alimento vem do cache (setQueryData); a busca fica no ar — resolver com
// undefined fora do act() gerava erro do React Query e aviso de act.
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
import { dietQueryKeys } from '../hooks/dietQueryKeys';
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

function renderScreen() {
  const navigation = makeNavigation();
  const route = { key: 'r', name: 'DietDeviation', params: { localDate: TODAY, mealId: 'm1', optionId: 'o1' } };
  const utils = renderWithClient(
    <DietDeviationScreen navigation={{ ...navigation, getParent: () => undefined } as unknown as Props['navigation']} route={route as Props['route']} />,
  );
  // O alimento já no cache: a conta ao vivo é a do aparelho (computeItemNutrients).
  act(() => {
    utils.queryClient.setQueryData(dietQueryKeys.userFood(RICE.id), RICE);
  });
  return { ...utils, navigation };
}

type DeviatedInput = { optionId: string | null; items: Array<Record<string, unknown>>; totals: { calories: number }; computed: boolean };
const deviatedInput = (call = 0) => (mockMarker.markDeviated.mock.calls[call] as [unknown, string, DeviatedInput])[2];

beforeEach(() => {
  jest.clearAllMocks();
  mockPlan.mockReturnValue(PLAN);
  mockDayState.mockReturnValue(readyState());
});

describe('CP-N3.3 — "Comi algo diferente"', () => {
  it('editar a quantidade muda o total ao vivo; salvar manda deviated com os itens e o total', () => {
    const { navigation } = renderScreen();
    const quantity = screen.getByTestId(/^diet-deviation-items-item-.+-quantity$/);
    fireEvent.changeText(quantity, '300');
    expect(screen.getAllByText(/\b390\b/).length).toBeGreaterThan(0);
    fireEvent.press(screen.getByTestId('diet-deviation-save'));
    expect(mockMarker.markDeviated).toHaveBeenCalledTimes(1);
    const [view, localDate] = mockMarker.markDeviated.mock.calls[0] as [{ meal: { id: string } }, string];
    expect(view.meal.id).toBe('m1');
    expect(localDate).toBe(TODAY);
    const input = deviatedInput();
    expect(input.optionId).toBe('o1');
    expect(input.items).toEqual([expect.objectContaining({ kind: 'food', userFoodId: RICE.id, quantity: 300, unit: 'g' })]);
    expect(input.totals.calories).toBe(390);
    expect(input.computed).toBe(true);
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('tirar o único item: salvar avisa e não marca', () => {
    renderScreen();
    fireEvent.press(screen.getByTestId(/^diet-deviation-items-item-.+-remove$/));
    fireEvent.press(screen.getByTestId('diet-deviation-save'));
    expect(screen.getByTestId('diet-deviation-error').props.children).toBe('deviation.errors.empty');
    expect(mockMarker.markDeviated).not.toHaveBeenCalled();
  });

  it('G4 — total avulso junto com o alimento: os dois vão na marcação e somam no total', () => {
    renderScreen();
    fireEvent.press(screen.getByTestId('diet-deviation-add-total'));
    fireEvent.changeText(screen.getByTestId('diet-deviation-total-name'), 'Sobremesa');
    fireEvent.changeText(screen.getByTestId('diet-deviation-total-calories'), '200');
    fireEvent.changeText(screen.getByTestId('diet-deviation-total-protein'), '5');
    fireEvent.press(screen.getByTestId('diet-deviation-total-add'));
    expect(screen.queryByTestId('diet-deviation-total-form')).toBeNull();
    expect(screen.getAllByText(/\b395\b/).length).toBeGreaterThan(0);
    fireEvent.press(screen.getByTestId('diet-deviation-save'));
    const input = deviatedInput();
    expect(input.items).toEqual([
      expect.objectContaining({ kind: 'food', userFoodId: RICE.id }),
      expect.objectContaining({ kind: 'total', name: 'Sobremesa', calories: 200, protein: 5 }),
    ]);
    expect(input.totals.calories).toBe(395);
  });

  it('total avulso sem nome não entra', () => {
    renderScreen();
    fireEvent.press(screen.getByTestId('diet-deviation-add-total'));
    fireEvent.changeText(screen.getByTestId('diet-deviation-total-calories'), '200');
    fireEvent.press(screen.getByTestId('diet-deviation-total-add'));
    expect(screen.getByTestId('diet-deviation-error').props.children).toBe('deviation.errors.totalInvalid');
    expect(screen.getByTestId('diet-deviation-total-form')).toBeTruthy();
  });

  // save() tem trava síncrona (savedRef): o segundo toque não marca de novo.
  it('toque duplo em Salvar marca uma vez só', () => {
    renderScreen();
    const save = screen.getByTestId('diet-deviation-save');
    const onPress = (save.props as { onClick: (event: unknown) => void }).onClick;
    act(() => {
      onPress({ stopPropagation: () => undefined });
      onPress({ stopPropagation: () => undefined });
    });
    expect(mockMarker.markDeviated).toHaveBeenCalledTimes(1);
  });

  it('a refeição não existe mais na dieta: estado próprio, sem formulário', () => {
    mockPlan.mockReturnValue({ ...PLAN, meals: [] });
    renderScreen();
    expect(screen.queryByTestId('diet-deviation-screen')).toBeNull();
    expect(screen.getByTestId('diet-deviation-mealGone')).toBeTruthy();
  });
});
