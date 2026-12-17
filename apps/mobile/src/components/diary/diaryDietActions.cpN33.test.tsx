// CP-N3.3 (auditoria) — Linha marcada da dieta no Diário (Tarefa 9, como no
// card "Hoje"): o leitor de tela tem "Mais opções" (o toque) e "Desmarcar",
// sem ação repetida; na fila, o próprio "Apagar" desmarca e se chama assim.

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => lightColors };
});
jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
    locale: 'pt-BR',
  }),
}));
jest.mock('../../locales/i18n', () => ({ __esModule: true, default: { language: 'pt-BR', t: (key: string) => key } }));
jest.mock('../../config/storage', () => ({
  createAppStorage: () => ({ getString: () => undefined, set: () => undefined, delete: () => undefined }),
}));
jest.mock('expo-crypto', () => ({ getRandomBytes: (count: number) => new Uint8Array(count) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../../config/api', () => ({ api: {} }));

import { fireEvent, render, screen } from '@testing-library/react-native';
import type { FoodLogResponse, LocalDate } from '@blendi/shared';

import type { DiaryRow } from '../../features/diary/diaryDay.utils';
import type { PendingDietMealLog } from '../../utils/pendingBlends.utils';
import { DiaryMealsSection, type DiaryDietRowInfo } from './DiaryMealsSection';

const DAY = '2026-12-16' as LocalDate;
const TOTALS = { calories: 500, protein: 30, carbs: 50, fat: 15 };

const serverRow: DiaryRow = {
  kind: 'food',
  key: 'food:l',
  log: {
    id: 'l'.repeat(24),
    localDate: DAY,
    mealSlot: 'lunch',
    source: 'diet_plan',
    status: 'eaten',
    items: [{ name: 'Almoço', ...TOTALS }],
    totals: TOTALS,
    clientRequestId: '11111111-1111-4111-8111-111111111111',
    dietMealId: 'm1',
    dietOptionId: 'o1',
    portionFraction: 1,
    createdAt: '2026-12-16T12:00:00.000Z',
    updatedAt: '2026-12-16T12:00:00.000Z',
  } as FoodLogResponse,
};

const pending: PendingDietMealLog = {
  type: 'diet_meal',
  localId: 'p',
  clientRequestId: 'p',
  localDate: DAY,
  queuedAt: '2026-12-16T12:01:00.000Z',
  attemptCount: 0,
  mealId: 'm2',
  mealSlot: 'lunch',
  body: { localDate: DAY, status: 'eaten', optionId: 'o1', portionFraction: 1, clientRequestId: 'p', clientMarkedAt: '2026-12-16T12:01:00.000Z' },
  preview: { name: 'Lanche', totals: TOTALS, status: 'eaten', optionId: 'o1', portionFraction: 1 },
};
const pendingRow: DiaryRow = { kind: 'pending', key: 'queue:p', pending, totals: TOTALS };

function renderSection(rows: DiaryRow[]) {
  const info: DiaryDietRowInfo = { badges: ['Opção A'], a11y: 'Opção A', onPress: jest.fn(), onUnmark: jest.fn(), busy: false };
  const onDeletePending = jest.fn();
  render(
    <DiaryMealsSection
      groups={[{ mealSlot: 'lunch', rows }]}
      onAdd={jest.fn()}
      onEdit={jest.fn()}
      onDeleteFood={jest.fn()}
      onDeletePending={onDeletePending}
      onEditPending={jest.fn()}
      dietRow={() => info}
    />,
  );
  return { info, onDeletePending };
}

describe('CP-N3.3 (auditoria) — linha marcada da dieta no Diário', () => {
  it('servidor: "Mais opções" (toque) e "Desmarcar", sem ação repetida', () => {
    const { info } = renderSection([serverRow]);
    const row = screen.getByTestId('diary-row-food:l');
    expect(row.props.accessibilityActions).toEqual([
      { name: 'activate', label: 'dietMark.actions.more' },
      { name: 'unmark', label: 'dietMark.actions.unmark' },
    ]);
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityState).toEqual({ busy: false, checked: true });
    fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'unmark' } });
    expect(info.onUnmark).toHaveBeenCalledTimes(1);
    fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(info.onPress).toHaveBeenCalledTimes(1);
  });

  it('fila: o "Apagar" (que já desmarca) vira "Desmarcar" — uma ação só', () => {
    const { info, onDeletePending } = renderSection([pendingRow]);
    const row = screen.getByTestId('diary-row-queue:p');
    const actions = row.props.accessibilityActions as Array<{ name: string; label: string }>;
    expect(actions.filter(action => action.label === 'dietMark.actions.unmark')).toHaveLength(1);
    expect(actions.map(action => action.name)).toEqual(['activate', 'edit', 'delete']);
    fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    expect(onDeletePending).toHaveBeenCalledWith('p', 'diet_meal');
    expect(info.onUnmark).not.toHaveBeenCalled();
  });
});
