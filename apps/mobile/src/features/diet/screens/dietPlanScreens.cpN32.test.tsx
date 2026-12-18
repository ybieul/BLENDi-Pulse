// CP-N3.2 (telas do agente A) — Minha dieta, editor de refeição, metas e
// tipos de dia com a navegação REAL (pilha nativa) e o rascunho REAL (store
// da base). Rede só nos serviços (mockados):
//   • estado vazio e os dois caminhos ("Só metas diárias", "Montar refeições");
//   • autor obrigatório no primeiro salvamento;
//   • editor: abas, estrela única, modos total e alimentos, total ao vivo igual
//     a computeDietPlanTotals, item que não dá conta bloqueia o salvar, ids
//     nunca reaproveitados;
//   • grátis: B/C e tipos de dia com cadeado (paywall pro_feature); renomear
//     refeição mantém B/C e dayTypes no PUT (B4);
//   • salvar: PUT com baseRevision; depois do DELETE com R+1 (D11); 409 →
//     carregar a nova; 409 sem dieta no servidor → por cima; descartar; sem
//     internet mantém o rascunho; leitura offline pelo cache;
//   • metas: os 4 ou nenhum (D12); B5 ao apagar tipo de dia.

jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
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
jest.mock('../../../hooks/useToday', () => ({ useToday: () => '2026-12-16' }));
jest.mock('../../../hooks/useDateFormat', () => ({ useDateFormat: () => ({ formatShortDate: () => '16/12' }) }));
jest.mock('../../../store/auth.store', () => {
  const state = { user: { id: 'user-1', timezone: 'America/Sao_Paulo', unitSystem: 'metric' } };
  const useAuthStore = (selector: (value: typeof state) => unknown) => selector(state);
  useAuthStore.getState = () => state;
  return { useAuthStore };
});
// R+1 do DELETE (D11/M2) gravado num "disco" em memória.
jest.mock('../../../config/storage', () => {
  const values = new Map<string, string>();
  return {
    createAppStorage: () => ({
      getString: (key: string) => values.get(key),
      set: (key: string, value: string | number | boolean) => values.set(key, String(value)),
      delete: (key: string) => values.delete(key),
    }),
  };
});
const mockOffline = jest.fn(() => false);
jest.mock('../../../utils/offlineSubmit.utils', () => ({ isOfflineNow: () => mockOffline() }));
jest.mock('../../../store/network.store', () => ({
  useNetworkStore: (selector: (state: { isConnected: boolean; isInternetReachable: boolean }) => unknown) =>
    selector({ isConnected: !mockOffline(), isInternetReachable: !mockOffline() }),
}));
const mockIsPro = jest.fn(() => true);
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro(), invalidateProStatus: jest.fn() }));
const mockOpenPaywall = jest.fn<void, [string]>();
jest.mock('../../../utils/paywall.utils', () => ({
  openPaywall: (_navigation: unknown, trigger: string) => mockOpenPaywall(trigger),
}));
const mockToast = jest.fn<void, [unknown]>();
jest.mock('../../../utils/toast.events', () => ({ showToast: (input: unknown) => mockToast(input) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const React = require('react') as typeof import('react');
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  const frame = { x: 0, y: 0, width: 390, height: 844 };
  return {
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
    SafeAreaInsetsContext: React.createContext(insets),
    SafeAreaFrameContext: React.createContext(frame),
    useSafeAreaInsets: () => insets,
    useSafeAreaFrame: () => frame,
    initialWindowMetrics: { insets, frame },
  };
});
jest.mock('../../tutorial/useTutorialBlockingSurface', () => ({ useTutorialBlockingSurface: () => undefined }));
jest.mock('../../../components/ui/NumericKeyboardAccessory', () => ({
  ...jest.requireActual<object>('../../../components/ui/NumericKeyboardAccessory'),
  NumericKeyboardAccessory: () => null,
}));
// Rodas de hora: confirma 07:30 direto.
jest.mock('../../../components/me/DailyPulseTimeSheet', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const RN = require('react-native') as typeof import('react-native');
  return {
    DailyPulseTimeSheet: ({ visible, onConfirm }: { visible: boolean; onConfirm: (time: { hour: number; minute: number }) => void }) =>
      visible ? <RN.Pressable testID="time-sheet-confirm" onPress={() => onConfirm({ hour: 7, minute: 30 })} /> : null,
  };
});
jest.mock('../api/dietPlan.service', () => ({ getDietPlan: jest.fn(), putDietPlan: jest.fn(), deleteDietPlan: jest.fn() }));
jest.mock('../api/userFoods.service', () => ({ getUserFood: jest.fn(), listUserFoods: jest.fn() }));
jest.mock('../api/savedMeals.service', () => ({}));
// CP-N3.3 (Tarefa 8): o editor lê as marcações de hoje — aqui, nenhuma.
jest.mock('../api/dietMealLog.service', () => ({ getDietDay: jest.fn(() => Promise.resolve(null)) }));

import { Alert, Pressable, Text, View, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContainer, type NavigationProp, type ParamListBase, type RouteProp } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AxiosError } from 'axios';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_MEALS_MAX,
  DIET_PLAN_ERROR_CODES,
  computeDietPlanTotals,
  computeItemNutrients,
  type DietPlanResponse,
  type FoodUnit,
  type NutrientTotals,
  type UserFoodResponse,
} from '@blendi/shared';

import { deleteDietPlan, getDietPlan, putDietPlan } from '../api/dietPlan.service';
import { getUserFood } from '../api/userFoods.service';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { draftPlanToInput, type DietDraftFoodItem } from '../model/dietDraft';
import { resetDietDraftStore, useDietDraftStore } from '../model/dietDraftStore';
import { clearKnownDietRevision } from '../model/dietRevision';
import { clearFoodPickerResults, deliverFoodPickerResult, type FoodPickerTarget } from '../model/foodPickerResult';
import { DietDayTypesScreen } from './DietDayTypesScreen';
import { DietMealEditorScreen } from './DietMealEditorScreen';
import { DietPlanScreen } from './DietPlanScreen';
import { DietTargetsScreen } from './DietTargetsScreen';

/**
 * CP-N3.4 — o corpo do PUT pode ter metas declaradas PARCIAIS (só kcal); a
 * conta das refeições não depende delas: entram sem metas.
 */
function mealTotalsOfDraft(foods: Map<string, UserFoodResponse>) {
  const input = draftPlanToInput(draftPlan());
  return computeDietPlanTotals(
    { ...input, declaredTargets: null, dayTypes: input.dayTypes.map(type => ({ ...type, declaredTargets: null })) },
    foods,
  );
}

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const STAMP = '2026-12-16T12:00:00.000Z';
const TOTALS_A: NutrientTotals = { calories: 600, protein: 40, carbs: 60, fat: 20 };
const TOTALS_B: NutrientTotals = { calories: 550, protein: 35, carbs: 55, fat: 18 };
const TARGETS: NutrientTotals = { calories: 2000, protein: 150, carbs: 200, fat: 60 };

/** Por 100 g, sem densidade: 'cup' NÃO dá conta (needs_density). */
const RICE: UserFoodResponse = {
  id: 'a'.repeat(24),
  name: 'Arroz',
  brand: null,
  base: 'per_100g',
  calories: 130,
  protein: 2.7,
  carbs: 28,
  fat: 0.3,
  unitWeightGrams: null,
  densityGPerMl: null,
  servings: [],
  state: 'cooked',
  origin: 'manual',
  aiSuggested: false,
  archivedAt: null,
  createdAt: STAMP,
  updatedAt: STAMP,
};

function option(id: string, label: 'a' | 'b' | 'c', totals: NutrientTotals) {
  return { id, label, items: null, declaredTotals: totals, totals, totalsSource: 'totals' as const };
}

/** Dieta com B (Almoço), tipo de dia Treino e uma refeição só no Treino. */
function planFixture(revision: number, lunchName = 'Almoço'): DietPlanResponse {
  return {
    id: 'd'.repeat(24),
    version: 1,
    revision,
    activeFrom: '2026-12-16' as DietPlanResponse['activeFrom'],
    activeTo: null,
    status: 'active',
    author: 'nutritionist',
    source: 'manual',
    format: 'meal_totals',
    declaredTargets: TARGETS,
    dayTypes: [
      { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [], effectiveWeekdays: [2, 4, 5, 6, 7], declaredTargets: null },
      { id: 'training', name: 'Treino', weekdays: [1, 3], effectiveWeekdays: [1, 3], declaredTargets: null },
    ],
    meals: [
      {
        id: 'm1',
        name: lunchName,
        time: '12:00',
        mealSlot: null,
        dayTypeIds: [],
        referenceOptionId: 'o1',
        options: [option('o1', 'a', TOTALS_A), option('o2', 'b', TOTALS_B)],
        totals: TOTALS_A,
      },
      {
        id: 'm2',
        name: 'Pré-treino',
        time: '17:00',
        mealSlot: null,
        dayTypeIds: ['training'],
        referenceOptionId: 'o3',
        options: [option('o3', 'a', TOTALS_B)],
        totals: TOTALS_B,
      },
    ],
    dayTotals: [],
    unresolvedItems: [],
    hasArchivedFood: false,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}

function httpError(status: number, code?: string): AxiosError {
  const config = { headers: {} } as never;
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, {
    status,
    statusText: '',
    headers: {},
    config,
    data: { success: false, code },
  });
}

// ─── Navegação real ──────────────────────────────────────────────────────────

/** FoodPicker de mentira: entrega o alimento pelo canal da base e volta. */
let pickerChoice: { quantity: number; unit: FoodUnit } = { quantity: 150, unit: 'g' };
function FoodPickerStub({ navigation, route }: { navigation: NavigationProp<ParamListBase>; route: RouteProp<ParamListBase> }) {
  const { target } = route.params as { target: FoodPickerTarget };
  return (
    <Pressable
      testID="picker-choose"
      onPress={() => {
        deliverFoodPickerResult(target.requestId, { food: RICE, ...pickerChoice });
        navigation.goBack();
      }}
    />
  );
}

function Home({ navigation }: { navigation: NavigationProp<ParamListBase> }) {
  return (
    <View testID="home">
      <Pressable testID="open-diet" onPress={() => navigation.navigate('DietPlan')}>
        <Text>abrir</Text>
      </Pressable>
    </View>
  );
}

const Stack = createNativeStackNavigator();
const clients: QueryClient[] = [];

async function renderDiet(options: { seed?: DietPlanResponse | null } = {}): Promise<QueryClient> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  clients.push(queryClient);
  if (options.seed !== undefined) queryClient.setQueryData(dietQueryKeys.dietPlanActive, options.seed);
  render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false, animation: 'none' }}>
          <Stack.Screen name="Home" component={Home as never} />
          <Stack.Screen name="DietPlan" component={DietPlanScreen as never} />
          <Stack.Screen name="DietMealEditor" component={DietMealEditorScreen as never} />
          <Stack.Screen name="DietTargets" component={DietTargetsScreen as never} />
          <Stack.Screen name="DietDayTypes" component={DietDayTypesScreen as never} />
          <Stack.Screen name="FoodPicker" component={FoodPickerStub as never} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
  fireEvent.press(await screen.findByTestId('open-diet'));
  await screen.findByTestId('diet-plan-screen');
  return queryClient;
}

/** A tela do topo da pilha (as de baixo continuam montadas). */
async function onTop(testID: string): Promise<void> {
  await waitFor(() => expect(screen.getAllByTestId(testID).length).toBeGreaterThan(0));
}

const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

function lastAlert(): { title: string; buttons: AlertButton[] } {
  const call = alertSpy.mock.calls.at(-1);
  if (!call) throw new Error('nenhum Alert');
  return { title: call[0], buttons: call[2] ?? [] };
}

async function pressAlert(text: string): Promise<void> {
  const button = lastAlert().buttons.find(candidate => candidate.text === text);
  if (!button?.onPress) throw new Error(`botão ${text} não está no Alert "${lastAlert().title}"`);
  await act(async () => {
    button.onPress?.();
    await Promise.resolve();
  });
}

function draftPlan() {
  const draft = useDietDraftStore.getState().draft;
  if (!draft) throw new Error('sem rascunho');
  return draft.plan;
}

function kcalText(kcal: number): string {
  return `diet.totals.kcal ${JSON.stringify({ value: String(Math.round(kcal)) })}`;
}

beforeEach(() => {
  jest.mocked(getDietPlan).mockReset();
  jest.mocked(putDietPlan).mockReset();
  jest.mocked(deleteDietPlan).mockReset();
  jest.mocked(getUserFood).mockReset().mockResolvedValue(RICE);
  alertSpy.mockClear();
  mockToast.mockClear();
  mockOpenPaywall.mockClear();
  mockOffline.mockReturnValue(false);
  mockIsPro.mockReturnValue(true);
  pickerChoice = { quantity: 150, unit: 'g' };
  clearKnownDietRevision();
  clearFoodPickerResults();
  resetDietDraftStore();
});

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
});

// ─── Estado vazio, autor e os dois caminhos ──────────────────────────────────

describe('CP-N3.2 — Minha dieta sem dieta', () => {
  it('"Só metas diárias": metas (os 4) → Salvar pede o autor → PUT com baseRevision 0', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(null);
    jest.mocked(putDietPlan).mockResolvedValue(planFixture(1));
    await renderDiet();
    expect(await screen.findByTestId('diet-plan-empty')).toBeTruthy();
    expect(screen.queryByTestId('diet-plan-save')).toBeNull();

    fireEvent.press(screen.getByTestId('diet-plan-empty-targets'));
    await onTop('diet-targets-screen');
    fireEvent.changeText(screen.getByTestId('diet-targets-calories'), '2000');
    fireEvent.changeText(screen.getByTestId('diet-targets-protein'), '150');
    fireEvent.changeText(screen.getByTestId('diet-targets-carbs'), '200');
    fireEvent.changeText(screen.getByTestId('diet-targets-fat'), '60');
    fireEvent.press(screen.getByTestId('diet-targets-apply'));
    await waitFor(() => expect(screen.queryByTestId('diet-targets-screen')).toBeNull());

    // Sem autor: o Salvar pergunta antes do PUT.
    fireEvent.press(await screen.findByTestId('diet-plan-save'));
    expect(lastAlert().title).toBe('diet.plan.authorPromptTitle');
    expect(putDietPlan).not.toHaveBeenCalled();
    await pressAlert('diet.authors.nutritionist');

    await waitFor(() => expect(putDietPlan).toHaveBeenCalledTimes(1));
    const body = jest.mocked(putDietPlan).mock.calls[0][0];
    expect(body.baseRevision).toBe(0);
    expect(body.author).toBe('nutritionist');
    expect(body.declaredTargets).toEqual(TARGETS);
    expect(body.meals).toEqual([]);
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('diet.plan.saved'));
  });

  it('"Montar refeições" cria a 1ª refeição e abre o editor; largada em branco, sai do rascunho', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(null);
    await renderDiet();
    fireEvent.press(await screen.findByTestId('diet-plan-empty-meals'));
    await onTop('diet-meal-editor-screen');
    expect(draftPlan().meals).toHaveLength(1);

    fireEvent.press(screen.getByTestId('diet-meal-header-back'));
    await waitFor(() => expect(screen.queryByTestId('diet-meal-editor-screen')).toBeNull());
    expect(draftPlan().meals).toHaveLength(0);
    expect(screen.getByTestId('diet-plan-empty')).toBeTruthy();
    expect(screen.queryByTestId('diet-plan-save')).toBeNull();
  });

  it('metas (CP-N3.4): só kcal obrigatória, P/C/G opcionais com o derivado "calculado"; aviso de kcal × macros não bloqueia', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(null);
    await renderDiet();
    fireEvent.press(await screen.findByTestId('diet-plan-empty-targets'));
    await onTop('diet-targets-screen');
    expect(screen.getByTestId('diet-targets-all-or-none')).toBeTruthy();

    // Macro sem kcal: aponta as kcal.
    fireEvent.changeText(screen.getByTestId('diet-targets-protein'), '150');
    fireEvent.press(screen.getByTestId('diet-targets-apply'));
    expect(screen.getByTestId('diet-targets-calories-error').props.children).toMatch(/^diet\.targets\.caloriesRequired/);
    expect(draftPlan().declaredTargets).toBeNull();

    // kcal + proteína: carbo e gordura aparecem como "calculado" e o parcial é aceito.
    fireEvent.changeText(screen.getByTestId('diet-targets-calories'), '2000');
    expect(screen.getByTestId('diet-targets-carbs-derived')).toBeTruthy();
    expect(screen.getByTestId('diet-targets-fat-derived')).toBeTruthy();
    expect(screen.queryByTestId('diet-targets-protein-derived')).toBeNull();
    expect(screen.queryByTestId('diet-targets-mismatch')).toBeNull();

    // Os 4 informados e sem bater: só aviso.
    fireEvent.changeText(screen.getByTestId('diet-targets-carbs'), '200');
    fireEvent.changeText(screen.getByTestId('diet-targets-fat'), '200');
    expect(screen.getByTestId('diet-targets-mismatch')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('diet-targets-carbs'), '');
    fireEvent.changeText(screen.getByTestId('diet-targets-fat'), '');
    fireEvent.press(screen.getByTestId('diet-targets-apply'));
    await waitFor(() => expect(screen.queryByTestId('diet-targets-screen')).toBeNull());
    // Só o que foi informado vai para o rascunho (o derivado não vira "informado").
    expect(draftPlan().declaredTargets).toEqual({ calories: 2000, protein: 150 });
  });
});

// ─── Editor de refeição ──────────────────────────────────────────────────────

describe('CP-N3.2 — Editor de refeição', () => {
  async function openNewMeal(): Promise<string> {
    jest.mocked(getDietPlan).mockResolvedValue(null);
    await renderDiet();
    fireEvent.press(await screen.findByTestId('diet-plan-empty-meals'));
    await onTop('diet-meal-editor-screen');
    return draftPlan().meals[0].id;
  }

  it('abas A|B|C com role tab, estrela única, modo total (kcal calculado) e horário 24 h', async () => {
    const mealId = await openNewMeal();
    fireEvent.changeText(screen.getByTestId('diet-meal-name'), 'Almoço');
    fireEvent.press(screen.getByTestId('diet-meal-time'));
    fireEvent.press(screen.getByTestId('time-sheet-confirm'));
    expect(draftPlan().meals[0].time).toBe('07:30');

    const tabA = screen.getByTestId('diet-meal-tab-a');
    expect(tabA.props.accessibilityRole).toBe('tab');
    expect(tabA.props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));

    fireEvent.press(screen.getByTestId('diet-meal-add-option'));
    expect(screen.getByTestId('diet-meal-tab-b').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    fireEvent.press(screen.getByTestId('diet-meal-add-option'));
    expect(screen.queryByTestId('diet-meal-add-option')).toBeNull();
    expect(screen.getByTestId('diet-meal-options-limit')).toBeTruthy();

    // Estrela na C: só ela fica marcada.
    expect(screen.getByTestId('diet-meal-reference').props.accessibilityState).toEqual(expect.objectContaining({ checked: false }));
    fireEvent.press(screen.getByTestId('diet-meal-reference'));
    const meal = draftPlan().meals[0];
    expect(meal.referenceOptionId).toBe(meal.options[2].id);
    fireEvent.press(screen.getByTestId('diet-meal-tab-a'));
    expect(screen.getByTestId('diet-meal-reference').props.accessibilityState).toEqual(expect.objectContaining({ checked: false }));
    fireEvent.press(screen.getByTestId('diet-meal-tab-c'));
    expect(screen.getByTestId('diet-meal-reference').props.accessibilityState).toEqual(expect.objectContaining({ checked: true }));

    // Modo total na C (a de referência): kcal vazio = calculado; total da refeição ao vivo.
    fireEvent.press(screen.getByTestId('diet-meal-items-mode-total'));
    fireEvent.changeText(screen.getByTestId('diet-meal-items-total-protein'), '30');
    fireEvent.changeText(screen.getByTestId('diet-meal-items-total-carbs'), '50');
    fireEvent.changeText(screen.getByTestId('diet-meal-items-total-fat'), '10');
    expect(screen.getByTestId('diet-meal-items-kcal-calculated')).toBeTruthy();
    const expected = mealTotalsOfDraft(new Map()).meals.find(m => m.mealId === mealId);
    expect(expected?.totals?.calories).toBe(410);
    expect(screen.getByTestId('diet-meal-total-kcal').props.children).toBe(kcalText(410));
  });

  it('modo alimentos: item do FoodPicker, total ao vivo = computeDietPlanTotals; ids nunca reaproveitados', async () => {
    const mealId = await openNewMeal();
    fireEvent.changeText(screen.getByTestId('diet-meal-name'), 'Almoço');
    fireEvent.press(screen.getByTestId('diet-meal-items-add-food'));
    fireEvent.press(await screen.findByTestId('picker-choose'));
    await waitFor(() => expect(draftPlan().meals[0].options[0].items).toHaveLength(1));
    const first = draftPlan().meals[0].options[0].items[0] as DietDraftFoodItem;
    expect(first).toEqual(expect.objectContaining({ userFoodId: RICE.id, quantity: 150, unit: 'g' }));

    const live = computeItemNutrients(RICE, 150, 'g');
    if (!live.ok) throw new Error('o arroz em g dá conta');
    const plan = mealTotalsOfDraft(new Map([[RICE.id, RICE]]));
    expect(plan.meals.find(m => m.mealId === mealId)?.totals?.calories).toBe(live.calories);
    await waitFor(() => expect(screen.getByTestId('diet-meal-total-kcal').props.children).toBe(kcalText(live.calories)));

    // Quantidade mexida: o total acompanha.
    fireEvent.changeText(screen.getByTestId(`diet-meal-items-item-${first.id}-quantity`), '300');
    const doubled = computeItemNutrients(RICE, 300, 'g');
    if (!doubled.ok) throw new Error('idem');
    expect(screen.getByTestId('diet-meal-total-kcal').props.children).toBe(kcalText(doubled.calories));

    // Remove e adiciona de novo: id novo. Opção B removida e recriada: id novo.
    fireEvent.press(screen.getByTestId(`diet-meal-items-item-${first.id}-remove`));
    fireEvent.press(screen.getByTestId('diet-meal-items-add-food'));
    fireEvent.press(await screen.findByTestId('picker-choose'));
    await waitFor(() => expect(draftPlan().meals[0].options[0].items).toHaveLength(1));
    const second = draftPlan().meals[0].options[0].items[0];
    expect(second.id).not.toBe(first.id);

    fireEvent.press(screen.getByTestId('diet-meal-add-option'));
    const optionB = draftPlan().meals[0].options[1].id;
    fireEvent.press(screen.getByTestId('diet-meal-remove-option'));
    await pressAlert('diet.mealEditor.removeConfirm');
    expect(draftPlan().meals[0].options).toHaveLength(1);
    fireEvent.press(screen.getByTestId('diet-meal-add-option'));
    const optionB2 = draftPlan().meals[0].options[1].id;
    expect(optionB2).not.toBe(optionB);
    const ids = [mealId, first.id, second.id, optionB, optionB2, draftPlan().meals[0].options[0].id];
    expect(new Set(ids).size).toBe(ids.length);
    expect(useDietDraftStore.getState().draft?.usedIds).toEqual(expect.arrayContaining(ids));
  });

  it('item que não dá conta mostra o motivo e bloqueia o salvar (nenhum PUT)', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(3));
    await renderDiet();
    fireEvent.press(await screen.findByTestId('diet-plan-meal-m1'));
    await onTop('diet-meal-editor-screen');
    fireEvent.press(screen.getByTestId('diet-meal-items-mode-foods'));
    pickerChoice = { quantity: 1, unit: 'cup' };
    fireEvent.press(screen.getByTestId('diet-meal-items-add-food'));
    fireEvent.press(await screen.findByTestId('picker-choose'));
    await waitFor(() => expect(draftPlan().meals[0].options[0].items).toHaveLength(1));
    const item = draftPlan().meals[0].options[0].items[0];
    expect(screen.getByTestId(`diet-meal-items-item-${item.id}-reason`).props.children).toBe('diet.unresolved.needs_density');

    // "Pronto" não sai com problema; a seta volta (o rascunho fica).
    fireEvent.press(screen.getByTestId('diet-meal-done'));
    expect(screen.getByTestId('diet-meal-review')).toBeTruthy();
    fireEvent.press(screen.getByTestId('diet-meal-header-back'));
    await waitFor(() => expect(screen.queryByTestId('diet-meal-editor-screen')).toBeNull());

    fireEvent.press(screen.getByTestId('diet-plan-save'));
    await waitFor(() => expect(screen.getByTestId('diet-plan-validation-message').props.children).toMatch(/^diet\.unresolved\.needs_density/));
    expect(putDietPlan).not.toHaveBeenCalled();
    expect(screen.getByTestId('diet-plan-meal-m1-review')).toBeTruthy();

    // "Revisar" abre a refeição com os erros.
    fireEvent.press(screen.getByTestId('diet-plan-validation-review'));
    await onTop('diet-meal-editor-screen');
    expect(screen.getByTestId('diet-meal-review')).toBeTruthy();
  });
});

// ─── Grátis: cadeados (B4) ───────────────────────────────────────────────────

describe('CP-N3.2 (correções) — Minha dieta: diferença %, limite de refeições e textos', () => {
  function diffText(key: string): string {
    const view = screen.getByTestId(`diet-plan-target-diff-${key}`);
    const text = screen.getAllByText(/diet\.plan\.diffLine/).find(node => {
      let parent = node.parent;
      while (parent && parent !== view) parent = parent.parent;
      return parent === view;
    });
    return String(text?.props.children);
  }

  it('com meta: diferença % por nutriente, com a linha montada pelo i18n (sem meta, nada)', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(3));
    await renderDiet();
    // Todos os dias = só o Almoço (600 kcal) contra 2000 kcal → 70% abaixo.
    expect(await screen.findByTestId('diet-plan-target-diff')).toBeTruthy();
    expect(diffText('calories')).toContain('diet.plan.diffLine');
    expect(diffText('calories')).toContain('common.macros.calories');
    expect(diffText('calories')).toContain('diet.plan.diffBelow');
    expect(diffText('calories')).toContain('70');
    // 20 g de gordura contra 60 g → 67% abaixo (arredondado).
    expect(diffText('fat')).toContain('67');
    expect(screen.getByTestId('diet-plan-target-diff-protein').props.accessibilityLabel).toContain('diet.plan.diffBelowA11y');
  });

  it('sem meta declarada: a diferença % não aparece', async () => {
    jest.mocked(getDietPlan).mockResolvedValue({ ...planFixture(3), declaredTargets: null });
    await renderDiet();
    expect(await screen.findByTestId('diet-plan-meal-m1')).toBeTruthy();
    expect(screen.queryByTestId('diet-plan-target-diff')).toBeNull();
  });

  it('"+ Adicionar refeição" some no limite (DIET_MEALS_MAX) e o texto do limite aparece', async () => {
    const base = planFixture(3);
    const lunch = base.meals[0];
    const meals = Array.from({ length: DIET_MEALS_MAX }, (_, index) => ({
      ...lunch,
      id: `meal-${index}`,
      options: lunch.options.map(item => ({ ...item, id: `${item.id}-${index}` })),
      referenceOptionId: `${lunch.referenceOptionId}-${index}`,
    }));
    jest.mocked(getDietPlan).mockResolvedValue({ ...base, meals });
    await renderDiet();
    expect(await screen.findByTestId('diet-plan-meals-limit')).toBeTruthy();
    expect(String(screen.getByTestId('diet-plan-meals-limit').props.children)).toContain(`"max":${DIET_MEALS_MAX}`);
    expect(screen.queryByTestId('diet-plan-add-meal')).toBeNull();
  });

  it('abaixo do limite: "+ Adicionar refeição" aparece e não há texto de limite', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(3));
    await renderDiet();
    expect(await screen.findByTestId('diet-plan-add-meal')).toBeTruthy();
    expect(screen.queryByTestId('diet-plan-meals-limit')).toBeNull();
  });

  it('"Todos os dias" sempre pelo i18n (o nome gravado é de outro idioma) e a letra da opção Pro vem da tradução', async () => {
    const base = planFixture(3);
    jest.mocked(getDietPlan).mockResolvedValue({
      ...base,
      dayTypes: base.dayTypes.map(type => (type.id === DIET_DEFAULT_DAY_TYPE_ID ? { ...type, name: 'Every day' } : type)),
    });
    mockIsPro.mockReturnValue(false);
    await renderDiet();
    const chip = await screen.findByTestId(`diet-plan-day-type-${DIET_DEFAULT_DAY_TYPE_ID}`);
    expect(chip.props.accessibilityLabel).toBe('diet.dayTypes.allDays');
    expect(screen.queryByText('Every day')).toBeNull();
    const lock = screen.getByTestId('diet-plan-meal-m1-option-b-lock');
    expect(lock.props.accessibilityLabel).toBe(`diet.common.markOptionPro ${JSON.stringify({ label: 'diet.optionLetters.b' })}`);
  });
});

describe('CP-N3.2 — Plano grátis', () => {
  beforeEach(() => mockIsPro.mockReturnValue(false));

  it('B/C e tipos de dia com cadeado → paywall pro_feature', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(3));
    await renderDiet();
    expect(await screen.findByTestId('diet-plan-meal-m1-option-b-lock')).toBeTruthy();
    expect(screen.queryByTestId('diet-plan-meal-m1-option-a-lock')).toBeNull();

    fireEvent.press(screen.getByTestId('diet-plan-day-type-training'));
    expect(mockOpenPaywall).toHaveBeenLastCalledWith('pro_feature');
    expect(screen.queryByTestId('diet-plan-meal-m2')).toBeNull();

    fireEvent.press(screen.getByTestId('diet-plan-menu'));
    fireEvent.press(screen.getByTestId('diet-plan-menu-day-types'));
    // M3: o paywall só abre depois que a folha do menu fechou.
    await waitFor(() => expect(mockOpenPaywall).toHaveBeenCalledTimes(2));

    fireEvent.press(screen.getByTestId('diet-plan-meal-m1'));
    await onTop('diet-meal-editor-screen');
    fireEvent.press(screen.getByTestId('diet-meal-tab-b'));
    expect(screen.getByTestId('diet-meal-tab-b').props.accessibilityLabel).toContain('diet.common.markOptionPro');
    fireEvent.press(screen.getByTestId('diet-meal-option-lock'));
    fireEvent.press(screen.getByTestId('diet-meal-day-type-training'));
    expect(mockOpenPaywall.mock.calls.map(([trigger]: [string]) => trigger)).toEqual(['pro_feature', 'pro_feature', 'pro_feature', 'pro_feature']);
    // O grátis PODE cadastrar opção (decisão 1): o "+ Opção" continua.
    expect(screen.getByTestId('diet-meal-add-option')).toBeTruthy();
  });

  it('renomear refeição no grátis: o PUT mantém B/C e os tipos de dia (baseRevision = a do servidor)', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(3));
    jest.mocked(putDietPlan).mockResolvedValue(planFixture(4, 'Almoço leve'));
    await renderDiet();
    fireEvent.press(await screen.findByTestId('diet-plan-meal-m1'));
    await onTop('diet-meal-editor-screen');
    fireEvent.changeText(screen.getByTestId('diet-meal-name'), 'Almoço leve');
    fireEvent.press(screen.getByTestId('diet-meal-done'));
    await waitFor(() => expect(screen.queryByTestId('diet-meal-editor-screen')).toBeNull());

    fireEvent.press(screen.getByTestId('diet-plan-save'));
    await waitFor(() => expect(putDietPlan).toHaveBeenCalledTimes(1));
    const body = jest.mocked(putDietPlan).mock.calls[0][0];
    expect(body.baseRevision).toBe(3);
    expect(body.dayTypes.map(type => type.id)).toEqual([DIET_DEFAULT_DAY_TYPE_ID, 'training']);
    const lunch = body.meals?.find(meal => meal.id === 'm1');
    expect(lunch?.name).toBe('Almoço leve');
    expect(lunch?.options.map(item => item.label)).toEqual(['a', 'b']);
    expect(lunch?.options[1].totals).toEqual(TOTALS_B);
    expect(body.meals?.find(meal => meal.id === 'm2')?.dayTypeIds).toEqual(['training']);
  });
});

// ─── Salvar: revision, conflitos, descartar, offline ─────────────────────────

describe('CP-N3.2 — Salvar a Minha dieta', () => {
  async function renameLunch(name: string): Promise<void> {
    fireEvent.press(await screen.findByTestId('diet-plan-meal-m1'));
    await onTop('diet-meal-editor-screen');
    fireEvent.changeText(screen.getByTestId('diet-meal-name'), name);
    fireEvent.press(screen.getByTestId('diet-meal-done'));
    await waitFor(() => expect(screen.queryByTestId('diet-meal-editor-screen')).toBeNull());
  }

  it('409 → "alterada em outro aparelho" → confirmar → carrega a versão nova', async () => {
    jest.mocked(getDietPlan).mockResolvedValueOnce(planFixture(3)).mockResolvedValue(planFixture(5, 'Do tablet'));
    jest.mocked(putDietPlan).mockRejectedValue(httpError(409, DIET_PLAN_ERROR_CODES.revisionConflict));
    await renderDiet();
    await renameLunch('Meu almoço');
    fireEvent.press(screen.getByTestId('diet-plan-save'));
    await waitFor(() => expect(lastAlert().title).toBe('diet.plan.conflictTitle'));
    expect(draftPlan().meals[0].name).toBe('Meu almoço');

    await pressAlert('diet.plan.conflictLoad');
    expect(lastAlert().title).toBe('diet.plan.conflictConfirmTitle');
    await pressAlert('diet.plan.conflictConfirm');
    await waitFor(() => expect(draftPlan().meals[0].name).toBe('Do tablet'));
    expect(useDietDraftStore.getState().draft?.baseRevision).toBe(5);
    expect(screen.queryByTestId('diet-plan-save')).toBeNull();
  });

  it('409 e o servidor sem dieta (D11) → "Salvar a sua por cima?" → PUT sem baseRevision', async () => {
    jest.mocked(getDietPlan).mockResolvedValueOnce(planFixture(3)).mockResolvedValue(null);
    jest
      .mocked(putDietPlan)
      .mockRejectedValueOnce(httpError(409, DIET_PLAN_ERROR_CODES.revisionConflict))
      .mockResolvedValue(planFixture(1, 'Meu almoço'));
    await renderDiet();
    await renameLunch('Meu almoço');
    fireEvent.press(screen.getByTestId('diet-plan-save'));
    await waitFor(() => expect(lastAlert().title).toBe('diet.plan.overwriteTitle'));
    await pressAlert('diet.plan.overwriteConfirm');
    await waitFor(() => expect(putDietPlan).toHaveBeenCalledTimes(2));
    expect(jest.mocked(putDietPlan).mock.calls[0][0].baseRevision).toBe(3);
    expect(jest.mocked(putDietPlan).mock.calls[1][0]).not.toHaveProperty('baseRevision');
  });

  it('Desativar (DELETE) e cadastrar de novo: o PUT vai com R+1', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(3));
    jest.mocked(deleteDietPlan).mockResolvedValue(undefined);
    jest.mocked(putDietPlan).mockResolvedValue(planFixture(5));
    await renderDiet();
    fireEvent.press(await screen.findByTestId('diet-plan-menu'));
    alertSpy.mockClear();
    fireEvent.press(screen.getByTestId('diet-plan-menu-deactivate'));
    // M3: a confirmação NÃO sai no mesmo toque que fecha a folha (iOS não a mostraria)…
    expect(alertSpy).not.toHaveBeenCalled();
    // …e sim depois que ela terminou de descer.
    await waitFor(() => expect(lastAlert().title).toBe('diet.plan.deactivateTitle'));
    await pressAlert('diet.plan.deactivateConfirm');
    expect(await screen.findByTestId('diet-plan-empty')).toBeTruthy();
    expect(deleteDietPlan).toHaveBeenCalledTimes(1);

    fireEvent.press(screen.getByTestId('diet-plan-empty-meals'));
    await onTop('diet-meal-editor-screen');
    fireEvent.changeText(screen.getByTestId('diet-meal-name'), 'Café');
    fireEvent.press(screen.getByTestId('diet-meal-items-mode-total'));
    fireEvent.changeText(screen.getByTestId('diet-meal-items-total-calories'), '300');
    fireEvent.press(screen.getByTestId('diet-meal-done'));
    await waitFor(() => expect(screen.queryByTestId('diet-meal-editor-screen')).toBeNull());
    fireEvent.press(screen.getByTestId('diet-plan-save'));
    await pressAlert('diet.authors.self');
    await waitFor(() => expect(putDietPlan).toHaveBeenCalledTimes(1));
    expect(jest.mocked(putDietPlan).mock.calls[0][0].baseRevision).toBe(4);
  });

  it('sem internet: "Precisa de internet", nenhum PUT e o rascunho continua', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(3));
    await renderDiet();
    await renameLunch('Meu almoço');
    mockOffline.mockReturnValue(true);
    fireEvent.press(screen.getByTestId('diet-plan-save'));
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith({ message: 'diet.common.needsInternet', forceCustom: true }),
    );
    expect(putDietPlan).not.toHaveBeenCalled();
    expect(draftPlan().meals[0].name).toBe('Meu almoço');
    expect(screen.getByTestId('diet-plan-save')).toBeTruthy();
  });

  it('sair com alteração → "Descartar alterações?"; confirmar sai e descarta o rascunho', async () => {
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(3));
    await renderDiet();
    await renameLunch('Meu almoço');
    fireEvent.press(screen.getByTestId('diet-plan-header-back'));
    expect(lastAlert().title).toBe('diet.common.discardTitle');
    expect(screen.getByTestId('diet-plan-screen')).toBeTruthy();

    await pressAlert('diet.common.discardConfirm');
    await waitFor(() => expect(screen.queryByTestId('diet-plan-screen')).toBeNull());
    expect(useDietDraftStore.getState().draft).toBeNull();
  });

  it('leitura offline pelo cache persistido: abre a dieta sem rede', async () => {
    mockOffline.mockReturnValue(true);
    jest.mocked(getDietPlan).mockImplementation(() => new Promise(() => undefined));
    await renderDiet({ seed: planFixture(3) });
    expect(await screen.findByTestId('diet-plan-meal-m1')).toBeTruthy();
    expect(screen.getByTestId('diet-plan-since').props.children).toBe(`diet.plan.since ${JSON.stringify({ date: '16/12' })}`);
    expect(screen.getByTestId('diet-plan-meal-m1-total-kcal').props.children).toBe(kcalText(TOTALS_A.calories));
    // Metas ao lado, com a diferença em %.
    expect(screen.getByTestId('diet-plan-target-diff-calories')).toBeTruthy();
  });
});

// ─── Tipos de dia (Pro) e B5 ─────────────────────────────────────────────────

describe('CP-N3.2 — Tipos de dia', () => {
  async function openDayTypes(): Promise<void> {
    jest.mocked(getDietPlan).mockResolvedValue(planFixture(3));
    await renderDiet();
    fireEvent.press(await screen.findByTestId('diet-plan-menu'));
    fireEvent.press(screen.getByTestId('diet-plan-menu-day-types'));
    await onTop('diet-day-types-screen');
  }

  it('dia já usado por outro tipo fica indisponível; novo tipo com id novo', async () => {
    await openDayTypes();
    fireEvent.press(screen.getByTestId('diet-day-types-add'));
    const created = draftPlan().dayTypes[2];
    expect(created.id).not.toBe('training');
    const monday = screen.getByTestId(`diet-day-type-${created.id}-weekday-1`);
    expect(monday.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    fireEvent.press(screen.getByTestId(`diet-day-type-${created.id}-weekday-2`));
    expect(draftPlan().dayTypes[2].weekdays).toEqual([2]);
  });

  it('B5: apagar tipo com refeição só dele pergunta — mover para outro tipo', async () => {
    await openDayTypes();
    fireEvent.press(screen.getByTestId('diet-day-type-training-remove'));
    expect(screen.getByTestId('diet-day-types-remove-sheet')).toBeTruthy();
    fireEvent.press(screen.getByTestId(`diet-day-types-remove-move-${DIET_DEFAULT_DAY_TYPE_ID}`));
    expect(draftPlan().dayTypes.map(type => type.id)).toEqual([DIET_DEFAULT_DAY_TYPE_ID]);
    expect(draftPlan().meals.find(meal => meal.id === 'm2')?.dayTypeIds).toEqual([DIET_DEFAULT_DAY_TYPE_ID]);
  });

  it('B5: ou apagar as refeições que só valiam nele', async () => {
    await openDayTypes();
    fireEvent.press(screen.getByTestId('diet-day-type-training-remove'));
    fireEvent.press(screen.getByTestId('diet-day-types-remove-delete-meals'));
    expect(draftPlan().meals.map(meal => meal.id)).toEqual(['m1']);
  });

  it('grátis (ex-Pro com a tela aberta): cadeado → paywall pro_feature; tipos ficam só de leitura', async () => {
    await openDayTypes();
    mockIsPro.mockReturnValue(false);
    // Qualquer mudança no rascunho re-renderiza com o plano novo.
    act(() => useDietDraftStore.getState().dispatch({ type: 'setAuthor', author: 'self' }));
    expect(screen.getByTestId('diet-day-types-locked')).toBeTruthy();
    expect(screen.getByTestId('diet-day-type-training-name').props.editable).toBe(false);
    expect(screen.queryByTestId('diet-day-type-training-remove')).toBeNull();
    fireEvent.press(screen.getByTestId('diet-day-types-lock'));
    fireEvent.press(screen.getByTestId('diet-day-types-add'));
    expect(mockOpenPaywall.mock.calls.map(([trigger]: [string]) => trigger)).toEqual(['pro_feature', 'pro_feature']);
    expect(draftPlan().dayTypes).toHaveLength(2);
  });
});
