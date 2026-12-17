// CP-N3.2 — Índice do segmento Listas: cotas do grátis ("N de 50"/"N de 20")
// e do Pro (só "N"), estados da Minha dieta (carregando, sem dieta, "Ativa
// desde dd/mm" no fuso da conta — sem o dia anterior do UTC) e navegação.

jest.mock('../../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    // Chave + parâmetros: o teste confere o que entra na frase.
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
    locale: 'pt-BR',
  }),
}));
jest.mock('../../../hooks/useToday', () => ({ useToday: () => '2026-12-16' }));
// Fuso da conta em UTC−3: '2026-12-16' lido como UTC viraria 15/12.
jest.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { timezone: string } }) => unknown) =>
    selector({ user: { timezone: 'America/Sao_Paulo' } }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../../../screens/ShoppingListsScreen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const RN = require('react-native') as typeof import('react-native');
  return { ShoppingListsScreen: () => <RN.View testID="shopping-lists" /> };
});

const mockIsPro = jest.fn(() => false);
const mockDietPlan = jest.fn<{ data: unknown }, []>(() => ({ data: null }));
const mockFoodsCount = jest.fn<{ data: number | undefined }, []>(() => ({ data: 12 }));
const mockMealsCount = jest.fn<{ data: number | undefined }, []>(() => ({ data: 3 }));
jest.mock('../../../hooks/useIsPro', () => ({ useIsPro: () => mockIsPro() }));
jest.mock('../hooks/useDietPlan', () => ({ useDietPlan: () => mockDietPlan() }));
jest.mock('../hooks/useUserFoods', () => ({ useUserFoodsCount: () => mockFoodsCount() }));
jest.mock('../hooks/useSavedMeals', () => ({ useSavedMealsCount: () => mockMealsCount() }));

import { fireEvent, render, screen } from '@testing-library/react-native';
import { FREE_SAVED_MEALS, FREE_USER_FOODS } from '@blendi/shared';

import { ListsIndex } from './ListsIndex';

const navigate = jest.fn();
const navigation = { navigate } as never;

function statusOf(testID: string): string {
  return String(screen.getByTestId(`${testID}-status`).props.children);
}

beforeEach(() => {
  navigate.mockClear();
  mockIsPro.mockReturnValue(false);
  mockDietPlan.mockReturnValue({ data: null });
  mockFoodsCount.mockReturnValue({ data: 12 });
  mockMealsCount.mockReturnValue({ data: 3 });
});

describe('CP-N3.2 — ListsIndex', () => {
  it('grátis: "N de max" com as cotas do shared', () => {
    render(<ListsIndex navigation={navigation} />);
    expect(statusOf('lists-entry-user-foods')).toBe(`dietLists.quotaFree ${JSON.stringify({ used: '12', max: String(FREE_USER_FOODS) })}`);
    expect(statusOf('lists-entry-saved-meals')).toBe(`dietLists.quotaFree ${JSON.stringify({ used: '3', max: String(FREE_SAVED_MEALS) })}`);
    expect(screen.getByTestId('shopping-lists')).toBeTruthy();
  });

  it('Pro: só a contagem', () => {
    mockIsPro.mockReturnValue(true);
    render(<ListsIndex navigation={navigation} />);
    expect(statusOf('lists-entry-user-foods')).toBe(`dietLists.quotaPro ${JSON.stringify({ used: '12' })}`);
    expect(statusOf('lists-entry-saved-meals')).toBe(`dietLists.quotaPro ${JSON.stringify({ used: '3' })}`);
  });

  it('contagem ainda sem dado: sem linha de status (nunca "0 de 50" falso)', () => {
    mockFoodsCount.mockReturnValue({ data: undefined });
    render(<ListsIndex navigation={navigation} />);
    expect(screen.queryByTestId('lists-entry-user-foods-status')).toBeNull();
  });

  it('Minha dieta: sem dieta, carregando e "Ativa desde dd/mm" no fuso da conta', () => {
    const view = render(<ListsIndex navigation={navigation} />);
    expect(statusOf('lists-entry-diet')).toBe('dietLists.myDietEmpty');

    mockDietPlan.mockReturnValue({ data: undefined });
    view.rerender(<ListsIndex navigation={navigation} />);
    expect(screen.queryByTestId('lists-entry-diet-status')).toBeNull();

    mockDietPlan.mockReturnValue({ data: { activeFrom: '2026-12-16' } });
    view.rerender(<ListsIndex navigation={navigation} />);
    expect(statusOf('lists-entry-diet')).toBe(`dietLists.myDietActiveSince ${JSON.stringify({ date: '16/12' })}`);
  });

  it('cada entrada abre a sua tela', () => {
    render(<ListsIndex navigation={navigation} />);
    fireEvent.press(screen.getByTestId('lists-entry-diet'));
    fireEvent.press(screen.getByTestId('lists-entry-user-foods'));
    fireEvent.press(screen.getByTestId('lists-entry-saved-meals'));
    expect(navigate.mock.calls.map(([route]: [string]) => route)).toEqual(['DietPlan', 'UserFoods', 'SavedMeals']);
  });
});
