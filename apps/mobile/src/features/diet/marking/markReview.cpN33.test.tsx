// CP-N3.3 (revisão) — correções do núcleo da marcação:
//   • folha numa marcação ÓRFÃ (refeição fora da versão do dia, sem opções):
//     só "Desmarcar" — nada de porções, "Pulei" ou "Comi diferente" (12);
//   • Diário: deslizar uma marcação da fila DESMARCA a refeição no dia (fila e
//     servidor) pelo marcador, em vez de só tirar o pendente (5);
//   • rótulo de acessibilidade da opção trancada: uma menção à opção + "Pro" (14);
//   • auditoria: linha marcada do Diário com "Desmarcar"/"Mais opções" e rótulo
//     sem o " · " visual; "Planejado" agrupado com papel de botão.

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
jest.mock('../../../store/auth.store', () => ({
  useAuthStore: (selector: (state: { user: { id: string; timezone: string; unitSystem: string } }) => unknown) =>
    selector({ user: { id: 'u1', timezone: 'America/Sao_Paulo', unitSystem: 'metric' } }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@expo/vector-icons', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const { View } = require('react-native') as typeof import('react-native');
  return { Ionicons: ({ testID }: { testID?: string }) => (testID ? <View testID={testID} /> : null) };
});

const mockMarker = { tap: jest.fn(), markEaten: jest.fn(), markSkipped: jest.fn(), markDeviated: jest.fn(), unmark: jest.fn() };
jest.mock('./useDietMealMarker', () => ({ useDietMealMarker: () => mockMarker }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn() }) }));
jest.mock('../hooks/useDietPaywall', () => ({ useDietPaywall: () => ({ openProFeaturePaywall: jest.fn() }) }));
const mockDayState = jest.fn();
jest.mock('./useDietDay', () => ({ useDietDayView: () => mockDayState() as unknown }));
const mockPending: unknown[] = [];
jest.mock('../../../utils/pendingBlends.utils', () => ({ getPendingLogs: () => mockPending }));

import { renderHook, render, screen } from '@testing-library/react-native';
import { type FoodLogResponse, type LocalDate } from '@blendi/shared';

import { DietMarkSheet } from './DietMarkSheet';
import { useDiaryDietPlan } from './useDiaryDietPlan';
import type { DiaryRow } from '../../diary/diaryDay.utils';

const TODAY = '2026-12-16' as LocalDate;
const TOTALS = { calories: 500, protein: 30, carbs: 50, fat: 15 };

function orphanRow(): DiaryRow {
  return {
    kind: 'food',
    key: 'food:x',
    log: {
      id: 'l'.repeat(24),
      localDate: TODAY,
      mealSlot: 'lunch',
      source: 'diet_plan',
      status: 'eaten',
      items: [{ name: 'Almoço antigo', calories: 500, protein: 30, carbs: 50, fat: 15 }],
      totals: TOTALS,
      clientRequestId: '11111111-1111-4111-8111-111111111111',
      dietMealId: 'gone',
      dietOptionId: 'o-old',
      portionFraction: 1,
      createdAt: '2026-12-16T12:00:00.000Z',
      updatedAt: '2026-12-16T12:00:00.000Z',
    } as FoodLogResponse,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPending.length = 0;
  mockDayState.mockReturnValue({ status: 'ready', view: { meals: [] }, plan: null, refetch: jest.fn() });
});

describe('CP-N3.3 (revisão) — marcação órfã e deslizar no Diário', () => {
  it('opção trancada: o leitor de tela diz a opção uma vez só, com o aviso Pro', () => {
    const option = (id: string, label: 'a' | 'b', markable: boolean) => ({ id, label, totals: TOTALS, totalsSource: 'items' as const, markable });
    render(
      <DietMarkSheet
        visible
        view={{
          meal: {
            id: 'm1',
            name: 'Almoço',
            time: '12:30',
            mealSlot: 'lunch',
            inDayType: true,
            referenceOptionId: 'o1',
            lastEatenOptionId: null,
            tapOptionId: 'o1',
            options: [option('o1', 'a', true), option('o2', 'b', false)],
            mark: null,
          },
          tapOption: option('o1', 'a', true),
          mark: null,
          serverMark: null,
        }}
        localDate={TODAY}
        marker={mockMarker}
        onClose={jest.fn()}
        onDeviate={jest.fn()}
        onLockedOption={jest.fn()}
      />,
    );
    const locked = String(screen.getByTestId('diet-mark-sheet-option-b').props.accessibilityLabel);
    expect(locked).toContain('dietMark.optionLocked');
    expect(locked).not.toContain('dietMark.optionName');
    expect(locked).toContain('500');
    const free = String(screen.getByTestId('diet-mark-sheet-option-a').props.accessibilityLabel);
    expect(free).toContain('dietMark.optionName');
    expect(free).not.toContain('dietMark.optionLocked');
  });

  it('folha de marcação órfã: só "Desmarcar"', () => {
    // A linha órfã do Diário abre a folha (com a marcação, sem opções).
    const { result } = renderHook(() => useDiaryDietPlan(TODAY, TODAY));
    expect(result.current.dietRow(orphanRow())?.onPress).toBeDefined();
    render(
      <DietMarkSheet
        visible
        view={{
          meal: {
            id: 'gone',
            name: 'Almoço antigo',
            time: null,
            mealSlot: 'lunch',
            inDayType: true,
            referenceOptionId: 'o-old',
            lastEatenOptionId: null,
            tapOptionId: 'o-old',
            options: [],
            mark: null,
          },
          tapOption: null,
          mark: { phase: 'server', status: 'eaten', optionId: 'o-old', portionFraction: 1, totals: TOTALS, foodLogId: 'l'.repeat(24), pendingClientRequestId: null },
          serverMark: null,
        }}
        localDate={TODAY}
        marker={mockMarker}
        onClose={jest.fn()}
        onDeviate={jest.fn()}
        onLockedOption={jest.fn()}
      />,
    );
    expect(screen.getByTestId('diet-mark-sheet-unmark')).toBeTruthy();
    expect(screen.queryByTestId('diet-mark-sheet-skip')).toBeNull();
    expect(screen.queryByTestId('diet-mark-sheet-deviate')).toBeNull();
    expect(screen.queryByTestId('diet-mark-sheet-portion-0.5')).toBeNull();
  });

  it('auditoria: linha marcada do Diário — Desmarcar pelo marcador; rótulo sem o " · " visual', () => {
    const row = orphanRow();
    if (row.kind === 'food') row.log = { ...row.log, portionFraction: 0.5 };
    const { result } = renderHook(() => useDiaryDietPlan(TODAY, TODAY));
    const info = result.current.dietRow(row);
    expect(info?.badges[0]).toContain('dietMark.separator');
    expect(info?.a11y).toContain('dietMark.portion.half');
    expect(info?.a11y).not.toContain('dietMark.separator');
    expect(info?.busy).toBe(false);
    info?.onUnmark?.();
    expect(mockMarker.unmark).toHaveBeenCalledTimes(1);
    const [view, date] = mockMarker.unmark.mock.calls[0] as [{ meal: { id: string } }, string];
    expect(view.meal.id).toBe('gone');
    expect(date).toBe(TODAY);
  });

  it('auditoria: "Planejado" agrupado é um botão para o leitor de tela', () => {
    const meal = {
      meal: {
        id: 'm1',
        name: 'Almoço',
        time: '12:30',
        mealSlot: 'lunch' as const,
        inDayType: true,
        referenceOptionId: 'o1',
        lastEatenOptionId: null,
        tapOptionId: 'o1',
        options: [{ id: 'o1', label: 'a' as const, totals: TOTALS, totalsSource: 'items' as const, markable: true }],
        mark: null,
      },
      tapOption: { id: 'o1', label: 'a' as const, totals: TOTALS, totalsSource: 'items' as const, markable: true },
      mark: null,
      serverMark: null,
    };
    mockDayState.mockReturnValue({ status: 'ready', view: { meals: [meal] }, plan: null, refetch: jest.fn() });
    const { result } = renderHook(() => useDiaryDietPlan(TODAY, TODAY));
    render(<>{result.current.renderPlanned('lunch')}</>);
    const planned = screen.getByTestId('diary-planned-m1');
    expect(planned.props.accessibilityRole).toBe('button');
    expect(planned.props.accessibilityActions).toEqual([
      { name: 'activate', label: 'dietMark.actions.mark' },
      { name: 'more', label: 'dietMark.actions.more' },
    ]);
  });

  it('deslizar a marcação da fila: desmarca a refeição pelo marcador (fila e servidor)', () => {
    mockPending.push({ type: 'diet_meal', clientRequestId: 'abc', mealId: 'm1', localDate: TODAY });
    const { result } = renderHook(() => useDiaryDietPlan(TODAY, TODAY));
    result.current.unmarkPending('ABC');
    expect(mockMarker.unmark).toHaveBeenCalledTimes(1);
    const [view, date] = mockMarker.unmark.mock.calls[0] as [{ meal: { id: string } }, string];
    expect(view.meal.id).toBe('m1');
    expect(date).toBe(TODAY);
  });
});
