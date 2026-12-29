// CP-N3.3 (Tarefa 6) — "+" com as opções novas:
//   • 6 opções na ordem (Refeição da dieta, Registro rápido, Meus alimentos,
//     Refeições salvas, Água, Blend), todas do mesmo tamanho;
//   • sem dieta (ou todas marcadas) não há "Refeição da dieta";
//   • "Refeição da dieta" marca pelo marcador do card DEPOIS de a folha fechar;
//   • Meus alimentos: busca → quantidade/unidade → refeição → registra
//     (online; offline → fila; toque duplo envia uma vez; motivo quando não
//     dá conta; atalho para Meus alimentos sem nenhum alimento);
//   • Refeições salvas: porção e refeição; item único "só total" com o nome
//     da refeição salva no pendente da fila;
//   • grátis acima da cota registra (cotas só valem para criar).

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
    locale: 'pt-BR',
  }),
}));
jest.mock('../../../locales/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('../../../hooks/useToday', () => ({ useToday: () => '2026-12-16' }));
jest.mock('../../../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatDate: (date: string) => date }) }));
jest.mock('../../../store/auth.store', () => {
  const state = { user: { id: 'u1', timezone: 'America/Sao_Paulo', unitSystem: 'metric', blendiModel: 'ProPlus', blendiOwnership: 'blendi' } };
  const useAuthStore = (selector: (value: typeof state) => unknown) => selector(state);
  useAuthStore.getState = () => state;
  return { useAuthStore };
});
let mockIsConnected = true;
jest.mock('../../../store/network.store', () => {
  const state = () => ({ isConnected: mockIsConnected, isInternetReachable: mockIsConnected });
  const useNetworkStore = (selector: (value: Record<string, unknown>) => unknown) => selector(state());
  useNetworkStore.getState = state;
  return { useNetworkStore };
});
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => false, invalidateProStatus: jest.fn() }));
const mockOpenPaywall = jest.fn();
jest.mock('../../../utils/paywall.utils', () => ({ openPaywall: (...args: unknown[]) => mockOpenPaywall(...args) as unknown }));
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
jest.mock('../api/userFoods.service', () => ({ listUserFoods: jest.fn(), getUserFood: jest.fn() }));
jest.mock('../api/savedMeals.service', () => ({ listSavedMeals: jest.fn(), getSavedMeal: jest.fn() }));
jest.mock('../api/dietMealLog.service', () => ({ postUserFoodLog: jest.fn(), postSavedMealLog: jest.fn(), getDietDay: jest.fn() }));
const mockTrackEvent = jest.fn();
jest.mock('../../../services/analytics.service', () => ({ trackEvent: (...args: unknown[]) => mockTrackEvent(...args) as unknown }));
const mockShowToast = jest.fn();
jest.mock('../../../utils/toast.events', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args) as unknown,
  dismissToastByKey: jest.fn(),
}));
const mockDayState = jest.fn();
jest.mock('../marking/useDietDay', () => ({
  ...jest.requireActual<object>('../marking/useDietDay'),
  useDietDayView: () => mockDayState() as unknown,
}));
const mockMarker = { tap: jest.fn(), markEaten: jest.fn(), markSkipped: jest.fn(), markDeviated: jest.fn(), unmark: jest.fn() };
jest.mock('../marking/useDietMealMarker', () => ({ useDietMealMarker: () => mockMarker }));

import { useState } from 'react';
import { Modal, Pressable } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  FREE_USER_FOODS,
  textLines,
  type DietDayResponse,
  type FoodLogResponse,
  type LocalDate,
  type SavedMealResponse,
} from '@blendi/shared';

import { clearAllPendingBlends, getPendingLogs } from '../../../utils/pendingBlends.utils';
import { SHEET_CLOSE_MS } from '../../../utils/sheetTiming';
import { RegisterSheet } from '../../register/RegisterSheet';
import type { RegisterSession } from '../../register/RegisterProvider';
import { postSavedMealLog, postUserFoodLog } from '../api/dietMealLog.service';
import { listSavedMeals } from '../api/savedMeals.service';
import { listUserFoods } from '../api/userFoods.service';
import { buildDietDayView } from '../marking/dietDayView';
import { foodFixture, listResponse, renderWithClient, savedMealFixture } from '../screens/dietScreensTestUtils';

const TODAY = '2026-12-16' as LocalDate;
const listFoodsMock = listUserFoods as jest.MockedFunction<typeof listUserFoods>;
const listMealsMock = listSavedMeals as jest.MockedFunction<typeof listSavedMeals>;
const postFoodMock = postUserFoodLog as jest.MockedFunction<typeof postUserFoodLog>;
const postMealMock = postSavedMealLog as jest.MockedFunction<typeof postSavedMealLog>;

const TOTALS = { calories: 520, protein: 30, carbs: 60, fat: 12 };
const RICE = foodFixture();

function dayMeal(id: string, time: string, mark: DietDayResponse['meals'][number]['mark'] = null): DietDayResponse['meals'][number] {
  return {
    id,
    name: `Refeição ${id}`,
    time,
    mealSlot: 'lunch',
    inDayType: true,
    referenceOptionId: 'o1',
    lastEatenOptionId: null,
    tapOptionId: 'o1',
    options: [{ id: 'o1', label: 'a', totals: TOTALS, totalsSource: 'totals', markable: true }],
    mark,
  };
}

const MARK = {
  foodLogId: 'l'.repeat(24),
  status: 'eaten' as const,
  optionId: 'o1',
  portionFraction: 1,
  totals: TOTALS,
  mealSlot: 'lunch' as const,
  clientRequestId: '11111111-1111-4111-8111-111111111111',
  updatedAt: '2026-12-16T12:00:00.000Z',
};

function readyState(meals: DietDayResponse['meals']) {
  const day: DietDayResponse = {
    localDate: TODAY,
    dietPlan: { id: 'd'.repeat(24), version: 1, revision: 1, activeFrom: TODAY, activeTo: null, status: 'active' },
    dayTypeId: DIET_DEFAULT_DAY_TYPE_ID,
    isPro: false,
    meals,
    unmatchedMarks: [],
  };
  return { status: 'ready', view: buildDietDayView({ day, source: 'server', pending: [], sending: new Map() }), plan: {}, refetch: jest.fn() };
}

const NO_DIET = { status: 'noDiet', view: null, plan: null, refetch: jest.fn() };

const onOpenDietScreen = jest.fn();
const onSelectBlend = jest.fn();

/** A folha com dono: fechar zera a sessão (como o RegisterProvider). */
function Harness() {
  const [session, setSession] = useState<RegisterSession | null>({ id: 'session-1', initialStep: 'menu', localDate: TODAY, mealSlot: 'lunch' });
  return (
    <>
      {/* Reabrir o "+" (uma sessão nova), como o botão da barra. */}
      <Pressable
        testID="reabrir"
        onPress={() => setSession({ id: `session-${Date.now()}`, initialStep: 'menu', localDate: TODAY, mealSlot: 'lunch' })}
      />
      <RegisterSheet session={session} onClose={() => setSession(null)} onSelectBlend={onSelectBlend} onOpenDietScreen={onOpenDietScreen} />
    </>
  );
}

function savedLog(overrides: Partial<FoodLogResponse> = {}): FoodLogResponse {
  return { id: 'f'.repeat(24), localDate: TODAY, mealSlot: 'lunch', ...overrides } as FoodLogResponse;
}

const sheetOpen = () => screen.queryByTestId('register-sheet') !== null;
/** Avança o tempo da folha descendo (useRunAfterSheetClose sem onDismiss = SHEET_CLOSE_MS). */
const afterSheetCloses = () => act(() => new Promise<void>(done => setTimeout(done, SHEET_CLOSE_MS + 50)));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsConnected = true;
  clearAllPendingBlends();
  mockDayState.mockReturnValue(NO_DIET);
  listFoodsMock.mockResolvedValue(listResponse([RICE], 'userFoods') as never);
  listMealsMock.mockResolvedValue(listResponse([savedMealFixture()], 'savedMeals') as never);
  postFoodMock.mockResolvedValue(savedLog({ source: 'user_food' }));
  postMealMock.mockResolvedValue(savedLog({ source: 'saved_meal' }));
});

afterEach(() => clearAllPendingBlends());

describe('CP-N3.3 — Painel do "+"', () => {
  // CP-R1 — o mockup aprovado põe a refeição da dieta num cartão de destaque
  // em cima; as outras 5 seguem iguais entre si (grade de 2 colunas).
  it('com dieta: 6 opções nesta ordem; as da grade do mesmo tamanho; a da dieta é a próxima pendente', () => {
    mockDayState.mockReturnValue(readyState([dayMeal('m1', '07:00', MARK), dayMeal('m2', '12:30'), dayMeal('m3', '19:00')]));
    renderWithClient(<Harness />);
    const rows = screen.getAllByTestId(/^register-option-/);
    expect(rows.map(row => row.props.testID as string)).toEqual([
      'register-option-dietMeal',
      'register-option-quick',
      'register-option-userFood',
      'register-option-savedMeal',
      'register-option-water',
      'register-option-blend',
    ]);
    const [, first, ...others] = rows.map(row => JSON.stringify(row.props.style));
    others.forEach(style => expect(style).toBe(first));
    const label = String(rows[0]?.props.accessibilityLabel);
    expect(label).toContain('register.dietMeal.title');
    expect(label).toContain('Refeição m2');
    expect(label).toContain('dietMark.optionName');
    expect(label).toContain('dietMark.kcalA11y');
    expect(label).toContain('520');
    expect(label).not.toContain('Refeição m1');
  });

  it('sem dieta: 5 opções, sem "Refeição da dieta"', () => {
    renderWithClient(<Harness />);
    expect(screen.queryByTestId('register-option-dietMeal')).toBeNull();
    expect(screen.getAllByTestId(/^register-option-/)).toHaveLength(5);
  });

  it('todas as refeições de hoje marcadas, ou dieta carregando: sem "Refeição da dieta"', () => {
    mockDayState.mockReturnValue(readyState([dayMeal('m1', '07:00', MARK)]));
    const { rerenderWithClient } = renderWithClient(<Harness />);
    expect(screen.queryByTestId('register-option-dietMeal')).toBeNull();
    mockDayState.mockReturnValue({ status: 'loading', view: null, plan: undefined, refetch: jest.fn() });
    rerenderWithClient(<Harness />);
    expect(screen.queryByTestId('register-option-dietMeal')).toBeNull();
  });

  it('"Refeição da dieta": fecha a folha e SÓ DEPOIS marca pelo marcador do card (toque duplo marca uma vez)', async () => {
    mockDayState.mockReturnValue(readyState([dayMeal('m2', '12:30')]));
    renderWithClient(<Harness />);
    const row = screen.getByTestId('register-option-dietMeal');
    const onPress = (row.props as { onClick: (event: unknown) => void }).onClick;
    act(() => {
      onPress({ stopPropagation: () => undefined });
      onPress({ stopPropagation: () => undefined });
    });
    expect(sheetOpen()).toBe(false);
    expect(mockMarker.tap).not.toHaveBeenCalled();
    await afterSheetCloses();
    expect(mockMarker.tap).toHaveBeenCalledTimes(1);
    const [view, localDate] = mockMarker.tap.mock.calls[0] as [{ meal: { id: string } }, string];
    expect(view.meal.id).toBe('m2');
    expect(localDate).toBe(TODAY);
  });
});

describe('CP-N3.3 — Meus alimentos pelo "+"', () => {
  async function chooseRice() {
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-option-userFood'));
    expect(screen.getByTestId('register-user-food-hint')).toBeTruthy();
    fireEvent.press(await screen.findByTestId(`register-user-food-item-${RICE.id}-open`));
    expect(screen.getByTestId('register-user-food-amount-step')).toBeTruthy();
  }

  it('online: quantidade e unidade com total ao vivo, refeição sugerida, registra e avisa depois de fechar', async () => {
    await chooseRice();
    // Sem quantidade: aponta o campo e não envia.
    fireEvent.press(screen.getByTestId('register-user-food-save'));
    expect(screen.getByTestId('register-user-food-quantity-error')).toBeTruthy();
    expect(postFoodMock).not.toHaveBeenCalled();

    fireEvent.changeText(screen.getByTestId('register-user-food-quantity'), '150');
    expect(screen.getByTestId('register-user-food-preview')).toBeTruthy();
    expect(screen.getByTestId('register-user-food-meal-lunch').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    fireEvent.press(screen.getByTestId('register-user-food-meal-dinner'));
    fireEvent.press(screen.getByTestId('register-user-food-save'));
    await waitFor(() => expect(postFoodMock).toHaveBeenCalledTimes(1));
    expect(postFoodMock.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ userFoodId: RICE.id, quantity: 150, unit: 'g', mealSlot: 'dinner', localDate: TODAY }),
    );
    await waitFor(() => expect(sheetOpen()).toBe(false));
    expect(mockShowToast).not.toHaveBeenCalled();
    await afterSheetCloses();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'register.saved' }));
    expect(mockTrackEvent).toHaveBeenCalledWith('meal_logged', { source: 'user_food' });
    expect(mockOpenPaywall).not.toHaveBeenCalled();
  });

  it('sem internet: vai para a fila com os valores do aparelho e avisa "Salvo — será enviado…"', async () => {
    await chooseRice();
    mockIsConnected = false;
    fireEvent.changeText(screen.getByTestId('register-user-food-quantity'), '200');
    fireEvent.press(screen.getByTestId('register-user-food-save'));
    await waitFor(() => expect(getPendingLogs()).toHaveLength(1));
    const [item] = getPendingLogs();
    expect(item?.type).toBe('user_food_log');
    expect(item?.type === 'user_food_log' ? item.preview.totals.calories : null).toBe(260);
    expect(postFoodMock).not.toHaveBeenCalled();
    await afterSheetCloses();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'register.queued' }));
  });

  it('toque duplo em Registrar envia uma vez só', async () => {
    let resolve: (value: FoodLogResponse) => void = () => undefined;
    postFoodMock.mockImplementation(() => new Promise<FoodLogResponse>(done => (resolve = done)));
    await chooseRice();
    fireEvent.changeText(screen.getByTestId('register-user-food-quantity'), '100');
    const save = screen.getByTestId('register-user-food-save');
    const onPress = (save.props as { onClick: (event: unknown) => void }).onClick;
    act(() => {
      onPress({ stopPropagation: () => undefined });
      onPress({ stopPropagation: () => undefined });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(postFoodMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve(savedLog());
      await Promise.resolve();
    });
  });

  it('recusa do servidor: a mensagem fica na folha, com o formulário preenchido', async () => {
    const { DietServiceError } = jest.requireActual<typeof import('../api/dietServiceError')>('../api/dietServiceError');
    postFoodMock.mockRejectedValue(new DietServiceError('nf', 'errors.dietPlan.notFound' as never, 'userFood/not-found', 404));
    await chooseRice();
    fireEvent.changeText(screen.getByTestId('register-user-food-quantity'), '100');
    fireEvent.press(screen.getByTestId('register-user-food-save'));
    expect(await screen.findByTestId('register-user-food-message')).toBeTruthy();
    expect(sheetOpen()).toBe(true);
    expect(screen.getByTestId('register-user-food-quantity').props.value).toBe('100');
  });

  it('"Voltar" do cabeçalho volta da quantidade para a busca, e da busca para o Painel', async () => {
    await chooseRice();
    fireEvent.press(screen.getByTestId('register-back'));
    expect(screen.getByTestId('register-user-food-search-step')).toBeTruthy();
    fireEvent.press(screen.getByTestId('register-back'));
    expect(screen.getByTestId('register-option-quick')).toBeTruthy();
  });

  it('sem nenhum alimento: texto e atalho que fecha a folha e abre Meus alimentos', async () => {
    listFoodsMock.mockResolvedValue(listResponse([], 'userFoods') as never);
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-option-userFood'));
    fireEvent.press(await screen.findByTestId('register-user-food-open-list'));
    expect(sheetOpen()).toBe(false);
    await afterSheetCloses();
    expect(onOpenDietScreen).toHaveBeenCalledWith('UserFoods');
  });

  it('grátis acima da cota registra (a cota só vale para criar)', async () => {
    listFoodsMock.mockResolvedValue(listResponse([RICE], 'userFoods', FREE_USER_FOODS + 10) as never);
    await chooseRice();
    fireEvent.changeText(screen.getByTestId('register-user-food-quantity'), '100');
    fireEvent.press(screen.getByTestId('register-user-food-save'));
    await waitFor(() => expect(postFoodMock).toHaveBeenCalledTimes(1));
    expect(mockOpenPaywall).not.toHaveBeenCalled();
  });
});

describe('CP-N3.3 — Refeições salvas pelo "+"', () => {
  it('porção ½: registra com portionFraction', async () => {
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-option-savedMeal'));
    const meal = savedMealFixture();
    fireEvent.press(await screen.findByTestId(`register-saved-meal-item-${meal.id}`));
    expect(screen.getByTestId('register-saved-meal-portion-1').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    expect(screen.getByTestId('register-saved-meal-meal-lunch').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    fireEvent.press(screen.getByTestId('register-saved-meal-portion-0.5'));
    fireEvent.press(screen.getByTestId('register-saved-meal-save'));
    await waitFor(() => expect(postMealMock).toHaveBeenCalledTimes(1));
    expect(postMealMock.mock.calls[0]?.[0]).toBe(meal.id);
    expect(postMealMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ portionFraction: 0.5, mealSlot: 'lunch', localDate: TODAY }));
    await afterSheetCloses();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'register.saved' }));
  });

  it('inteira não manda portionFraction; sugestão da refeição salva vale quando existe', async () => {
    listMealsMock.mockResolvedValue(listResponse([savedMealFixture({ mealSlot: 'afternoon_snack' })], 'savedMeals') as never);
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-option-savedMeal'));
    fireEvent.press(await screen.findByTestId(`register-saved-meal-item-${'c'.repeat(24)}`));
    expect(screen.getByTestId('register-saved-meal-meal-afternoon_snack').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    fireEvent.press(screen.getByTestId('register-saved-meal-save'));
    await waitFor(() => expect(postMealMock).toHaveBeenCalledTimes(1));
    expect(postMealMock.mock.calls[0]?.[1]).not.toHaveProperty('portionFraction');
    expect(postMealMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ mealSlot: 'afternoon_snack' }));
  });

  it('item único "só total": na fila, o pendente leva o nome da refeição salva e o total × porção', async () => {
    const onlyTotal: SavedMealResponse = savedMealFixture({
      name: 'Marmita da semana',
      items: [{ kind: 'total', id: null, name: 'Total', calories: 600, protein: 40, carbs: 60, fat: 20, unresolved: null }],
      totals: { calories: 600, protein: 40, carbs: 60, fat: 20 },
    });
    listMealsMock.mockResolvedValue(listResponse([onlyTotal], 'savedMeals') as never);
    mockIsConnected = false;
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-option-savedMeal'));
    expect(await screen.findByText('Marmita da semana')).toBeTruthy();
    fireEvent.press(screen.getByTestId(`register-saved-meal-item-${onlyTotal.id}`));
    fireEvent.press(screen.getByTestId('register-saved-meal-portion-0.5'));
    fireEvent.press(screen.getByTestId('register-saved-meal-save'));
    await waitFor(() => expect(getPendingLogs()).toHaveLength(1));
    const [item] = getPendingLogs();
    expect(item?.type).toBe('saved_meal_log');
    if (item?.type !== 'saved_meal_log') return;
    expect(item.preview.name).toBe('Marmita da semana');
    expect(item.preview.totals.calories).toBe(300);
    expect(item.body.portionFraction).toBe(0.5);
    await afterSheetCloses();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'register.queued' }));
  });

  it('refeição salva com item sem conta: mostra o motivo e não registra', async () => {
    const broken = savedMealFixture({
      items: [{ kind: 'total', id: null, name: 'X', calories: 0, protein: 0, carbs: 0, fat: 0, unresolved: 'food_missing' }],
      unresolvedCount: 1,
    });
    listMealsMock.mockResolvedValue(listResponse([broken], 'savedMeals') as never);
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-option-savedMeal'));
    fireEvent.press(await screen.findByTestId(`register-saved-meal-item-${broken.id}`));
    expect(screen.getByTestId('register-saved-meal-reason')).toBeTruthy();
    expect(screen.getByTestId('register-saved-meal-save').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    fireEvent.press(screen.getByTestId('register-saved-meal-save'));
    expect(postMealMock).not.toHaveBeenCalled();
  });

  it('sem refeições salvas: atalho que abre Refeições salvas depois de fechar a folha', async () => {
    listMealsMock.mockResolvedValue(listResponse([], 'savedMeals') as never);
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-option-savedMeal'));
    fireEvent.press(await screen.findByTestId('register-saved-meal-open-list'));
    await afterSheetCloses();
    expect(onOpenDietScreen).toHaveBeenCalledWith('SavedMeals');
  });
});

describe('CP-N3.3 — revisão do "+"', () => {
  /** Envio que só responde quando o teste manda. */
  function holdFoodPost() {
    const control: { resolve: (log: FoodLogResponse) => void; reject: (error: unknown) => void } = {
      resolve: () => undefined,
      reject: () => undefined,
    };
    postFoodMock.mockImplementation(
      () =>
        new Promise<FoodLogResponse>((resolve, reject) => {
          control.resolve = resolve;
          control.reject = reject;
        }),
    );
    return control;
  }

  async function startFoodLog() {
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-option-userFood'));
    fireEvent.press(await screen.findByTestId(`register-user-food-item-${RICE.id}-open`));
    fireEvent.changeText(screen.getByTestId('register-user-food-quantity'), '100');
    fireEvent.press(screen.getByTestId('register-user-food-save'));
    await waitFor(() => expect(postFoodMock).toHaveBeenCalledTimes(1));
  }

  it('M-1 — enviando: Voltar, voltar do Android e "Escolher outro" não fazem nada (o registro não duplica)', async () => {
    const post = holdFoodPost();
    await startFoodLog();
    expect(screen.getByTestId('register-back').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    expect(screen.getByTestId('register-user-food-change').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    fireEvent.press(screen.getByTestId('register-back'));
    act(() => {
      (screen.UNSAFE_getByType(Modal).props as { onRequestClose: () => void }).onRequestClose();
    });
    fireEvent.press(screen.getByTestId('register-user-food-change'));
    // Continua no mesmo passo, ainda enviando: um novo toque não reenvia.
    expect(screen.getByTestId('register-user-food-amount-step')).toBeTruthy();
    fireEvent.press(screen.getByTestId('register-user-food-save'));
    expect(postFoodMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      post.resolve(savedLog());
      await Promise.resolve();
    });
  });

  it('M-1 — erro destrava: Voltar volta a funcionar', async () => {
    const post = holdFoodPost();
    await startFoodLog();
    await act(async () => {
      post.reject(new Error('boom'));
      await Promise.resolve();
    });
    expect(await screen.findByTestId('register-user-food-message')).toBeTruthy();
    expect(screen.getByTestId('register-back').props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    fireEvent.press(screen.getByTestId('register-back'));
    expect(screen.getByTestId('register-user-food-search-step')).toBeTruthy();
  });

  it('M-1 — refeição salva: "Escolher outra" desligado enquanto envia', async () => {
    postMealMock.mockImplementation(() => new Promise<FoodLogResponse>(() => undefined));
    renderWithClient(<Harness />);
    fireEvent.press(screen.getByTestId('register-option-savedMeal'));
    fireEvent.press(await screen.findByTestId(`register-saved-meal-item-${'c'.repeat(24)}`));
    fireEvent.press(screen.getByTestId('register-saved-meal-save'));
    await waitFor(() => expect(postMealMock).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('register-saved-meal-change').props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    fireEvent.press(screen.getByTestId('register-back'));
    expect(screen.getByTestId('register-saved-meal-portion-step')).toBeTruthy();
  });

  it('M-2 — a resposta chega com OUTRA folha aberta: não a fecha; o toast espera ela sair da tela', async () => {
    const post = holdFoodPost();
    await startFoodLog();
    fireEvent.press(screen.getByTestId('register-close'));
    fireEvent.press(screen.getByTestId('reabrir'));
    expect(screen.getByTestId('register-option-quick')).toBeTruthy();
    await act(async () => {
      post.resolve(savedLog());
      await Promise.resolve();
    });
    await afterSheetCloses();
    // A folha nova continua aberta e nenhum toast saiu atrás dela.
    expect(sheetOpen()).toBe(true);
    expect(screen.getByTestId('register-option-quick')).toBeTruthy();
    expect(mockShowToast).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('register-close'));
    await afterSheetCloses();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'register.saved' }));
  });

  it('M-2 — a resposta chega com a folha já fechada: só o toast', async () => {
    const post = holdFoodPost();
    await startFoodLog();
    fireEvent.press(screen.getByTestId('register-close'));
    await act(async () => {
      post.resolve(savedLog());
      await Promise.resolve();
    });
    expect(mockShowToast).not.toHaveBeenCalled();
    await afterSheetCloses();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'register.saved' }));
    expect(sheetOpen()).toBe(false);
  });

  it('M-2 — erro tardio com outra folha aberta: o toast de erro não sai atrás dela', async () => {
    const post = holdFoodPost();
    await startFoodLog();
    fireEvent.press(screen.getByTestId('register-close'));
    fireEvent.press(screen.getByTestId('reabrir'));
    await act(async () => {
      post.reject(new Error('boom'));
      await Promise.resolve();
    });
    await afterSheetCloses();
    expect(sheetOpen()).toBe(true);
    expect(mockShowToast).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('register-close'));
    await afterSheetCloses();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'dietMark.errors.generic' }));
  });

  // CP-R1 (ajuste 4, aprovado): até 2 linhas como no mockup (antes 1).
  it('B-1 — subtítulo em até duas linhas (com reticências); o texto inteiro fica no rótulo falado', () => {
    mockDayState.mockReturnValue(readyState([dayMeal('m2', '12:30')]));
    renderWithClient(<Harness />);
    for (const id of ['dietMeal', 'quick', 'userFood', 'savedMeal', 'water', 'blend']) {
      const subtitle = screen.getByTestId(`register-subtitle-${id}`);
      expect(subtitle.props.numberOfLines).toBe(textLines.double);
      expect(subtitle.props.ellipsizeMode).toBe('tail');
    }
    const full = String(screen.getByTestId('register-subtitle-dietMeal').props.children);
    expect(String(screen.getByTestId('register-option-dietMeal').props.accessibilityLabel)).toContain('Refeição m2');
    expect(full).toContain('Refeição m2');
  });
});
