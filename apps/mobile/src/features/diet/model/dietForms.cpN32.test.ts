// CP-N3.2 — Modelos puros dos formulários do agente B: Meus alimentos
// (userFoodForm) e refeição salva (savedMealForm). Corpo aceito pelo schema
// do shared, mensagens próprias, PATCH só com o que mudou, ids locais fora.

jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../hooks/useDietFormat', () => ({ DIET_QUANTITY_DECIMALS: 2, DIET_MACRO_DECIMALS: 1 }));

import {
  buildUserFoodPatch,
  createSavedMealSchema,
  createUserFoodSchema,
  type SavedMealResponse,
  type UserFoodResponse,
} from '@blendi/shared';

import {
  buildSavedMealPatch,
  computeSavedMealLiveTotals,
  savedMealDraftFromResponse,
  savedMealDraftToInput,
  validateSavedMealDraft,
} from './savedMealForm';
import {
  editableFromInput,
  emptyUserFoodForm,
  readUserFoodForm,
  userFoodErrorsFromIssues,
  userFoodFormFromResponse,
} from './userFoodForm';

const STAMP = '2026-12-16T12:00:00.000Z';
const FOOD: UserFoodResponse = {
  id: 'a'.repeat(24),
  name: 'Pão',
  brand: null,
  base: 'per_100g',
  calories: 250,
  protein: 8,
  carbs: 50,
  fat: 3,
  unitWeightGrams: 50,
  densityGPerMl: null,
  servings: [{ id: 's1', label: 'Fatia', grams: 25, ml: null }],
  state: null,
  origin: 'manual',
  aiSuggested: false,
  archivedAt: null,
  createdAt: STAMP,
  updatedAt: STAMP,
};
const format = (value: number) => String(value);

describe('CP-N3.2 — userFoodForm', () => {
  it('ida e volta: resposta → formulário → corpo válido e sem PATCH', () => {
    const reading = readUserFoodForm(userFoodFormFromResponse(FOOD, format));
    expect(reading.errors).toEqual({});
    expect(createUserFoodSchema.safeParse(reading.input).success).toBe(true);
    expect(buildUserFoodPatch(FOOD, editableFromInput(reading.input))).toBeNull();
  });

  it('porção em ml num alimento por 100 g sem densidade: mensagem própria na porção', () => {
    const form = { ...emptyUserFoodForm(), name: 'Arroz', calories: '130' };
    form.servings = [{ id: 'x1', label: 'Concha', amount: '100', measure: 'ml' }];
    expect(readUserFoodForm(form).errors['servings.0']).toBe('userFoods.form.servingUnresolvable');
  });

  it('macros acima da base (per_100g): mensagem própria; kcal digitado divergente avisa', () => {
    const form = { ...emptyUserFoodForm(), name: 'X', calories: '100', protein: '60', carbs: '60' };
    const reading = readUserFoodForm(form);
    expect(reading.errors.protein).toBe('userFoods.form.macroSumTooHigh');
    expect(reading.macroMismatch).toBe(true);
  });

  it('kcal e macros vazios: "informe as calorias ou os macros"', () => {
    expect(readUserFoodForm({ ...emptyUserFoodForm(), name: 'Água' }).errors.calories).toBe('userFoods.form.caloriesRequired');
  });

  it('errors[] do servidor ("servings.0.grams") caem no campo da porção', () => {
    expect(userFoodErrorsFromIssues([{ path: 'servings.0.grams', message: 'm' }, { path: 'name', message: 'n' }])).toEqual({
      'servings.0.amount': 'm',
      name: 'n',
    });
  });
});

const MEAL: SavedMealResponse = {
  id: 'c'.repeat(24),
  name: 'Lanche',
  mealSlot: null,
  items: [
    {
      kind: 'food',
      id: null,
      userFoodId: FOOD.id,
      quantity: 2,
      unit: 'serving',
      servingId: 's1',
      food: { name: 'Pão', brand: null, base: 'per_100g', archived: false },
      nutrients: { calories: 125, protein: 4, carbs: 25, fat: 1.5 },
      resolvedGrams: 50,
      resolvedMl: null,
      unresolved: null,
    },
    { kind: 'total', id: null, name: 'Café', calories: 5, protein: 0, carbs: 1, fat: 0, unresolved: null },
  ],
  totals: { calories: 130, protein: 4, carbs: 26, fat: 1.5 },
  unresolvedCount: 0,
  hasArchivedFood: false,
  createdAt: STAMP,
  updatedAt: STAMP,
};

describe('CP-N3.2 — savedMealForm', () => {
  it('ida e volta sem mudança: corpo válido, sem ids locais e sem PATCH', () => {
    const { draft } = savedMealDraftFromResponse(MEAL);
    const input = savedMealDraftToInput(draft);
    expect(createSavedMealSchema.safeParse(input).success).toBe(true);
    expect(JSON.stringify(input)).not.toContain(draft.items[0].id);
    expect(buildSavedMealPatch(MEAL, input)).toBeNull();
  });

  it('item não mexido usa o total do servidor; mexido sem alimento bloqueia', () => {
    const { draft, serverItems } = savedMealDraftFromResponse(MEAL);
    const live = computeSavedMealLiveTotals(draft.items, new Map(), serverItems);
    expect(live.totals?.calories).toBe(MEAL.totals.calories);
    expect(live.blockingItemIds.size).toBe(0);

    const touched = draft.items.map(item => (item.kind === 'food' ? { ...item, quantity: 3 } : item));
    expect(computeSavedMealLiveTotals(touched, new Map(), serverItems).blockingItemIds.has(draft.items[0].id)).toBe(true);
  });

  it('quantidade 0: mensagem própria no item; mealSlot null → PATCH apaga', () => {
    const { draft } = savedMealDraftFromResponse({ ...MEAL, mealSlot: 'lunch' });
    const zero = { ...draft, items: draft.items.map(item => (item.kind === 'food' ? { ...item, quantity: 0 } : item)) };
    expect(validateSavedMealDraft(zero).itemErrors[draft.items[0].id]).toBe('diet.errors.quantityPositive');
    const patch = buildSavedMealPatch({ ...MEAL, mealSlot: 'lunch' }, savedMealDraftToInput({ ...draft, mealSlot: null }));
    expect(patch).toEqual({ mealSlot: null });
  });
});
