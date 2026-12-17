// CP-N3.2 (Tarefa 6) — Refeições salvas: cota ("N de FREE_SAVED_MEALS"; no
// limite criar → paywall quota_exhausted), editor com itens (DietItemsEditor:
// alimento pelo canal do FoodPicker ou o total), 403 data.limit 'saved_meals'
// → paywall mantendo o rascunho, PATCH só com os itens (sem ids locais).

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
jest.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { timezone: string; unitSystem: string } }) => unknown) =>
    selector({ user: { timezone: 'America/Sao_Paulo', unitSystem: 'metric' } }),
}));
const mockIsPro = jest.fn(() => false);
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro(), invalidateProStatus: jest.fn() }));
const mockOpenPaywall = jest.fn<void, unknown[]>();
jest.mock('../../../utils/paywall.utils', () => ({ openPaywall: (...args: unknown[]) => {
    mockOpenPaywall(...args);
  },
}));
jest.mock('../../../utils/toast.events', () => ({ showToast: jest.fn(), dismissToastByKey: jest.fn() }));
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
jest.mock('../hooks/useRequireOnline', () => ({
  useRequireOnline: () => () => true,
  useIsOnline: () => true,
  isDietOffline: () => false,
}));
jest.mock('../../../config/api', () => ({ api: {} }));
// dietUndo usa o i18n fora do React (rótulo "Desfazer"): chave crua basta aqui.
jest.mock('../../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../api/savedMeals.service', () => ({
  listSavedMeals: jest.fn(),
  getSavedMeal: jest.fn(),
  createSavedMeal: jest.fn(),
  updateSavedMeal: jest.fn(),
  deleteSavedMeal: jest.fn(),
}));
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
  FREE_SAVED_MEALS,
  caloriesFromMacros,
  type SavedMealListResponse,
} from '@blendi/shared';

import type { TrackStackScreenProps } from '../../../navigation/types';
import { DietServiceError } from '../api/dietServiceError';
import { createSavedMeal, getSavedMeal, listSavedMeals, updateSavedMeal, type SavedMealListParams } from '../api/savedMeals.service';
import { getUserFood } from '../api/userFoods.service';
import { clearFoodPickerResults, deliverFoodPickerResult, type FoodPickerTarget } from '../model/foodPickerResult';
import { foodFixture, listResponse, makeNavigation, renderWithClient, savedMealFixture } from './dietScreensTestUtils';
import { SavedMealEditorScreen } from './SavedMealEditorScreen';
import { SavedMealsScreen } from './SavedMealsScreen';

const listMock = listSavedMeals as jest.MockedFunction<typeof listSavedMeals>;
const getMock = getSavedMeal as jest.MockedFunction<typeof getSavedMeal>;
const createMock = createSavedMeal as jest.MockedFunction<typeof createSavedMeal>;
const updateMock = updateSavedMeal as jest.MockedFunction<typeof updateSavedMeal>;
const getFoodMock = getUserFood as jest.MockedFunction<typeof getUserFood>;

const MEAL = savedMealFixture();
const RICE = foodFixture();

function mockCount(count: number) {
  listMock.mockImplementation((params: SavedMealListParams = {}) =>
    Promise.resolve(
      (params.limit === DIET_LIST_MIN_LENGTH ? listResponse([], 'savedMeals', count) : listResponse([MEAL], 'savedMeals')) as SavedMealListResponse,
    ),
  );
}

function renderList() {
  const navigation = makeNavigation();
  const props = { navigation, route: { key: 'sm', name: 'SavedMeals' } } as unknown as TrackStackScreenProps<'SavedMeals'>;
  return { ...renderWithClient(<SavedMealsScreen {...props} />), navigation };
}

function renderEditor(savedMealId?: string) {
  const navigation = makeNavigation();
  const props = {
    navigation,
    route: { key: 'sme', name: 'SavedMealEditor', params: savedMealId ? { savedMealId } : undefined },
  } as unknown as TrackStackScreenProps<'SavedMealEditor'>;
  return { ...renderWithClient(<SavedMealEditorScreen {...props} />), navigation };
}

beforeEach(() => {
  jest.clearAllMocks();
  clearFoodPickerResults();
  mockIsPro.mockReturnValue(false);
  mockCount(3);
  getFoodMock.mockResolvedValue(RICE);
});

describe('CP-N3.2 — Refeições salvas: lista e cota', () => {
  it('grátis: "N de FREE_SAVED_MEALS"; abaixo do limite cria', async () => {
    const { navigation } = renderList();
    await waitFor(() =>
      expect(String(screen.getByTestId('saved-meals-quota-text').props.children)).toBe(
        `savedMeals.quotaFree ${JSON.stringify({ used: '3', max: String(FREE_SAVED_MEALS) })}`,
      ),
    );
    expect(screen.getByTestId(`saved-meals-item-${MEAL.id}`)).toBeTruthy();
    fireEvent.press(screen.getByTestId('saved-meals-create'));
    expect(navigation.navigate).toHaveBeenCalledWith('SavedMealEditor');
  });

  it('no limite do grátis: criar → paywall quota_exhausted; abrir para editar continua', async () => {
    mockCount(FREE_SAVED_MEALS);
    const { navigation } = renderList();
    await waitFor(() => expect(screen.getByTestId('saved-meals-quota')).toBeTruthy());
    fireEvent.press(screen.getByTestId('saved-meals-create'));
    expect(mockOpenPaywall).toHaveBeenCalledWith(expect.anything(), 'quota_exhausted');
    fireEvent.press(screen.getByTestId(`saved-meals-item-${MEAL.id}-open`));
    expect(navigation.navigate).toHaveBeenCalledWith('SavedMealEditor', { savedMealId: MEAL.id });
  });

  it('Pro: sem cota', async () => {
    mockIsPro.mockReturnValue(true);
    mockCount(FREE_SAVED_MEALS + 10);
    renderList();
    await waitFor(() => expect(screen.getByTestId(`saved-meals-item-${MEAL.id}`)).toBeTruthy());
    expect(screen.queryByTestId('saved-meals-quota')).toBeNull();
  });
});

describe('CP-N3.2 — Refeições salvas: editor', () => {
  it('nova no modo "Total": POST com UM item total (kcal calculado) e clientRequestId', async () => {
    createMock.mockResolvedValue({ savedMeal: MEAL, created: true });
    const { navigation } = renderEditor();
    fireEvent.changeText(screen.getByTestId('saved-meal-editor-name'), 'Lanche');
    fireEvent.press(screen.getByTestId('saved-meal-editor-slot-afternoon_snack'));
    fireEvent.press(screen.getByTestId('saved-meal-editor-items-mode-total'));
    fireEvent.changeText(screen.getByTestId('saved-meal-editor-items-total-protein'), '20');
    fireEvent.changeText(screen.getByTestId('saved-meal-editor-items-total-carbs'), '30');
    fireEvent.press(screen.getByTestId('saved-meal-editor-save'));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    const input = createMock.mock.calls[0][0];
    expect(input).toMatchObject({
      name: 'Lanche',
      mealSlot: 'afternoon_snack',
      items: [{ kind: 'total', name: 'Lanche', calories: caloriesFromMacros(20, 30, 0), protein: 20, carbs: 30, fat: 0 }],
    });
    expect(typeof input.clientRequestId).toBe('string');
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('sem itens: mensagem e nada vai ao servidor', () => {
    renderEditor();
    fireEvent.changeText(screen.getByTestId('saved-meal-editor-name'), 'Vazia');
    fireEvent.press(screen.getByTestId('saved-meal-editor-save'));
    expect(screen.getByTestId('saved-meal-editor-items-error')).toBeTruthy();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('403 plan/pro-required (saved_meals) → paywall quota_exhausted e o rascunho fica', async () => {
    createMock.mockRejectedValue(
      new DietServiceError('pro', 'errors.plan_pro_required', 'plan/pro-required', 403, { limit: 'saved_meals', max: FREE_SAVED_MEALS }),
    );
    const { navigation } = renderEditor();
    fireEvent.changeText(screen.getByTestId('saved-meal-editor-name'), 'Jantar');
    fireEvent.press(screen.getByTestId('saved-meal-editor-items-mode-total'));
    fireEvent.changeText(screen.getByTestId('saved-meal-editor-items-total-calories'), '500');
    fireEvent.press(screen.getByTestId('saved-meal-editor-save'));
    await waitFor(() => expect(mockOpenPaywall).toHaveBeenCalledWith(expect.anything(), 'quota_exhausted'));
    expect(screen.getByTestId('saved-meal-editor-name').props.value).toBe('Jantar');
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('editar: itens do servidor, alimento novo pelo FoodPicker e PATCH só com os itens (sem ids locais)', async () => {
    const egg = foodFixture({ id: 'e'.repeat(24), name: 'Ovo', base: 'per_unit', calories: 70 });
    getFoodMock.mockImplementation(id => Promise.resolve(id === egg.id ? egg : RICE));
    getMock.mockResolvedValue(MEAL);
    updateMock.mockResolvedValue(MEAL);
    const { navigation } = renderEditor(MEAL.id);
    await waitFor(() => expect(screen.getByText('Arroz')).toBeTruthy());

    fireEvent.press(screen.getByTestId('saved-meal-editor-items-add-food'));
    const [route, params] = navigation.navigate.mock.calls[0] as [string, { target: FoodPickerTarget }];
    expect(route).toBe('FoodPicker');
    expect(params.target.kind).toBe('savedMeal');

    act(() => deliverFoodPickerResult(params.target.requestId, { food: egg, quantity: 2, unit: 'unit' }));
    await waitFor(() => expect(screen.getByText('Ovo')).toBeTruthy());

    fireEvent.press(screen.getByTestId('saved-meal-editor-save'));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(updateMock).toHaveBeenCalledWith(MEAL.id, {
      items: [
        { kind: 'food', userFoodId: RICE.id, quantity: 150, unit: 'g' },
        { kind: 'food', userFoodId: egg.id, quantity: 2, unit: 'unit' },
      ],
    });
  });
});
