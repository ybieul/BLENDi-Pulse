// CP-N3.2 (Tarefa 4) — FoodPicker: busca com debounce (DIET_SEARCH_DEBOUNCE_MS),
// termo que normaliza vazio (só emoji/símbolos) não chama a API, "Criar novo alimento" e volta com
// o alimento já escolhido, unidades filtradas pela decisão 4 (100 g sem
// densidade não mostra xícara; per_100ml mostra; per_unit sem peso só
// unidade/fatia; porções pelo rótulo), padrão oz no imperial e entrega pelo
// canal de requestId.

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
jest.mock('../../../hooks/useToday', () => ({ useToday: () => '2026-12-16' }));
let mockUnitSystem: 'metric' | 'imperial' = 'metric';
jest.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { timezone: string; unitSystem: string } }) => unknown) =>
    selector({ user: { timezone: 'America/Sao_Paulo', unitSystem: mockUnitSystem } }),
}));
const mockIsPro = jest.fn(() => false);
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro(), invalidateProStatus: jest.fn() }));
const mockOpenPaywall = jest.fn<void, unknown[]>();
jest.mock('../../../utils/paywall.utils', () => ({ openPaywall: (...args: unknown[]) => {
    mockOpenPaywall(...args);
  },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../components/ui/NumericKeyboardAccessory', () => ({
  ...jest.requireActual<object>('../../../components/ui/NumericKeyboardAccessory'),
  NumericKeyboardAccessory: () => null,
}));
// useDietPaywall lê a navegação pelo contexto: aqui basta um objeto (o openPaywall é falso).
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<object>('@react-navigation/native'),
  useNavigation: () => ({}),
}));
// Sem rede: os serviços são falsos (e o config/api não exige a URL).
jest.mock('../../../config/api', () => ({ api: {} }));
jest.mock('../api/userFoods.service', () => ({
  listUserFoods: jest.fn(),
  getUserFood: jest.fn(),
  createUserFood: jest.fn(),
  updateUserFood: jest.fn(),
  archiveUserFood: jest.fn(),
}));

import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import {
  DIET_LIST_MIN_LENGTH,
  DIET_SEARCH_DEBOUNCE_MS,
  FREE_USER_FOODS,
  type UserFoodListResponse,
  type UserFoodResponse,
} from '@blendi/shared';

import type { TrackStackScreenProps } from '../../../navigation/types';
import { getUserFood, listUserFoods, type UserFoodListParams } from '../api/userFoods.service';
import { clearFoodPickerResults, useFoodPickerResult, type FoodPickerResult, type FoodPickerTarget } from '../model/foodPickerResult';
import { foodFixture, listResponse, makeNavigation, renderWithClient } from './dietScreensTestUtils';
import { FoodPickerScreen } from './FoodPickerScreen';

const listMock = listUserFoods as jest.MockedFunction<typeof listUserFoods>;
const getMock = getUserFood as jest.MockedFunction<typeof getUserFood>;

const RICE = foodFixture({ servings: [{ id: 'colher', label: 'Colher cheia', grams: 25, ml: null }] });
const JUICE = foodFixture({ id: 'b'.repeat(24), name: 'Suco', base: 'per_100ml', calories: 45 });
const EGG = foodFixture({ id: 'e'.repeat(24), name: 'Ovo', base: 'per_unit', calories: 70 });

const TARGET: FoodPickerTarget = { kind: 'savedMeal', requestId: 'req-1' };

function mockFoods(foods: UserFoodResponse[], count = foods.length) {
  listMock.mockImplementation((params: UserFoodListParams = {}) =>
    Promise.resolve(
      (params.limit === DIET_LIST_MIN_LENGTH ? listResponse([], 'userFoods', count) : listResponse(foods, 'userFoods')) as UserFoodListResponse,
    ),
  );
}

function searchCalls(): Array<string | undefined> {
  return listMock.mock.calls.filter(([params]) => params?.limit !== DIET_LIST_MIN_LENGTH).map(([params]) => params?.search);
}

function Listener({ onResult }: { onResult: (result: FoodPickerResult) => void }) {
  useFoodPickerResult(TARGET.requestId, onResult);
  return null;
}

function renderPicker(params: { createdUserFoodId?: string } = {}, onResult = jest.fn()) {
  const navigation = makeNavigation();
  const props = (extra: { createdUserFoodId?: string }) =>
    ({ navigation, route: { key: 'fp', name: 'FoodPicker', params: { target: TARGET, ...extra } } }) as unknown as TrackStackScreenProps<'FoodPicker'>;
  const view = renderWithClient(
    <>
      <Listener onResult={onResult} />
      <FoodPickerScreen {...props(params)} />
    </>,
  );
  const rerender = (extra: { createdUserFoodId?: string }) =>
    view.rerenderWithClient(
      <>
        <Listener onResult={onResult} />
        <FoodPickerScreen {...props(extra)} />
      </>,
    );
  return { ...view, navigation, onResult, rerender };
}

async function choose(food: UserFoodResponse) {
  await waitFor(() => expect(screen.getByTestId(`food-picker-item-${food.id}-open`)).toBeTruthy());
  fireEvent.press(screen.getByTestId(`food-picker-item-${food.id}-open`));
  await waitFor(() => expect(screen.getByTestId('food-picker-amount')).toBeTruthy());
}

function isSelected(testID: string): boolean {
  return Boolean((screen.getByTestId(testID).props as { accessibilityState?: { selected?: boolean } }).accessibilityState?.selected);
}

beforeEach(() => {
  jest.clearAllMocks();
  clearFoodPickerResults();
  mockUnitSystem = 'metric';
  mockIsPro.mockReturnValue(false);
  mockFoods([RICE, JUICE, EGG]);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('CP-N3.2 — FoodPicker: busca', () => {
  it('debounce: só busca o termo depois de DIET_SEARCH_DEBOUNCE_MS', async () => {
    jest.useFakeTimers();
    renderPicker();
    await waitFor(() => expect(searchCalls()).toEqual([undefined]));

    fireEvent.changeText(screen.getByTestId('food-picker-search'), 'arr');
    await act(async () => {
      await Promise.resolve();
      jest.advanceTimersByTime(DIET_SEARCH_DEBOUNCE_MS - 1);
    });
    expect(searchCalls()).not.toContain('arr');

    await act(async () => {
      await Promise.resolve();
      jest.advanceTimersByTime(1);
    });
    await waitFor(() => expect(searchCalls()).toContain('arr'));
  });

  // "½" NÃO entra aqui: com a D9 (NFKD) ele vira "1 2" e é pesquisável.
  it('termo que normaliza vazio ("😀", "!!!") NÃO chama a busca e mostra a dica', async () => {
    jest.useFakeTimers();
    renderPicker();
    await waitFor(() => expect(searchCalls()).toEqual([undefined]));

    for (const term of ['😀', '!!!']) {
      fireEvent.changeText(screen.getByTestId('food-picker-search'), term);
      await act(async () => {
        await Promise.resolve();
        jest.advanceTimersByTime(DIET_SEARCH_DEBOUNCE_MS);
      });
      expect(screen.getByText('errors.validation.name_not_searchable')).toBeTruthy();
    }
    expect(searchCalls()).toEqual([undefined]);
  });

  it('"Criar novo alimento" abre o formulário com returnTo e volta com o alimento já escolhido', async () => {
    const { navigation, rerender, onResult } = renderPicker();
    await waitFor(() => expect(screen.getByTestId(`food-picker-item-${RICE.id}-open`)).toBeTruthy());
    fireEvent.press(screen.getByTestId('food-picker-create'));
    expect(navigation.navigate).toHaveBeenCalledWith('UserFoodForm', { returnTo: 'FoodPicker' });

    const created = foodFixture({ id: 'f'.repeat(24), name: 'Pão novo' });
    getMock.mockResolvedValue(created);
    rerender({ createdUserFoodId: created.id });
    await waitFor(() => expect(screen.getByTestId('food-picker-amount-name').props.children).toBe('Pão novo'));
    expect(navigation.setParams).toHaveBeenCalledWith({ createdUserFoodId: undefined });

    fireEvent.changeText(screen.getByTestId('food-picker-quantity'), '50');
    fireEvent.press(screen.getByTestId('food-picker-confirm'));
    expect(onResult).toHaveBeenCalledWith({ food: created, quantity: 50, unit: 'g' });
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('criar no limite do grátis abre o paywall quota_exhausted (não o formulário)', async () => {
    mockFoods([RICE], FREE_USER_FOODS);
    const { navigation } = renderPicker();
    await waitFor(() => expect(screen.getByTestId('food-picker-create-lock')).toBeTruthy());
    fireEvent.press(screen.getByTestId('food-picker-create'));
    expect(mockOpenPaywall).toHaveBeenCalledWith(expect.anything(), 'quota_exhausted');
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});

describe('CP-N3.2 — FoodPicker: quantidade e unidade (decisão 4)', () => {
  it('100 g sem densidade: g/oz e a porção pelo rótulo; sem xícara, ml, unidade', async () => {
    renderPicker();
    await choose(RICE);
    expect(screen.getByTestId('food-picker-unit-g')).toBeTruthy();
    expect(screen.getByTestId('food-picker-unit-oz')).toBeTruthy();
    expect(screen.queryByTestId('food-picker-unit-cup')).toBeNull();
    expect(screen.queryByTestId('food-picker-unit-ml')).toBeNull();
    expect(screen.queryByTestId('food-picker-unit-unit')).toBeNull();
    expect(screen.getByTestId('food-picker-unit-serving:colher')).toBeTruthy();
    expect(screen.getByText('Colher cheia')).toBeTruthy();
    // Padrão pela conta (métrico → g).
    expect(isSelected('food-picker-unit-g')).toBe(true);
  });

  it('per_100ml mostra xícara (volume); padrão ml no métrico', async () => {
    renderPicker();
    await choose(JUICE);
    expect(screen.getByTestId('food-picker-unit-cup')).toBeTruthy();
    expect(screen.getByTestId('food-picker-unit-ml')).toBeTruthy();
    expect(screen.queryByTestId('food-picker-unit-g')).toBeNull();
    expect(isSelected('food-picker-unit-ml')).toBe(true);
  });

  it('per_unit sem peso: só unidade/fatia', async () => {
    renderPicker();
    await choose(EGG);
    expect(screen.getByTestId('food-picker-unit-unit')).toBeTruthy();
    expect(screen.getByTestId('food-picker-unit-slice')).toBeTruthy();
    for (const unit of ['g', 'oz', 'ml', 'cup']) expect(screen.queryByTestId(`food-picker-unit-${unit}`)).toBeNull();
  });

  it('imperial: padrão oz', async () => {
    mockUnitSystem = 'imperial';
    renderPicker();
    await choose(RICE);
    expect(isSelected('food-picker-unit-oz')).toBe(true);
  });

  it('quantidade ≤ 0 ou vazia: mensagem própria e não entrega; porção entrega servingId', async () => {
    const { onResult, navigation } = renderPicker();
    await choose(RICE);
    fireEvent.press(screen.getByTestId('food-picker-confirm'));
    expect(screen.getByTestId('food-picker-quantity-error').props.children).toBe('diet.errors.quantityPositive');
    fireEvent.changeText(screen.getByTestId('food-picker-quantity'), '0');
    fireEvent.press(screen.getByTestId('food-picker-confirm'));
    expect(onResult).not.toHaveBeenCalled();

    fireEvent.changeText(screen.getByTestId('food-picker-quantity'), '2');
    fireEvent.press(screen.getByTestId('food-picker-unit-serving:colher'));
    fireEvent.press(screen.getByTestId('food-picker-confirm'));
    expect(onResult).toHaveBeenCalledWith({ food: RICE, quantity: 2, unit: 'serving', servingId: 'colher' });
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('B2: toque duplo em "Adicionar" entrega UMA vez (um item só no editor)', async () => {
    const { onResult, navigation } = renderPicker();
    await choose(RICE);
    fireEvent.changeText(screen.getByTestId('food-picker-quantity'), '80');
    fireEvent.press(screen.getByTestId('food-picker-confirm'));
    fireEvent.press(screen.getByTestId('food-picker-confirm'));
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });
});
