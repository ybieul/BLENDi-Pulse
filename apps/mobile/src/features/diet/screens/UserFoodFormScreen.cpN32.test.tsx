// CP-N3.2 (Tarefa 5) — Formulário de Meus alimentos: bases com texto próprio,
// porções até USER_FOOD_SERVINGS_MAX, "Avançado" recolhido, kcal calculado
// pelos macros, nome sem letra/número (D9), 403 de cota → paywall
// quota_exhausted mantendo o formulário, clientRequestId reusado no reenvio
// (timeout) e novo depois do sucesso, PATCH só com o que mudou e volta ao
// FoodPicker com popTo + createdUserFoodId.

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
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => false, invalidateProStatus: jest.fn() }));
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
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<object>('@react-navigation/native'),
  useNavigation: () => ({}),
}));
let mockOnline = true;
jest.mock('../hooks/useRequireOnline', () => ({
  useRequireOnline: () => () => mockOnline,
  useIsOnline: () => mockOnline,
  isDietOffline: () => !mockOnline,
}));
jest.mock('../hooks/useDietPlan', () => ({ useDietPlan: () => ({ data: null }) }));
jest.mock('../../../config/api', () => ({ api: {} }));
jest.mock('../api/userFoods.service', () => ({
  listUserFoods: jest.fn(),
  getUserFood: jest.fn(),
  createUserFood: jest.fn(),
  updateUserFood: jest.fn(),
  archiveUserFood: jest.fn(),
}));

import { Alert } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { USER_FOOD_SERVINGS_MAX, caloriesFromMacros, type CreateUserFoodInput } from '@blendi/shared';

import type { TrackStackScreenProps } from '../../../navigation/types';
import { DietServiceError } from '../api/dietServiceError';
import { createUserFood, getUserFood, updateUserFood } from '../api/userFoods.service';
import { foodFixture, makeNavigation, renderWithClient } from './dietScreensTestUtils';
import { UserFoodFormScreen } from './UserFoodFormScreen';

const createMock = createUserFood as jest.MockedFunction<typeof createUserFood>;
const updateMock = updateUserFood as jest.MockedFunction<typeof updateUserFood>;
const getMock = getUserFood as jest.MockedFunction<typeof getUserFood>;

function renderForm(params: { userFoodId?: string; returnTo?: 'FoodPicker' } = {}, routeNames: string[] = []) {
  const navigation = makeNavigation(routeNames);
  const props = { navigation, route: { key: 'uf', name: 'UserFoodForm', params } } as unknown as TrackStackScreenProps<'UserFoodForm'>;
  return { ...renderWithClient(<UserFoodFormScreen {...props} />), navigation };
}

// translateValidationMessage sempre passa parâmetros: o t falso escreve "chave {}".
function fill(testID: string, text: string) {
  fireEvent.changeText(screen.getByTestId(`user-food-form-${testID}`), text);
}

function sentInput(call = 0): CreateUserFoodInput {
  return createMock.mock.calls[call][0];
}

beforeEach(() => {
  jest.clearAllMocks();
  mockOnline = true;
});

describe('CP-N3.2 — UserFoodForm: campos', () => {
  it('bases com texto claro; peso da unidade explica pela base', () => {
    renderForm();
    for (const base of ['per_100g', 'per_100ml', 'per_unit']) {
      expect(screen.getByTestId(`user-food-form-base-${base}`)).toBeTruthy();
      expect(screen.getByText(`userFoods.form.baseHint.${base}`)).toBeTruthy();
    }
    expect(screen.getByText('userFoods.form.unitWeightHint.per_100g')).toBeTruthy();
    fireEvent.press(screen.getByTestId('user-food-form-base-per_unit'));
    expect(screen.getByText('userFoods.form.unitWeightHint.per_unit')).toBeTruthy();
    expect(screen.getByText(`userFoods.form.nutrientsTitle ${JSON.stringify({ base: 'diet.bases.per_unit' })}`)).toBeTruthy();
  });

  it('porções: até USER_FOOD_SERVINGS_MAX, depois o aviso do limite', () => {
    renderForm();
    for (let index = 0; index < USER_FOOD_SERVINGS_MAX; index += 1) fireEvent.press(screen.getByTestId('user-food-form-add-serving'));
    expect(screen.getByTestId(`user-food-form-serving-${USER_FOOD_SERVINGS_MAX - 1}`)).toBeTruthy();
    expect(screen.queryByTestId('user-food-form-add-serving')).toBeNull();
    expect(screen.getByTestId('user-food-form-servings-limit')).toBeTruthy();
  });

  it('"Avançado" começa recolhido (densidade e estado aparecem ao abrir)', () => {
    renderForm();
    expect(screen.queryByTestId('user-food-form-density')).toBeNull();
    fireEvent.press(screen.getByTestId('user-food-form-advanced'));
    expect(screen.getByTestId('user-food-form-density')).toBeTruthy();
    expect(screen.getByTestId('user-food-form-state-cooked')).toBeTruthy();
  });

  it('kcal vazio é calculado pelos macros e vai no POST', async () => {
    createMock.mockResolvedValue({ userFood: foodFixture(), created: true });
    renderForm();
    fill('name', 'Frango');
    fill('protein', '31');
    fill('fat', '3,6');
    const kcal = caloriesFromMacros(31, 0, 3.6);
    expect(screen.getByTestId('user-food-form-kcal-calculated').props.children).toBe(
      `diet.items.kcalCalculated ${JSON.stringify({ kcal: String(kcal) })}`,
    );
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(sentInput()).toMatchObject({ name: 'Frango', base: 'per_100g', calories: kcal, protein: 31, carbs: 0, fat: 3.6 });
  });

  it('nome só com emoji (D9): erro no campo e nada vai ao servidor', () => {
    renderForm();
    fill('name', '😀');
    fill('calories', '100');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    expect(screen.getByTestId('user-food-form-name-error').props.children).toBe('errors.validation.name_not_searchable {}');
    expect(createMock).not.toHaveBeenCalled();
  });

  it('peso da unidade e quantidade da porção = 0: "maior que zero"', () => {
    renderForm();
    fill('name', 'Pão');
    fill('calories', '250');
    fill('unitWeight', '0');
    fireEvent.press(screen.getByTestId('user-food-form-add-serving'));
    fireEvent.changeText(screen.getByTestId('user-food-form-serving-0-label'), 'Fatia');
    fireEvent.changeText(screen.getByTestId('user-food-form-serving-0-amount'), '0');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    expect(screen.getByTestId('user-food-form-unitWeight-error').props.children).toBe('userFoods.form.mustBePositive {}');
    expect(screen.getByTestId('user-food-form-serving-0-amount-error').props.children).toBe('userFoods.form.mustBePositive {}');
    expect(createMock).not.toHaveBeenCalled();
  });
});

describe('CP-N3.2 — UserFoodForm: gravar', () => {
  it('403 plan/pro-required (user_foods) → paywall quota_exhausted e o formulário fica', async () => {
    createMock.mockRejectedValue(
      new DietServiceError('pro', 'errors.plan_pro_required', 'plan/pro-required', 403, { limit: 'user_foods', max: 50 }),
    );
    const { navigation } = renderForm();
    fill('name', 'Iogurte');
    fill('calories', '60');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(mockOpenPaywall).toHaveBeenCalledWith(expect.anything(), 'quota_exhausted'));
    expect(screen.getByTestId('user-food-form-name').props.value).toBe('Iogurte');
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('clientRequestId: o MESMO no reenvio depois de timeout; NOVO depois do sucesso', async () => {
    createMock
      .mockRejectedValueOnce(new DietServiceError('timeout', 'errors.network_timeout' as never, undefined, undefined, undefined, [], true))
      .mockResolvedValue({ userFood: foodFixture(), created: true });
    renderForm();
    fill('name', 'Aveia');
    fill('calories', '380');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(screen.getByTestId('user-food-form-error')).toBeTruthy());
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(2));
    expect(sentInput(1).clientRequestId).toBe(sentInput(0).clientRequestId);

    // Mesmo formulário de novo (a navegação é falsa): o próximo cadastro é outro.
    fill('name', 'Aveia fina');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(3));
    expect(sentInput(2).clientRequestId).not.toBe(sentInput(0).clientRequestId);
  });

  it('reenvio que devolve o JÁ gravado (200) com valores antigos → PATCH do que mudou (E3)', async () => {
    const stored = foodFixture({ name: 'Aveia', calories: 300, protein: 0, carbs: 0, fat: 0 });
    createMock.mockResolvedValue({ userFood: stored, created: false });
    updateMock.mockResolvedValue({ ...stored, calories: 380 });
    renderForm();
    fill('name', 'Aveia');
    fill('calories', '380');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith(stored.id, { calories: 380 }));
  });

  it('sem internet: não chama a API e mantém o formulário', () => {
    mockOnline = false;
    renderForm();
    expect(screen.getByTestId('user-food-form-offline')).toBeTruthy();
    fill('name', 'Banana');
    fill('calories', '90');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    expect(createMock).not.toHaveBeenCalled();
  });

  it('edição: base travada e PATCH só com os campos mudados', async () => {
    const food = foodFixture({ brand: 'Tio João', servings: [{ id: 's1', label: 'Colher', grams: 25, ml: null }] });
    getMock.mockResolvedValue(food);
    updateMock.mockResolvedValue({ ...food, calories: 128 });
    const { navigation } = renderForm({ userFoodId: food.id });
    await waitFor(() => expect(screen.getByTestId('user-food-form-base-locked')).toBeTruthy());
    expect(screen.queryByTestId('user-food-form-base-per_unit')).toBeNull();
    fill('calories', '128');
    fill('brand', '');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith(food.id, { calories: 128, brand: null }));
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('criado a partir do FoodPicker: volta com popTo + createdUserFoodId (merge)', async () => {
    const created = foodFixture({ id: 'f'.repeat(24), name: 'Pão' });
    createMock.mockResolvedValue({ userFood: created, created: true });
    const { navigation } = renderForm({ returnTo: 'FoodPicker' }, ['TrackMain', 'SavedMealEditor', 'FoodPicker', 'UserFoodForm']);
    fill('name', 'Pão');
    fill('calories', '250');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(navigation.dispatch).toHaveBeenCalled());
    expect(navigation.dispatch).toHaveBeenCalledWith({
      type: 'POP_TO',
      payload: { name: 'FoodPicker', params: { createdUserFoodId: created.id }, merge: true },
    });
    expect(navigation.goBack).not.toHaveBeenCalled();
  });
});

describe('CP-N3.2 (correções) — UserFoodForm', () => {
  it('M4: reenvio devolve o alimento já gravado com OUTRA base → sem PATCH, aviso e abre a edição dele', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    // O 1º POST (por 100 g) tinha chegado; a pessoa trocou para "por unidade" e reenviou.
    const stored = foodFixture({ name: 'Pão', base: 'per_100g', calories: 250 });
    createMock.mockResolvedValue({ userFood: stored, created: false });
    const { navigation } = renderForm();
    fireEvent.press(screen.getByTestId('user-food-form-base-per_unit'));
    fill('name', 'Pão');
    fill('calories', '120');
    fireEvent.press(screen.getByTestId('user-food-form-save'));

    await waitFor(() => expect(navigation.dispatch).toHaveBeenCalled());
    expect(updateMock).not.toHaveBeenCalled();
    expect(navigation.dispatch).toHaveBeenCalledWith({
      type: 'REPLACE',
      payload: { name: 'UserFoodForm', params: { userFoodId: stored.id } },
    });
    expect(alertSpy).toHaveBeenCalledWith(
      'userFoods.form.alreadyCreatedTitle',
      `userFoods.form.alreadyCreatedMessage ${JSON.stringify({ base: 'diet.bases.per_100g' })}`,
    );
    alertSpy.mockRestore();
  });

  it('B2: toque duplo em Salvar manda UM POST', async () => {
    createMock.mockResolvedValue({ userFood: foodFixture(), created: true });
    renderForm();
    fill('name', 'Aveia');
    fill('calories', '380');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(createMock).toHaveBeenCalled());
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('"Avançado": abrir e fechar, densidade e estado vão no POST, estado marcado', async () => {
    createMock.mockResolvedValue({ userFood: foodFixture(), created: true });
    renderForm();
    const toggle = screen.getByTestId('user-food-form-advanced');
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
    fireEvent.press(toggle);
    expect(screen.getByTestId('user-food-form-advanced').props.accessibilityState).toMatchObject({ expanded: true });
    fill('density', '1,03');
    fireEvent.press(screen.getByTestId('user-food-form-state-cooked'));
    expect(screen.getByTestId('user-food-form-state-cooked').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('user-food-form-state-none').props.accessibilityState).toMatchObject({ selected: false });
    // Fechar mantém o que foi preenchido.
    fireEvent.press(screen.getByTestId('user-food-form-advanced'));
    expect(screen.queryByTestId('user-food-form-density')).toBeNull();

    fill('name', 'Leite');
    fill('calories', '60');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(sentInput()).toMatchObject({ densityGPerMl: 1.03, state: 'cooked' });
  });

  it('"Avançado": densidade fora da faixa reabre a seção com o erro e nada vai ao servidor', () => {
    renderForm();
    fireEvent.press(screen.getByTestId('user-food-form-advanced'));
    fill('density', '9');
    fireEvent.press(screen.getByTestId('user-food-form-advanced'));
    fill('name', 'Mel');
    fill('calories', '300');
    fireEvent.press(screen.getByTestId('user-food-form-save'));
    expect(screen.getByTestId('user-food-form-density')).toBeTruthy();
    expect(screen.getByTestId('user-food-form-density-error')).toBeTruthy();
    expect(createMock).not.toHaveBeenCalled();
  });
});
