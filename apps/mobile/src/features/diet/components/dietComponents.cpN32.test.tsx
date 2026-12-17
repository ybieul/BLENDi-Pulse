// CP-N3.2 — Componentes base da dieta: UnitPicker mostra SÓ as unidades que dão
// conta (listResolvableUnits do shared); o total de cada item no
// DietItemsEditor é o de computeItemNutrients (a mesma conta da API) e
// acompanha a quantidade digitada; no modo "Total", kcal vazio mostra o
// calculado pelos macros (caloriesFromMacros).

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

import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import {
  FOOD_UNITS,
  caloriesFromMacros,
  computeItemNutrients,
  listResolvableUnits,
  type UserFoodResponse,
} from '@blendi/shared';

import type { DietDraftItem, DietDraftTotals, DietItemPatch } from '../model/dietDraft';
import { DietItemsEditor } from './DietItemsEditor';
import { UnitPicker } from './UnitPicker';

const STAMP = '2026-12-16T12:00:00.000Z';

/** Por 100 g, sem densidade: ml e a porção em ml NÃO dão conta. */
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
  servings: [
    { id: 'cup', label: '1 xícara', grams: 160, ml: null },
    { id: 'ladle', label: 'Concha', grams: null, ml: 100 },
  ],
  state: 'cooked',
  origin: 'label',
  aiSuggested: false,
  archivedAt: null,
  createdAt: STAMP,
  updatedAt: STAMP,
};

/** O que o t mockado escreve para o kcal da linha de totais (formatKcal = inteiro arredondado). */
function kcalText(kcal: number): string {
  return `diet.totals.kcal ${JSON.stringify({ value: String(Math.round(kcal)) })}`;
}

describe('CP-N3.2 — UnitPicker', () => {
  it('mostra só as unidades e porções que dão conta', () => {
    const { units, servings } = listResolvableUnits(RICE);
    render(<UnitPicker food={RICE} value={{ unit: 'g' }} onChange={jest.fn()} testID="up" />);

    for (const unit of FOOD_UNITS.filter(unit => unit !== 'serving')) {
      expect(screen.queryByTestId(`up-${unit}`) !== null).toBe(units.includes(unit));
    }
    expect(screen.getByTestId('up-g')).toBeTruthy();
    expect(screen.queryByTestId('up-ml')).toBeNull();
    expect(servings.map(serving => serving.id)).toEqual(['cup']);
    expect(screen.getByTestId('up-serving:cup')).toBeTruthy();
    expect(screen.queryByTestId('up-serving:ladle')).toBeNull();
  });

  it('marca a escolha atual e devolve a porção com o servingId', () => {
    const onChange = jest.fn();
    render(<UnitPicker food={RICE} value={{ unit: 'g' }} onChange={onChange} testID="up" />);
    expect(screen.getByTestId('up-g').props.accessibilityState).toMatchObject({ selected: true });
    fireEvent.press(screen.getByTestId('up-serving:cup'));
    expect(onChange).toHaveBeenCalledWith({ unit: 'serving', servingId: 'cup' });
  });

  it('alimento sem nenhuma unidade que dê conta: aviso', () => {
    render(<UnitPicker food={{ ...RICE, calories: Number.NaN }} value={null} onChange={jest.fn()} testID="up" />);
    expect(screen.getByTestId('up-empty')).toBeTruthy();
  });
});

function EditorHarness({ initialItems, initialMode = 'foods' }: { initialItems: DietDraftItem[]; initialMode?: 'foods' | 'total' }) {
  const [items, setItems] = useState(initialItems);
  const [mode, setMode] = useState(initialMode);
  const [totals, setTotals] = useState<DietDraftTotals | null>(null);
  const update = (itemId: string, patch: DietItemPatch) =>
    setItems(current => current.map(item => (item.id === itemId ? { ...item, ...patch } : item)));
  return (
    <DietItemsEditor
      mode={mode}
      onModeChange={setMode}
      items={items}
      foods={new Map([[RICE.id, RICE]])}
      onUpdateItem={update}
      onRemoveItem={itemId => setItems(current => current.filter(item => item.id !== itemId))}
      onAddFood={jest.fn()}
      maxItems={2}
      totals={totals}
      onTotalsChange={setTotals}
      accessoryId="test-accessory"
      testID="ed"
    />
  );
}

describe('CP-N3.2 — DietItemsEditor', () => {
  const item: DietDraftItem = { kind: 'food', id: 'i1', userFoodId: RICE.id, quantity: 100, unit: 'g' };

  it('total do item = computeItemNutrients, ao vivo com a quantidade e a unidade', () => {
    render(<EditorHarness initialItems={[item]} />);
    const first = computeItemNutrients(RICE, 100, 'g');
    if (!first.ok) throw new Error('o arroz em gramas deveria dar conta');
    expect(screen.getByTestId('ed-item-i1-total-kcal').props.children).toBe(kcalText(first.calories));

    fireEvent.changeText(screen.getByTestId('ed-item-i1-quantity'), '250');
    const typed = computeItemNutrients(RICE, 250, 'g');
    if (!typed.ok) throw new Error('250 g deveria dar conta');
    expect(screen.getByTestId('ed-item-i1-total-kcal').props.children).toBe(kcalText(typed.calories));

    fireEvent.changeText(screen.getByTestId('ed-item-i1-quantity'), '2');
    fireEvent.press(screen.getByTestId('ed-item-i1-unit-serving:cup'));
    const cup = computeItemNutrients(RICE, 2, 'serving', 'cup');
    if (!cup.ok) throw new Error('a porção em gramas deveria dar conta');
    expect(screen.getByTestId('ed-item-i1-total-kcal').props.children).toBe(kcalText(cup.calories));
  });

  it('item que não dá conta mostra o motivo, não um total', () => {
    render(<EditorHarness initialItems={[{ ...item, unit: 'ml' }]} />);
    expect(screen.queryByTestId('ed-item-i1-total')).toBeNull();
    expect(String(screen.getByTestId('ed-item-i1-reason').props.children)).toMatch(/^diet\.unresolved\./);
  });

  it('limite de itens: "+ Adicionar alimento" some e aparece o aviso', () => {
    render(<EditorHarness initialItems={[item, { ...item, id: 'i2' }]} />);
    expect(screen.queryByTestId('ed-add-food')).toBeNull();
    expect(screen.getByTestId('ed-limit')).toBeTruthy();
  });

  it('modo Total: kcal vazio mostra o calculado pelos macros; kcal que não bate avisa', () => {
    render(<EditorHarness initialItems={[]} initialMode="total" />);
    fireEvent.changeText(screen.getByTestId('ed-total-protein'), '30');
    fireEvent.changeText(screen.getByTestId('ed-total-carbs'), '40');
    fireEvent.changeText(screen.getByTestId('ed-total-fat'), '10');
    const expected = String(Math.round(caloriesFromMacros(30, 40, 10)));
    expect(screen.getByTestId('ed-kcal-calculated').props.children).toBe(
      `diet.items.kcalCalculated ${JSON.stringify({ kcal: expected })}`,
    );
    expect(screen.queryByTestId('ed-kcal-mismatch')).toBeNull();

    fireEvent.changeText(screen.getByTestId('ed-total-calories'), '900');
    expect(screen.queryByTestId('ed-kcal-calculated')).toBeNull();
    expect(screen.getByTestId('ed-kcal-mismatch')).toBeTruthy();
  });
});
