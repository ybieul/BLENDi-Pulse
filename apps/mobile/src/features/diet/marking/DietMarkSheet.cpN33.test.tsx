// CP-N3.3 — Folha de SEGURAR uma refeição da dieta (DietMarkSheet):
//   • porções ¼ ½ ¾ Inteira da opção atual;
//   • trocar opção: no grátis, B/C com cadeado abrem o paywall pro_feature
//     (onLockedOption) e não marcam; a liberada marca;
//   • Pulei, Comi algo diferente (navega por onDeviate) e Desmarcar;
//   • toda ação roda DEPOIS de a folha fechar (M11);
//   • leitor de tela: rótulos das porções e das opções (com "Pro" na trancada)
//     e o estado "selecionado".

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

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DIET_DEFAULT_DAY_TYPE_ID, DIET_PORTION_FRACTIONS, type DietDayResponse, type LocalDate } from '@blendi/shared';

import { SHEET_CLOSE_MS } from '../../../utils/sheetTiming';
import { buildDietDayView, type DietDayMealView } from './dietDayView';
import { DietMarkSheet } from './DietMarkSheet';
import type { DietMealMarker } from './useDietMealMarker';

const TODAY = '2026-12-16' as LocalDate;
const TOTALS = { calories: 500, protein: 30, carbs: 50, fat: 15 };
const MARK = {
  foodLogId: 'l'.repeat(24),
  status: 'eaten' as const,
  optionId: 'o1',
  portionFraction: 0.5,
  totals: { calories: 250, protein: 15, carbs: 25, fat: 7.5 },
  mealSlot: 'lunch' as const,
  clientRequestId: '11111111-1111-4111-8111-111111111111',
  updatedAt: '2026-12-16T12:00:00.000Z',
};

function mealView(options: { isPro?: boolean; mark?: DietDayResponse['meals'][number]['mark'] } = {}): DietDayMealView {
  const isPro = options.isPro ?? false;
  const day: DietDayResponse = {
    localDate: TODAY,
    dietPlan: { id: 'd'.repeat(24), version: 1, revision: 1, activeFrom: TODAY, activeTo: null, status: 'active' },
    dayTypeId: DIET_DEFAULT_DAY_TYPE_ID,
    isPro,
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
        options: [
          { id: 'o1', label: 'a', totals: TOTALS, totalsSource: 'totals', markable: true },
          { id: 'o2', label: 'b', totals: { ...TOTALS, calories: 600 }, totalsSource: 'totals', markable: isPro },
        ],
        mark: options.mark ?? null,
      },
    ],
    unmatchedMarks: [],
  };
  const view = buildDietDayView({ day, source: 'server', pending: [], sending: new Map() }).meals[0];
  if (!view) throw new Error('sem refeição');
  return view;
}

const marker: jest.Mocked<DietMealMarker> = {
  tap: jest.fn(),
  markEaten: jest.fn(),
  markSkipped: jest.fn(),
  markDeviated: jest.fn(),
  unmark: jest.fn(),
};
const onClose = jest.fn();
const onDeviate = jest.fn();
const onLockedOption = jest.fn();

function renderSheet(view: DietDayMealView) {
  return render(
    <DietMarkSheet
      visible
      view={view}
      localDate={TODAY}
      marker={marker}
      onClose={onClose}
      onDeviate={onDeviate}
      onLockedOption={onLockedOption}
    />,
  );
}

const afterSheetCloses = () => act(() => new Promise<void>(done => setTimeout(done, SHEET_CLOSE_MS + 50)));

beforeEach(() => jest.clearAllMocks());

describe('CP-N3.3 — folha da marcação (DietMarkSheet)', () => {
  it('porções ¼ ½ ¾ Inteira com rótulo falado; tocar fecha e SÓ DEPOIS marca a porção da opção do toque', async () => {
    const view = mealView();
    renderSheet(view);
    for (const fraction of DIET_PORTION_FRACTIONS) {
      expect(screen.getByTestId(`diet-mark-sheet-portion-${fraction}`)).toBeTruthy();
    }
    const half = screen.getByTestId('diet-mark-sheet-portion-0.5');
    expect(half.props.accessibilityLabel).toBe('dietMark.portion.halfA11y');
    expect(half.props.accessibilityRole).toBe('button');
    fireEvent.press(half);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(marker.markEaten).not.toHaveBeenCalled();
    await afterSheetCloses();
    expect(marker.markEaten).toHaveBeenCalledWith(view, TODAY, 'o1', 0.5);
  });

  it('grátis: B com cadeado e "Pro" no rótulo; tocar abre o paywall (depois de fechar) e não marca', async () => {
    renderSheet(mealView({ isPro: false }));
    // CP-R9 — o cadeado é AppIcon (oculto do leitor; o rótulo do botão já diz "Pro").
    expect(screen.getByTestId('diet-mark-sheet-option-b-lock', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('diet-mark-sheet-option-a-lock', { includeHiddenElements: true })).toBeNull();
    const optionB = screen.getByTestId('diet-mark-sheet-option-b');
    expect(String(optionB.props.accessibilityLabel)).toContain('dietMark.optionLocked');
    fireEvent.press(optionB);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onLockedOption).not.toHaveBeenCalled();
    await afterSheetCloses();
    expect(onLockedOption).toHaveBeenCalledTimes(1);
    expect(marker.markEaten).not.toHaveBeenCalled();
  });

  it('Pro: trocar para B marca B inteira', async () => {
    const view = mealView({ isPro: true });
    renderSheet(view);
    expect(screen.queryByTestId('diet-mark-sheet-option-b-lock', { includeHiddenElements: true })).toBeNull();
    fireEvent.press(screen.getByTestId('diet-mark-sheet-option-b'));
    await afterSheetCloses();
    expect(marker.markEaten).toHaveBeenCalledWith(view, TODAY, 'o2', 1);
    expect(onLockedOption).not.toHaveBeenCalled();
  });

  it('Pulei marca pulado; Comi algo diferente leva à tela (onDeviate) — os dois depois de fechar', async () => {
    const view = mealView();
    const { rerender } = renderSheet(view);
    fireEvent.press(screen.getByTestId('diet-mark-sheet-skip'));
    await afterSheetCloses();
    expect(marker.markSkipped).toHaveBeenCalledWith(view, TODAY);

    rerender(
      <DietMarkSheet visible view={view} localDate={TODAY} marker={marker} onClose={onClose} onDeviate={onDeviate} onLockedOption={onLockedOption} />,
    );
    fireEvent.press(screen.getByTestId('diet-mark-sheet-deviate'));
    expect(onDeviate).not.toHaveBeenCalled();
    await afterSheetCloses();
    expect(onDeviate).toHaveBeenCalledWith(view, TODAY);
  });

  it('pendente: sem "Desmarcar"; marcada: estado, porção marcada selecionada e "Desmarcar" acessível', async () => {
    const { unmount } = renderSheet(mealView());
    expect(screen.queryByTestId('diet-mark-sheet-unmark')).toBeNull();
    expect(screen.queryByTestId('diet-mark-sheet-state')).toBeNull();
    unmount();

    const marked = mealView({ mark: MARK });
    renderSheet(marked);
    expect(screen.getByTestId('diet-mark-sheet-state')).toBeTruthy();
    expect(screen.getByTestId('diet-mark-sheet-portion-0.5').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    expect(screen.getByTestId('diet-mark-sheet-portion-1').props.accessibilityState).toEqual(expect.objectContaining({ selected: false }));
    expect(screen.getByTestId('diet-mark-sheet-option-a').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    const unmark = screen.getByTestId('diet-mark-sheet-unmark');
    expect(unmark.props.accessibilityLabel).toBe('dietMark.actions.unmark');
    expect(unmark.props.accessibilityRole).toBe('button');
    fireEvent.press(unmark);
    await afterSheetCloses();
    expect(marker.unmark).toHaveBeenCalledWith(marked, TODAY);
  });

  it('título é o nome da refeição e as opções falam a kcal', () => {
    renderSheet(mealView({ isPro: true }));
    expect(screen.getByText('Almoço')).toBeTruthy();
    expect(String(screen.getByTestId('diet-mark-sheet-option-b').props.accessibilityLabel)).toContain('600');
  });
});
