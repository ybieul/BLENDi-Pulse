// CP-N1.2 — Blend no diário: campos novos do POST /blend-logs (opcionais),
// porções, refeição pela hora local e teto de registros por dia.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BLEND_PORTION_FRACTIONS,
  MEAL_SLOTS,
  isBlendPortionFraction,
  mealSlotForLocalHour,
  type MealSlot,
} from '../calorieCounter';
import { createBlendLogSchema } from './blendLog';
import { DAILY_FOOD_LOG_MAX, NUTRIENT_LIMITS } from './nutrition';

const OLD_BUILD = {
  recipeName: 'Shake de morango',
  protein: 30,
  carbs: 40,
  fat: 10,
  calories: 370,
  blendiModel: 'ProPlus',
  durationSeconds: 60,
};
const UUID_UPPER = '3F1C2A4B-5D6E-4F70-8A9B-0C1D2E3F4A5B';

function fieldsOf(result: { success: boolean; error?: { issues: Array<{ path: Array<string | number> }> } }) {
  return result.success ? [] : (result.error?.issues ?? []).map(issue => issue.path.join('.'));
}

describe('CP-N1.2 — mealSlotForLocalHour', () => {
  const EXPECTED: Record<number, MealSlot> = {
    0: 'supper', 1: 'supper', 2: 'supper', 3: 'supper', 4: 'supper',
    5: 'breakfast', 6: 'breakfast', 7: 'breakfast', 8: 'breakfast', 9: 'breakfast',
    10: 'morning_snack', 11: 'morning_snack',
    12: 'lunch', 13: 'lunch', 14: 'lunch',
    15: 'afternoon_snack', 16: 'afternoon_snack', 17: 'afternoon_snack',
    18: 'dinner', 19: 'dinner', 20: 'dinner',
    21: 'supper', 22: 'supper', 23: 'supper',
  };

  for (let hour = 0; hour < 24; hour += 1) {
    it(`${String(hour).padStart(2, '0')}h → ${EXPECTED[hour]}`, () => {
      assert.equal(mealSlotForLocalHour(hour), EXPECTED[hour]);
    });
  }

  it('as 24 horas caem em refeições da lista e nunca em "other"', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const slot = mealSlotForLocalHour(hour);
      assert.ok(MEAL_SLOTS.includes(slot));
      assert.notEqual(slot, 'other');
    }
  });

  it('hora fora de 0–23 ou não inteira lança RangeError', () => {
    for (const bad of [-1, 24, 7.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => mealSlotForLocalHour(bad), RangeError, String(bad));
    }
  });
});

describe('CP-N1.2 — porções e teto do dia', () => {
  it('porções fechadas: 1/4, 1/2, 3/4 e inteira', () => {
    assert.deepEqual([...BLEND_PORTION_FRACTIONS], [0.25, 0.5, 0.75, 1]);
    assert.equal(isBlendPortionFraction(0.5), true);
    assert.equal(isBlendPortionFraction(0.3), false);
    assert.equal(isBlendPortionFraction('1'), false);
  });

  it('DAILY_FOOD_LOG_MAX = 100 (blends e manuais juntos)', () => {
    assert.equal(DAILY_FOOD_LOG_MAX, 100);
    assert.equal(NUTRIENT_LIMITS.logsPerDayMax, DAILY_FOOD_LOG_MAX);
  });
});

describe('CP-N1.2 — createBlendLogSchema', () => {
  it('build antigo (sem os campos novos) continua válido e sem os campos na saída', () => {
    const parsed = createBlendLogSchema.parse(OLD_BUILD);
    assert.equal(parsed.clientRequestId, undefined);
    assert.equal(parsed.localDate, undefined);
    assert.equal(parsed.portionFraction, undefined);
    assert.equal(parsed.mealSlot, undefined);
  });

  it('CP-N1.2a: mealSlot aceita cada refeição da lista e recusa o resto', () => {
    for (const mealSlot of MEAL_SLOTS) {
      assert.equal(createBlendLogSchema.parse({ ...OLD_BUILD, mealSlot }).mealSlot, mealSlot);
    }
    for (const bad of ['brunch', 'Breakfast', '', 1, null]) {
      assert.deepEqual(fieldsOf(createBlendLogSchema.safeParse({ ...OLD_BUILD, mealSlot: bad })), ['mealSlot'], String(bad));
    }
  });

  it('build novo: clientRequestId em minúsculas, localDate e porção', () => {
    const parsed = createBlendLogSchema.parse({
      ...OLD_BUILD,
      clientRequestId: UUID_UPPER,
      localDate: '2026-12-08',
      portionFraction: 0.5,
    });
    assert.equal(parsed.clientRequestId, UUID_UPPER.toLowerCase());
    assert.equal(parsed.localDate, '2026-12-08');
    assert.equal(parsed.portionFraction, 0.5);
  });

  it('recusa clientRequestId que não é UUID, data inexistente e porção fora da lista', () => {
    assert.deepEqual(fieldsOf(createBlendLogSchema.safeParse({ ...OLD_BUILD, clientRequestId: 'app-123' })), ['clientRequestId']);
    assert.deepEqual(fieldsOf(createBlendLogSchema.safeParse({ ...OLD_BUILD, localDate: '2026-02-31' })), ['localDate']);
    assert.deepEqual(fieldsOf(createBlendLogSchema.safeParse({ ...OLD_BUILD, localDate: '2026-12-08T10:00:00Z' })), ['localDate']);
    assert.deepEqual(fieldsOf(createBlendLogSchema.safeParse({ ...OLD_BUILD, portionFraction: 0.3 })), ['portionFraction']);
    assert.deepEqual(fieldsOf(createBlendLogSchema.safeParse({ ...OLD_BUILD, portionFraction: '1' })), ['portionFraction']);
  });

  it('kcal e macros com o mesmo teto do item do FoodLog (senão a gravação dupla falharia)', () => {
    const atLimit = {
      ...OLD_BUILD,
      calories: NUTRIENT_LIMITS.itemCaloriesMax,
      protein: NUTRIENT_LIMITS.itemMacroGramsMax,
      carbs: NUTRIENT_LIMITS.itemMacroGramsMax,
      fat: NUTRIENT_LIMITS.itemMacroGramsMax,
    };
    assert.equal(createBlendLogSchema.safeParse(atLimit).success, true);
    for (const field of ['calories', 'protein', 'carbs', 'fat'] as const) {
      const over = { ...atLimit, [field]: atLimit[field] + 1 };
      assert.deepEqual(fieldsOf(createBlendLogSchema.safeParse(over)), [field]);
    }
  });
});

describe('CP-N1.4b — completedAt (hora do fim do blend)', () => {
  it('opcional: build antigo segue válido sem o campo', () => {
    assert.equal(createBlendLogSchema.parse(OLD_BUILD).completedAt, undefined);
  });

  it('aceita ISO 8601 com fuso (Z ou ±hh:mm)', () => {
    for (const completedAt of ['2026-12-07T23:00:00.000Z', '2026-12-07T23:00:00-03:00', '2026-12-07T23:00:00+13:00']) {
      assert.equal(createBlendLogSchema.parse({ ...OLD_BUILD, completedAt }).completedAt, completedAt);
    }
  });

  it('recusa sem fuso, só data, texto e número (campo completedAt, chave de i18n)', () => {
    for (const completedAt of ['2026-12-07T23:00:00', '2026-12-07', 'ontem', 1733612400000]) {
      const result = createBlendLogSchema.safeParse({ ...OLD_BUILD, completedAt });
      assert.deepEqual(fieldsOf(result), ['completedAt'], String(completedAt));
      if (!result.success) assert.equal(result.error.issues[0]?.message, 'errors.validation.invalid_option');
    }
  });
});
