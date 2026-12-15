// CP-N2.1 — Edição: blend só refeição e porção; manual valida como o
// servidor, manda só o que mudou e avisa (sem bloquear) kcal × macros.
import type { FoodLogResponse, LocalDate } from '@blendi/shared';

import {
  buildBlendPatch,
  buildManualPatch,
  canEditItems,
  currentBlendPortion,
  initialManualForm,
  toFieldText,
} from './diaryEdit.utils';

function log(overrides: Partial<FoodLogResponse>): FoodLogResponse {
  return {
    id: 'f1',
    localDate: '2026-12-11',
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ id: 'i1', name: 'Arroz', calories: 200, protein: 4, carbs: 44, fat: 0.4, quantity: 150, unit: 'g' }],
    totals: { calories: 200, protein: 4, carbs: 44, fat: 0.4 },
    clientRequestId: '11111111-1111-4111-8111-111111111111',
    blendLogId: null,
    macroMismatch: false,
    createdAt: '2026-12-11T15:00:00.000Z',
    updatedAt: '2026-12-11T15:00:00.000Z',
    ...overrides,
  } as FoodLogResponse;
}

const BLEND = log({
  source: 'blend',
  blendLogId: 'b1',
  items: [{ id: 'i1', name: 'Verde', calories: 145, protein: 10, carbs: 15, fat: 5, quantity: 0.5, unit: 'serving' }],
});

describe('blend: só refeição e porção', () => {
  it('lê a porção atual do item (serving) e manda só o que mudou', () => {
    expect(currentBlendPortion(BLEND)).toBe(0.5);
    expect(buildBlendPatch(BLEND, { mealSlot: 'lunch', portionFraction: 0.5 })).toBeNull();
    expect(buildBlendPatch(BLEND, { mealSlot: 'dinner', portionFraction: 0.5 })).toEqual({ mealSlot: 'dinner' });
    expect(buildBlendPatch(BLEND, { mealSlot: 'lunch', portionFraction: 1 })).toEqual({ portionFraction: 1 });
    const patch = buildBlendPatch(BLEND, { mealSlot: 'dinner', portionFraction: 0.75 })!;
    expect(Object.keys(patch).sort()).toEqual(['mealSlot', 'portionFraction']);
  });

  it.each([
    [0.25, 0.25],
    [0.5, 0.5],
    [0.75, 0.75],
    [1, 1],
    // Registros gravados com a fração arredondada a 1 casa.
    [0.3, 0.25],
    [0.8, 0.75],
  ])('quantity %s → porção %s, e dá para voltar para a receita toda', (quantity, portion) => {
    const blend = log({ ...BLEND, items: [{ ...BLEND.items[0], quantity }] });
    expect(currentBlendPortion(blend)).toBe(portion);
    expect(buildBlendPatch(blend, { mealSlot: 'lunch', portionFraction: portion as 1 })).toBeNull();
    expect(buildBlendPatch(blend, { mealSlot: 'lunch', portionFraction: 1 })).toEqual(
      portion === 1 ? null : { portionFraction: 1 },
    );
  });

  it('itens de blend nunca são editáveis aqui', () => {
    expect(canEditItems(BLEND)).toBe(false);
  });
});

describe('manual', () => {
  it('campos começam com o valor do registro (vírgula no pt-BR, sem milhar)', () => {
    const form = initialManualForm(log({ items: [{ id: 'i', name: 'X', calories: 1234.5, protein: 4, carbs: 0, fat: 0.4 }] as never }), ',');
    expect(form.calories).toBe('1234,5');
    expect(form.fat).toBe('0,4');
    expect(toFieldText(80, '.')).toBe('80');
  });

  it('nada mudou → sem PATCH', () => {
    const current = log({});
    expect(buildManualPatch(current, initialManualForm(current, ','))).toEqual({ ok: true, input: null, mismatch: false });
  });

  it('valores novos: items inteiro, mantendo quantidade e unidade', () => {
    const current = log({});
    const form = { ...initialManualForm(current, ','), calories: '210', protein: '4,5' };
    const result = buildManualPatch(current, form);
    expect(result).toMatchObject({
      ok: true,
      input: { items: [{ name: 'Arroz', calories: 210, protein: 4.5, carbs: 44, fat: 0.4, quantity: 150, unit: 'g' }] },
    });
  });

  it('número inválido e nome vazio → erros por campo, sem PATCH', () => {
    const current = log({});
    const result = buildManualPatch(current, { ...initialManualForm(current, '.'), name: '  ', calories: '99999', fat: 'abc' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.name).toEqual({ key: 'errors.validation.required' });
    expect(result.errors.calories).toEqual({ key: 'diary.edit.invalidNumber', min: 0, max: 5000 });
    expect(result.errors.fat).toBeDefined();
  });

  it('kcal × macros fora: avisa e salva mesmo assim', () => {
    const current = log({});
    const result = buildManualPatch(current, { ...initialManualForm(current, '.'), calories: '900' });
    expect(result).toMatchObject({ ok: true, mismatch: true });
    expect(result.ok && result.input?.items?.[0]?.calories).toBe(900);
  });

  it('CP-N2.2: só calorias (macros em zero) não avisa', () => {
    const current = log({});
    const form = { ...initialManualForm(current, '.'), calories: '900', protein: '0', carbs: '0', fat: '0' };
    expect(buildManualPatch(current, form)).toMatchObject({ ok: true, mismatch: false });
    expect(buildManualPatch(current, { ...form, fat: '1' })).toMatchObject({ ok: true, mismatch: true });
  });

  it('refeição e dia mudam sem tocar nos itens', () => {
    const current = log({});
    const result = buildManualPatch(current, {
      ...initialManualForm(current, '.'),
      mealSlot: 'dinner',
      localDate: '2026-12-10' as LocalDate,
    });
    expect(result).toEqual({ ok: true, input: { mealSlot: 'dinner', localDate: '2026-12-10' }, mismatch: false });
  });

  it('vários itens: só refeição e dia', () => {
    const current = log({
      items: [
        { id: 'a', name: 'A', calories: 1, protein: 0, carbs: 0, fat: 0 },
        { id: 'b', name: 'B', calories: 1, protein: 0, carbs: 0, fat: 0 },
      ] as never,
    });
    expect(canEditItems(current)).toBe(false);
    const result = buildManualPatch(current, { ...initialManualForm(current, '.'), calories: '999', mealSlot: 'other' });
    expect(result).toEqual({ ok: true, input: { mealSlot: 'other' }, mismatch: false });
  });
});
