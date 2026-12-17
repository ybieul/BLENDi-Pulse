// CP-N3.3 (Tarefa 3) — Card "Hoje":
//   • com dieta: até HOME_TODAY_CARD_MAX_MEALS refeições, pendentes primeiro;
//     toque na pendente marca; segurar abre a folha; linha marcada abre a
//     folha; ações do leitor de tela (Marcar / Desmarcar / Mais opções);
//     "Aguardando envio" no pendente da fila; "Ver todas" → Diário de hoje;
//   • só metas: o que falta e o atalho do registro rápido;
//   • sem dieta: convite com "Agora não" persistente por conta (M16);
//   • carregando: altura reservada (não some da Home).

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
jest.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { id: string; timezone: string; unitSystem: string } }) => unknown) =>
    selector({ user: { id: 'user-A', timezone: 'America/Sao_Paulo', unitSystem: 'metric' } }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../../../config/storage', () => {
  const store = new Map<string, string>();
  return {
    createAppStorage: () => ({
      getString: (key: string) => store.get(key),
      set: (key: string, value: string | number | boolean) => {
        store.set(key, String(value));
      },
      delete: (key: string) => {
        store.delete(key);
      },
    }),
  };
});
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));
const mockOpenQuickLog = jest.fn();
jest.mock('../../register/registerContext', () => ({ useRegister: () => ({ openQuickLog: mockOpenQuickLog }) }));
jest.mock('../hooks/useDietPaywall', () => ({ useDietPaywall: () => ({ openProFeaturePaywall: jest.fn() }) }));
jest.mock('../../diary/diaryUndo', () => ({ useHiddenDiaryKeys: () => new Set<string>(), diaryItemKey: () => 'k' }));
jest.mock('../../../services/timezone.service', () => ({ getDeviceTimezone: () => 'America/Sao_Paulo' }));
const mockNutritionDay = jest.fn();
jest.mock('../../../hooks/useNutritionDay', () => ({ useNutritionDay: () => ({ data: mockNutritionDay() as unknown }) }));
const mockDayState = jest.fn();
jest.mock('../marking/useDietDay', () => ({ useDietDayView: () => mockDayState() as unknown }));
const mockMarker = { tap: jest.fn(), markEaten: jest.fn(), markSkipped: jest.fn(), markDeviated: jest.fn(), unmark: jest.fn() };
jest.mock('../marking/useDietMealMarker', () => ({ useDietMealMarker: () => mockMarker }));
jest.mock('../marking/DietMarkSheet', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { Text } = require('react-native') as typeof import('react-native');
  return {
    DietMarkSheet: ({ visible, view }: { visible: boolean; view: { meal: { id: string } } | null }) =>
      visible && view ? <Text testID="mark-sheet">{view.meal.id}</Text> : null,
  };
});

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  HOME_TODAY_CARD_MAX_MEALS,
  type DietDayResponse,
  type LocalDate,
} from '@blendi/shared';

import { buildDietDayView } from '../marking/dietDayView';
import { TodayCard } from './TodayCard';
import { clearTodayInviteDismissal, dismissTodayInvite, isTodayInviteDismissed } from './todayInvite';

const TODAY = '2026-12-16' as LocalDate;
const TOTALS = { calories: 500, protein: 30, carbs: 50, fat: 15 };

function meal(id: string, time: string, mark: DietDayResponse['meals'][number]['mark'] = null): DietDayResponse['meals'][number] {
  return {
    id,
    name: `Refeição ${id}`,
    time,
    mealSlot: 'lunch',
    inDayType: true,
    referenceOptionId: 'o1',
    lastEatenOptionId: null,
    tapOptionId: 'o1',
    options: [
      { id: 'o1', label: 'a', totals: TOTALS, totalsSource: 'totals', markable: true },
      { id: 'o2', label: 'b', totals: TOTALS, totalsSource: 'totals', markable: false },
    ],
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

function readyState(meals: DietDayResponse['meals'], format = 'meal_totals') {
  const day: DietDayResponse = {
    localDate: TODAY,
    dietPlan: { id: 'd'.repeat(24), version: 1, revision: 1, activeFrom: TODAY, activeTo: null, status: 'active' },
    dayTypeId: DIET_DEFAULT_DAY_TYPE_ID,
    isPro: false,
    meals,
    unmatchedMarks: [],
  };
  return { status: 'ready', view: buildDietDayView({ day, source: 'server', pending: [], sending: new Map() }), plan: { format }, refetch: jest.fn() };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockNutritionDay.mockReturnValue(undefined);
  // O "Agora não" fica no armazenamento (Map do mock): cada teste começa limpo.
  clearTodayInviteDismissal('user-A');
});

describe('CP-N3.3 — card "Hoje"', () => {
  it('com dieta: no máximo HOME_TODAY_CARD_MAX_MEALS, pendentes primeiro; toque marca; segurar abre a folha', () => {
    const meals = [
      meal('m1', '07:00', MARK),
      meal('m2', '10:00'),
      meal('m3', '12:00'),
      meal('m4', '16:00'),
      meal('m5', '20:00'),
    ];
    mockDayState.mockReturnValue(readyState(meals));
    render(<TodayCard />);
    const rows = screen.getAllByTestId(/^home-today-card-meal-m\d$/);
    expect(rows).toHaveLength(HOME_TODAY_CARD_MAX_MEALS);
    expect(rows.map(row => row.props.testID as string)).toEqual([
      'home-today-card-meal-m2',
      'home-today-card-meal-m3',
      'home-today-card-meal-m4',
      'home-today-card-meal-m5',
    ]);
    fireEvent.press(screen.getByTestId('home-today-card-meal-m2'));
    expect(mockMarker.tap).toHaveBeenCalledTimes(1);
    fireEvent(screen.getByTestId('home-today-card-meal-m3'), 'longPress');
    expect(screen.getByTestId('mark-sheet').props.children).toBe('m3');
  });

  it('linha marcada: toque abre a folha; leitor de tela tem Desmarcar e Mais opções', () => {
    mockDayState.mockReturnValue(readyState([meal('m1', '07:00', MARK)]));
    render(<TodayCard />);
    const row = screen.getByTestId('home-today-card-meal-m1');
    // Auditoria: sem ação repetida — tocar já é "Mais opções".
    expect(row.props.accessibilityActions).toEqual([
      { name: 'activate', label: 'dietMark.actions.more' },
      { name: 'unmark', label: 'dietMark.actions.unmark' },
    ]);
    expect(row.props.accessibilityState).toEqual({ busy: false, checked: true });
    expect(String(row.props.accessibilityLabel)).toContain('Refeição m1');
    fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'unmark' } });
    expect(mockMarker.unmark).toHaveBeenCalledTimes(1);
    fireEvent.press(row);
    expect(screen.getByTestId('mark-sheet')).toBeTruthy();
    expect(mockMarker.tap).not.toHaveBeenCalled();
  });

  it('auditoria: linha não marcada — tocar marca, "Mais opções" abre a folha; sem ação repetida', () => {
    mockDayState.mockReturnValue(readyState([meal('m2', '10:00')]));
    render(<TodayCard />);
    const row = screen.getByTestId('home-today-card-meal-m2');
    expect(row.props.accessibilityActions).toEqual([
      { name: 'activate', label: 'dietMark.actions.mark' },
      { name: 'more', label: 'dietMark.actions.more' },
    ]);
    expect(row.props.accessibilityState).toEqual({ busy: false, checked: false });
    fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(mockMarker.tap).toHaveBeenCalledTimes(1);
    fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'more' } });
    expect(screen.getByTestId('mark-sheet').props.children).toBe('m2');
  });

  it('auditoria: o rótulo do leitor de tela não leva o separador visual " · "', () => {
    mockDayState.mockReturnValue(readyState([meal('m1', '07:00', { ...MARK, portionFraction: 0.5 })]));
    render(<TodayCard />);
    const label = String(screen.getByTestId('home-today-card-meal-m1').props.accessibilityLabel);
    expect(label).toContain('dietMark.portion.half');
    expect(label).not.toContain('dietMark.separator');
  });

  it('"Ver todas" leva ao Diário de hoje', () => {
    mockDayState.mockReturnValue(readyState([meal('m1', '07:00')]));
    render(<TodayCard />);
    fireEvent.press(screen.getByTestId('home-today-card-see-all'));
    expect(mockNavigate).toHaveBeenCalledWith('Track', { screen: 'TrackMain', params: { segment: 'day', date: TODAY } });
  });

  it('só metas: o que falta e o atalho do registro rápido', () => {
    mockDayState.mockReturnValue(readyState([], 'goals_only'));
    mockNutritionDay.mockReturnValue({
      localDate: TODAY,
      totals: { calories: 1500, protein: 100, carbs: 150, fat: 50 },
      targets: { localDate: TODAY, calories: 2000, protein: 120, carbs: 200, fat: 60, hydrationMl: 2000 },
      logs: [],
    });
    render(<TodayCard />);
    expect(screen.getByText('dietToday.goals.left {"value":"500"}')).toBeTruthy();
    fireEvent.press(screen.getByTestId('home-today-card-quick-log'));
    expect(mockOpenQuickLog).toHaveBeenCalledWith(expect.objectContaining({ localDate: TODAY }));
  });

  it('sem dieta: convite; "Agora não" some e fica guardado por conta', () => {
    mockDayState.mockReturnValue({ status: 'noDiet', view: null, plan: null, refetch: jest.fn() });
    render(<TodayCard />);
    fireEvent.press(screen.getByTestId('home-today-card-invite-dismiss'));
    expect(screen.queryByTestId('home-today-card-invite')).toBeNull();
    expect(isTodayInviteDismissed('user-A')).toBe(true);
    expect(isTodayInviteDismissed('user-B')).toBe(false);
  });

  it('carregando: o card fica com a altura reservada', () => {
    mockDayState.mockReturnValue({ status: 'loading', view: null, plan: undefined, refetch: jest.fn() });
    render(<TodayCard />);
    expect(screen.getByTestId('home-today-card-loading')).toBeTruthy();
  });

  it('revisão: limpar o "Agora não" com o card montado traz o convite de volta na hora', () => {
    mockDayState.mockReturnValue({ status: 'noDiet', view: null, plan: null, refetch: jest.fn() });
    dismissTodayInvite('user-A');
    render(<TodayCard />);
    expect(screen.queryByTestId('home-today-card-invite')).toBeNull();
    // Abrir Minha dieta limpa a dispensa; a Home (que não desmonta) reage.
    act(() => clearTodayInviteDismissal('user-A'));
    expect(screen.getByTestId('home-today-card-invite')).toBeTruthy();
    act(() => dismissTodayInvite('user-A'));
    expect(screen.queryByTestId('home-today-card-invite')).toBeNull();
  });

  it('revisão: convite dispensado e ainda carregando — não reserva altura (não pisca e some)', () => {
    dismissTodayInvite('user-A');
    mockDayState.mockReturnValue({ status: 'loading', view: null, plan: undefined, refetch: jest.fn() });
    render(<TodayCard />);
    expect(screen.queryByTestId('home-today-card-loading')).toBeNull();
    expect(screen.toJSON()).toBeNull();
  });

  it('revisão: com dieta, o "Agora não" não esconde o card carregando', () => {
    dismissTodayInvite('user-A');
    mockDayState.mockReturnValue({ status: 'loading', view: null, plan: { id: 'p1' }, refetch: jest.fn() });
    render(<TodayCard />);
    expect(screen.getByTestId('home-today-card-loading')).toBeTruthy();
  });
});
