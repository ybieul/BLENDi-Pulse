// CP-N3.3 (Tarefa 0) — DietItemsEditor:
//   • T7: sem o alimento carregado, o rótulo da porção vem do `servingLabel`
//     da resposta; sem ele (ou com a porção trocada) → texto genérico;
//   • "Restaurar" no aviso de alimento arquivado chama onRestoreFood com o id
//     do alimento; sem o handler, o aviso fica sem botão; em andamento, o
//     botão fica desabilitado.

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
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../../../components/ui/NumericKeyboardAccessory', () => ({
  ...jest.requireActual<object>('../../../components/ui/NumericKeyboardAccessory'),
  NumericKeyboardAccessory: () => null,
}));

import { fireEvent, render, screen } from '@testing-library/react-native';
import type { UserFoodResponse } from '@blendi/shared';

import type { DietDraftItem } from '../model/dietDraft';
import { DietItemsEditor, type DietItemsEditorProps, type DietItemsEditorServerItem } from './DietItemsEditor';

const FOOD_ID = 'f'.repeat(24);
const ITEM: DietDraftItem = { kind: 'food', id: 'item-1', userFoodId: FOOD_ID, quantity: 1, unit: 'serving', servingId: 'cup' };

function serverItem(overrides: Partial<DietItemsEditorServerItem> = {}): DietItemsEditorServerItem {
  return {
    name: 'Arroz',
    quantity: 1,
    unit: 'serving',
    servingId: 'cup',
    servingLabel: '1 xícara',
    nutrients: { calories: 208, protein: 4.3, carbs: 44.8, fat: 0.5 },
    unresolved: null,
    archived: false,
    ...overrides,
  };
}

function renderEditor(props: Partial<DietItemsEditorProps> & { items?: DietDraftItem[] } = {}) {
  return render(
    <DietItemsEditor
      mode="foods"
      items={[ITEM]}
      foods={new Map<string, UserFoodResponse>()}
      serverItems={new Map([['item-1', serverItem()]])}
      onUpdateItem={jest.fn()}
      onRemoveItem={jest.fn()}
      onAddFood={jest.fn()}
      maxItems={10}
      totals={null}
      onTotalsChange={jest.fn()}
      accessoryId="acc"
      testID="ed"
      {...props}
    />,
  );
}

describe('CP-N3.3 — rótulo da porção pela resposta (T7)', () => {
  it('sem o alimento carregado, mostra o servingLabel do servidor (texto e leitor de tela)', () => {
    renderEditor();
    expect(screen.getByText('1 xícara')).toBeTruthy();
    expect(screen.queryByText('diet.common.servingGeneric')).toBeNull();
    expect(screen.getByTestId('ed-item-item-1-quantity').props.accessibilityLabel).toContain('1 xícara');
  });

  it('servingLabel null (porção apagada) → texto genérico', () => {
    renderEditor({ serverItems: new Map([['item-1', serverItem({ servingLabel: null })]]) });
    expect(screen.getByText('diet.common.servingGeneric')).toBeTruthy();
  });

  it('resposta antiga sem servingLabel → texto genérico', () => {
    const old = serverItem();
    delete old.servingLabel;
    renderEditor({ serverItems: new Map([['item-1', old]]) });
    expect(screen.getByText('diet.common.servingGeneric')).toBeTruthy();
  });

  it('porção trocada no rascunho → o rótulo do servidor não vale mais', () => {
    renderEditor({ items: [{ ...ITEM, servingId: 'ladle' }] });
    expect(screen.queryByText('1 xícara')).toBeNull();
    expect(screen.getByText('diet.common.servingGeneric')).toBeTruthy();
  });
});

describe('CP-N3.3 — "Restaurar" alimento arquivado', () => {
  const archived = new Map([['item-1', serverItem({ archived: true })]]);

  it('aviso com "Restaurar" → onRestoreFood(id do alimento)', () => {
    const onRestoreFood = jest.fn();
    renderEditor({ serverItems: archived, onRestoreFood });
    expect(screen.getByTestId('ed-item-item-1-archived')).toBeTruthy();
    const button = screen.getByTestId('ed-item-item-1-restore');
    expect(button.props.accessibilityLabel).toBe(`diet.items.restoreFoodA11y ${JSON.stringify({ name: 'Arroz' })}`);
    fireEvent.press(button);
    expect(onRestoreFood).toHaveBeenCalledWith(FOOD_ID);
  });

  it('sem onRestoreFood, só o aviso', () => {
    renderEditor({ serverItems: archived });
    expect(screen.getByTestId('ed-item-item-1-archived')).toBeTruthy();
    expect(screen.queryByTestId('ed-item-item-1-restore')).toBeNull();
  });

  it('restaurando: botão desabilitado (toque duplo não chama de novo)', () => {
    const onRestoreFood = jest.fn();
    renderEditor({ serverItems: archived, onRestoreFood, restoringFoodIds: new Set([FOOD_ID]) });
    const button = screen.getByTestId('ed-item-item-1-restore');
    expect(button.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true, busy: true }));
    fireEvent.press(button);
    expect(onRestoreFood).not.toHaveBeenCalled();
  });

  it('alimento ativo carregado: sem aviso nem botão', () => {
    const food = { id: FOOD_ID, name: 'Arroz', archivedAt: null, servings: [], base: 'per_100g' } as unknown as UserFoodResponse;
    renderEditor({ serverItems: archived, foods: new Map([[FOOD_ID, food]]), onRestoreFood: jest.fn() });
    expect(screen.queryByTestId('ed-item-item-1-archived')).toBeNull();
    expect(screen.queryByTestId('ed-item-item-1-restore')).toBeNull();
  });
});
