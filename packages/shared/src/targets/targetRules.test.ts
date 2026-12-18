// CP-N3.4 — Regras PURAS das metas (tabela): piso, menor de idade, limite de
// perda semanal, metas parciais e a meta que vale num dia
// (resolveTargetsForDay). Os esperados são LITERAIS conferidos à mão (não
// recalculados com as constantes): pegam regressão se uma regra mudar.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  ageOnLocalDate,
  calorieFloorFor,
  caloriesFromMacroTargets,
  completePartialTargets,
  exceedsWeeklyLossLimit,
  floorConfirmationNeeded,
  isBelowFloor,
  isBelowFloorKcal,
  isDeficitTarget,
  isMinor,
  isRealBirthDate,
  isWithinTargetCaps,
  maxDailyDeficitKcal,
  parseLocalDate,
  resolveTargetsForDay,
  sexForFloor,
  targetDayTypeFor,
  type DietForTargets,
  type ResolveTargetsInput,
} from '../index';

const TODAY = parseLocalDate('2026-12-17');
/** Segunda-feira (dia da semana ISO 1). */
const MONDAY = parseLocalDate('2026-12-14');
/** Terça-feira (2). */
const TUESDAY = parseLocalDate('2026-12-15');

describe('CP-N3.4 — piso de calorias', () => {
  it('calorieFloorFor: feminino 1200; masculino, não informado e outro valor 1500', () => {
    const rows: Array<[string | null | undefined, number]> = [
      ['female', 1200],
      ['male', 1500],
      [null, 1500],
      [undefined, 1500],
      ['other', 1500],
      ['', 1500],
    ];
    for (const [sex, expected] of rows) assert.equal(calorieFloorFor(sex), expected, String(sex));
  });

  it('sexForFloor: só o sexo informado de verdade (o "male" da criação de conta é placeholder)', () => {
    assert.equal(sexForFloor({ biologicalSex: 'female', hasRealBodyProfile: true }), 'female');
    assert.equal(sexForFloor({ biologicalSex: 'male', hasRealBodyProfile: true }), 'male');
    assert.equal(sexForFloor({ biologicalSex: 'male', hasRealBodyProfile: false }), null);
    assert.equal(sexForFloor({ biologicalSex: 'female' }), null);
    assert.equal(sexForFloor({ biologicalSex: 'female', hasRealBodyProfile: null }), null);
    assert.equal(sexForFloor({ hasRealBodyProfile: true }), null);
    // Placeholder → piso de "não informado".
    assert.equal(calorieFloorFor(sexForFloor({ biologicalSex: 'male', hasRealBodyProfile: false })), 1500);
  });

  it('isBelowFloor / isBelowFloorKcal: estritamente abaixo; valor não finito nunca é "abaixo"', () => {
    assert.equal(isBelowFloor(1199, 'female'), true);
    assert.equal(isBelowFloor(1200, 'female'), false);
    assert.equal(isBelowFloor(1499, 'male'), true);
    assert.equal(isBelowFloor(1500, 'male'), false);
    assert.equal(isBelowFloor(1499, null), true);
    assert.equal(isBelowFloor(0, 'female'), true);
    assert.equal(isBelowFloor(Number.NaN, 'female'), false);
    assert.equal(isBelowFloor(Number.POSITIVE_INFINITY, 'male'), false);
    assert.equal(isBelowFloorKcal(1000, 1200), true);
    assert.equal(isBelowFloorKcal(1200, 1200), false);
    assert.equal(isBelowFloorKcal(1000, Number.NaN), false);
    assert.equal(isBelowFloorKcal(Number.NaN, 1200), false);
  });
});

describe('CP-N3.4 — menor de idade', () => {
  it('ageOnLocalDate: aniversário NO dia já conta; data inválida → null', () => {
    assert.equal(ageOnLocalDate('2008-12-17', TODAY), 18);
    assert.equal(ageOnLocalDate('2008-12-18', TODAY), 17);
    assert.equal(ageOnLocalDate('2008-11-30', TODAY), 18);
    assert.equal(ageOnLocalDate('2009-01-01', TODAY), 17);
    assert.equal(ageOnLocalDate(new Date('1996-12-17T00:00:00.000Z'), TODAY), 30);
    assert.equal(ageOnLocalDate('não é data', TODAY), null);
  });

  it('isMinor: placeholder = adulto; 18 no dia = adulto; véspera = menor; data inválida = adulto', () => {
    const rows: Array<[string, Date | string | null | undefined, boolean, boolean]> = [
      ['placeholder (data não real) de criança', '2015-06-01', false, false],
      ['aniversário de 18 hoje', '2008-12-17', true, false],
      ['véspera dos 18', '2008-12-18', true, true],
      ['17 anos (Date)', new Date('2009-05-01T00:00:00.000Z'), true, true],
      ['adulto', '1990-01-01', true, false],
      ['data inválida', 'xx', true, false],
      ['sem data', null, true, false],
      ['undefined', undefined, true, false],
    ];
    for (const [label, birthDate, real, expected] of rows) assert.equal(isMinor(birthDate, TODAY, real), expected, label);
  });

  it('isRealBirthDate: corpo real ou data gravada pela pessoa', () => {
    assert.equal(isRealBirthDate({ hasRealBodyProfile: true }), true);
    assert.equal(isRealBirthDate({ hasRealBodyProfile: false, birthDateSetAt: new Date('2026-12-01T00:00:00Z') }), true);
    assert.equal(isRealBirthDate({ birthDateSetAt: '2026-12-01T00:00:00.000Z' }), true);
    assert.equal(isRealBirthDate({ hasRealBodyProfile: false, birthDateSetAt: null }), false);
    assert.equal(isRealBirthDate({}), false);
  });
});

describe('CP-N3.4 — perda semanal e déficit', () => {
  it('maxDailyDeficitKcal: 1% do peso × 7700 ÷ 7', () => {
    assert.equal(maxDailyDeficitKcal(70), 770);
    assert.equal(maxDailyDeficitKcal(80), 880);
    assert.equal(maxDailyDeficitKcal(55.5), 611);
    assert.equal(maxDailyDeficitKcal(0), 0);
    assert.equal(maxDailyDeficitKcal(-10), 0);
    assert.equal(maxDailyDeficitKcal(Number.NaN), 0);
  });

  it('exceedsWeeklyLossLimit: déficit maior que o máximo (o máximo exato passa)', () => {
    assert.equal(exceedsWeeklyLossLimit(1500, 2300, 70), true);
    assert.equal(exceedsWeeklyLossLimit(1530, 2300, 70), false);
    assert.equal(exceedsWeeklyLossLimit(1529, 2300, 70), true);
    assert.equal(exceedsWeeklyLossLimit(2500, 2300, 70), false);
    assert.equal(exceedsWeeklyLossLimit(1000, 2300, 0), false);
    assert.equal(exceedsWeeklyLossLimit(Number.NaN, 2300, 70), false);
  });

  it('isDeficitTarget: abaixo de manutenção × 95% (folga de 5%)', () => {
    assert.equal(isDeficitTarget(1900, 2000), false);
    assert.equal(isDeficitTarget(1899, 2000), true);
    assert.equal(isDeficitTarget(1980, 2000), false);
    assert.equal(isDeficitTarget(2100, 2000), false);
    assert.equal(isDeficitTarget(1000, null), false);
    assert.equal(isDeficitTarget(1000, undefined), false);
    assert.equal(isDeficitTarget(1000, Number.NaN), false);
  });
});

describe('CP-N3.4 — metas parciais', () => {
  it('caloriesFromMacroTargets: 4/4/9', () => {
    assert.equal(caloriesFromMacroTargets(150, 200, 60), 1940);
    assert.equal(caloriesFromMacroTargets(0, 0, 0), 0);
  });

  it('completePartialTargets: tabela', () => {
    const rows: Array<[string, Parameters<typeof completePartialTargets>[0], number, ReturnType<typeof completePartialTargets>]> = [
      [
        'só kcal → gordura 30%, proteína do BLENDi, carbo o resto',
        { calories: 2000 },
        150,
        { calories: 2000, protein: 150, carbs: 199, fat: 67, derived: { calories: false, protein: true, carbs: true, fat: true } },
      ],
      [
        'kcal + proteína',
        { calories: 2000, protein: 180 },
        150,
        { calories: 2000, protein: 180, carbs: 169, fat: 67, derived: { calories: false, protein: false, carbs: true, fat: true } },
      ],
      [
        'kcal + gordura (null conta como ausente)',
        { calories: 2000, protein: null, fat: 50 },
        150,
        { calories: 2000, protein: 150, carbs: 238, fat: 50, derived: { calories: false, protein: true, carbs: true, fat: false } },
      ],
      [
        'só P/C/G → kcal calculado',
        { protein: 150, carbs: 200, fat: 60 },
        999,
        { calories: 1940, protein: 150, carbs: 200, fat: 60, derived: { calories: true, protein: false, carbs: false, fat: false } },
      ],
      [
        'tudo informado: nada derivado',
        { calories: 2500, protein: 150, carbs: 200, fat: 60 },
        0,
        { calories: 2500, protein: 150, carbs: 200, fat: 60, derived: { calories: false, protein: false, carbs: false, fat: false } },
      ],
      [
        'proteína do BLENDi limitada ao orçamento (carbo nunca negativo)',
        { calories: 1000 },
        300,
        { calories: 1000, protein: 175, carbs: 1, fat: 33, derived: { calories: false, protein: true, carbs: true, fat: true } },
      ],
      [
        'proteína de reserva negativa vira 0',
        { calories: 1000 },
        -50,
        { calories: 1000, protein: 0, carbs: 176, fat: 33, derived: { calories: false, protein: true, carbs: true, fat: true } },
      ],
      [
        'proteína informada acima das kcal: carbo zera (não negativo)',
        { calories: 1000, protein: 300 },
        150,
        { calories: 1000, protein: 300, carbs: 0, fat: 33, derived: { calories: false, protein: false, carbs: true, fat: true } },
      ],
    ];
    for (const [label, partial, fallback, expected] of rows) {
      assert.deepEqual(completePartialTargets(partial, fallback), expected, label);
    }
  });

  it('completePartialTargets: sem kcal e sem os 3 macros → null', () => {
    assert.equal(completePartialTargets({}, 150), null);
    assert.equal(completePartialTargets({ protein: 150 }, 150), null);
    assert.equal(completePartialTargets({ protein: 150, carbs: 200 }, 150), null);
    assert.equal(completePartialTargets({ calories: null, protein: 150, carbs: 200, fat: null }, 150), null);
    assert.equal(completePartialTargets({ calories: Number.NaN }, 150), null);
  });

  it('isWithinTargetCaps: as faixas da meta (300–15000 kcal, P ≤ 800, C ≤ 1500, G ≤ 600)', () => {
    const ok = { calories: 2000, protein: 150, carbs: 200, fat: 60 };
    assert.equal(isWithinTargetCaps(ok), true);
    assert.equal(isWithinTargetCaps({ ...ok, calories: 300 }), true);
    assert.equal(isWithinTargetCaps({ ...ok, calories: 15000 }), true);
    assert.equal(isWithinTargetCaps({ ...ok, calories: 299 }), false);
    assert.equal(isWithinTargetCaps({ ...ok, calories: 15001 }), false);
    assert.equal(isWithinTargetCaps({ ...ok, protein: 801 }), false);
    assert.equal(isWithinTargetCaps({ ...ok, carbs: 1501 }), false);
    assert.equal(isWithinTargetCaps({ ...ok, fat: 601 }), false);
  });
});

describe('CP-N3.4 — tipo de dia da meta', () => {
  const diet = { dayTypes: [{ id: 'all_days' }, { id: 'training', weekdays: [1, 3, 5] }] };

  it('Pro pelo calendário da dieta; grátis sempre all_days', () => {
    assert.equal(targetDayTypeFor(diet, MONDAY, true), 'training');
    assert.equal(targetDayTypeFor(diet, MONDAY, false), 'all_days');
    assert.equal(targetDayTypeFor(diet, TUESDAY, true), 'all_days');
  });

  it('dia sem tipo → all_days (ou o primeiro tipo, se a dieta não tem all_days); sem tipos → all_days', () => {
    assert.equal(targetDayTypeFor({ dayTypes: [] }, MONDAY, true), 'all_days');
    assert.equal(targetDayTypeFor({ dayTypes: [{ id: 'x', weekdays: [3] }, { id: 'y' }] }, MONDAY, true), 'x');
    assert.equal(targetDayTypeFor({ dayTypes: [{ id: 'all_days', weekdays: null }] }, MONDAY, true), 'all_days');
  });
});

// ─── resolveTargetsForDay ────────────────────────────────────────────────────

const PROFILE = {
  dailyCalorieTarget: 2000,
  dailyProteinTarget: 150,
  dailyCarbTarget: 200,
  dailyFatTarget: 60,
  dailyHydrationTarget: 3000,
};
const APP_TARGETS = { calories: 2000, protein: 150, carbs: 200, fat: 60, hydrationMl: 3000 };
const NOTHING = { calories: false, protein: false, carbs: false, fat: false };

/** Adulto, masculino real, manutenção 2300, 70 kg (déficit máximo 770/dia), modo app. */
function input(overrides: Partial<ResolveTargetsInput> = {}): ResolveTargetsInput {
  return {
    mode: 'app',
    basis: 'declared',
    profile: PROFILE,
    manual: null,
    diet: null,
    date: TUESDAY,
    isPro: false,
    sex: 'male',
    minor: false,
    maintenanceKcal: 2300,
    weightKg: 70,
    floorConfirmedFor: null,
    previous: null,
    ...overrides,
  };
}

type DietDay = DietForTargets['days'][number];
const MEALS_1800 = { calories: 1800, protein: 140, carbs: 180, fat: 55 };

function dietWith(day: Partial<DietDay>, author: DietForTargets['author'] = 'self'): DietForTargets {
  return {
    author,
    dayTypes: [{ id: 'all_days' }],
    days: [{ dayTypeId: 'all_days', mealsTotals: null, mealsComplete: false, declaredTargets: null, ...day }],
  };
}

const codes = (result: { warnings: Array<{ code: string }> }) => result.warnings.map(warning => warning.code);

describe('CP-N3.4 — resolveTargetsForDay: modos', () => {
  it('app: as metas do BLENDi, sem avisos', () => {
    assert.deepEqual(resolveTargetsForDay(input()), {
      targets: APP_TARGETS,
      source: 'user_profile',
      effectiveMode: 'app',
      dayTypeId: null,
      derived: NOTHING,
      floorKcal: 1500,
      warnings: [],
      blocked: false,
    });
  });

  it('app: carbo/gordura/água ausentes no perfil vêm da função única', () => {
    const result = resolveTargetsForDay(
      input({ profile: { dailyCalorieTarget: 2000, dailyProteinTarget: 150, dailyCarbTarget: null, dailyFatTarget: undefined } })
    );
    assert.deepEqual(result.targets, { calories: 2000, protein: 150, carbs: 199, fat: 67, hydrationMl: 2500 });
  });

  it('manual: completa parciais, marca derived; mismatch avisa', () => {
    const partial = resolveTargetsForDay(input({ mode: 'manual', manual: { calories: 2000 } }));
    assert.deepEqual(partial.targets, { calories: 2000, protein: 150, carbs: 199, fat: 67, hydrationMl: 3000 });
    assert.deepEqual([partial.source, partial.effectiveMode], ['manual', 'manual']);
    assert.deepEqual(partial.derived, { calories: false, protein: true, carbs: true, fat: true });
    assert.deepEqual(codes(partial), []);

    const macrosOnly = resolveTargetsForDay(input({ mode: 'manual', manual: { protein: 150, carbs: 200, fat: 60 } }));
    assert.equal(macrosOnly.targets.calories, 1940);
    assert.deepEqual(macrosOnly.derived, { calories: true, protein: false, carbs: false, fat: false });

    const mismatch = resolveTargetsForDay(input({ mode: 'manual', manual: { calories: 2500, protein: 150, carbs: 200, fat: 60 } }));
    assert.deepEqual(codes(mismatch), ['manualMacrosMismatch']);
    assert.equal(mismatch.targets.calories, 2500);
  });

  it('manual sem metas (ou impossíveis de completar): cai nas do BLENDi', () => {
    for (const manual of [null, undefined, { protein: 150 }]) {
      const result = resolveTargetsForDay(input({ mode: 'manual', manual }));
      assert.deepEqual([result.source, result.effectiveMode], ['user_profile', 'app'], JSON.stringify(manual));
      assert.deepEqual(result.targets, APP_TARGETS);
    }
  });
});

describe('CP-N3.4 — resolveTargetsForDay: dieta', () => {
  it('base declarada: completa parciais e marca derived', () => {
    const result = resolveTargetsForDay(
      input({ mode: 'diet', diet: dietWith({ declaredTargets: { calories: 2200 }, mealsTotals: MEALS_1800, mealsComplete: true }) })
    );
    assert.deepEqual(result.targets, { calories: 2200, protein: 150, carbs: 236, fat: 73, hydrationMl: 3000 });
    assert.deepEqual([result.source, result.effectiveMode, result.dayTypeId], ['diet_plan', 'diet', 'all_days']);
    assert.deepEqual(result.derived, { calories: false, protein: true, carbs: true, fat: true });
    assert.deepEqual(codes(result), []);
  });

  it('base declarada sem metas declaradas: usa a soma completa, sem aviso', () => {
    const result = resolveTargetsForDay(input({ mode: 'diet', diet: dietWith({ mealsTotals: MEALS_1800, mealsComplete: true }) }));
    assert.deepEqual(result.targets, { ...MEALS_1800, hydrationMl: 3000 });
    assert.deepEqual(codes(result), []);
  });

  it('base calculada completa: a soma das refeições (nada derivado)', () => {
    const result = resolveTargetsForDay(
      input({
        mode: 'diet',
        basis: 'calculated',
        diet: dietWith({ declaredTargets: { calories: 2200 }, mealsTotals: MEALS_1800, mealsComplete: true }),
      })
    );
    assert.deepEqual(result.targets, { ...MEALS_1800, hydrationMl: 3000 });
    assert.deepEqual(result.derived, NOTHING);
    assert.equal(result.source, 'diet_plan');
    assert.deepEqual(codes(result), []);
  });

  it('base calculada incompleta: as declaradas com o aviso dietIncomplete', () => {
    const result = resolveTargetsForDay(
      input({
        mode: 'diet',
        basis: 'calculated',
        diet: dietWith({ declaredTargets: { calories: 2200, protein: 160, carbs: 250, fat: 70 }, mealsTotals: MEALS_1800, mealsComplete: false }),
      })
    );
    assert.deepEqual(result.targets, { calories: 2200, protein: 160, carbs: 250, fat: 70, hydrationMl: 3000 });
    assert.equal(result.source, 'diet_plan');
    assert.deepEqual(codes(result), ['dietIncomplete']);
  });

  it('sem nenhuma meta da dieta: mantém a anterior (com o aviso); sem anterior, a do BLENDi', () => {
    const previous = { calories: 1900, protein: 140, carbs: 190, fat: 60, source: 'manual' as const };
    const diet = dietWith({ mealsTotals: MEALS_1800, mealsComplete: false });
    const kept = resolveTargetsForDay(input({ mode: 'diet', diet, previous }));
    assert.deepEqual(kept.targets, { calories: 1900, protein: 140, carbs: 190, fat: 60, hydrationMl: 3000 });
    assert.deepEqual([kept.source, kept.effectiveMode], ['manual', 'manual']);
    assert.deepEqual(codes(kept), ['dietIncomplete']);

    const keptDiet = resolveTargetsForDay(input({ mode: 'diet', diet, previous: { ...previous, source: 'diet_plan' } }));
    assert.deepEqual([keptDiet.source, keptDiet.effectiveMode], ['diet_plan', 'diet']);

    const app = resolveTargetsForDay(input({ mode: 'diet', diet }));
    assert.deepEqual(app.targets, APP_TARGETS);
    assert.deepEqual([app.source, app.effectiveMode, app.dayTypeId], ['user_profile', 'app', 'all_days']);
    assert.deepEqual(codes(app), ['dietIncomplete']);
  });

  it('acima do teto: dietAboveCap e a anterior (nunca a dieta)', () => {
    const previous = { calories: 1900, protein: 140, carbs: 190, fat: 60, source: 'diet_plan' as const };
    const aboveCalculated = resolveTargetsForDay(
      input({
        mode: 'diet',
        basis: 'calculated',
        diet: dietWith({ mealsTotals: { calories: 16000, protein: 100, carbs: 100, fat: 100 }, mealsComplete: true }),
        previous,
      })
    );
    assert.deepEqual(codes(aboveCalculated), ['dietAboveCap']);
    assert.equal(aboveCalculated.targets.calories, 1900);
    assert.equal(aboveCalculated.source, 'diet_plan');

    const aboveDeclared = resolveTargetsForDay(
      input({ mode: 'diet', diet: dietWith({ declaredTargets: { calories: 3000, protein: 900 } }) })
    );
    assert.deepEqual(codes(aboveDeclared), ['dietAboveCap']);
    assert.deepEqual([aboveDeclared.source, aboveDeclared.targets.calories], ['user_profile', 2000]);
  });

  it('tipo de dia: Pro usa o do calendário; grátis usa all_days', () => {
    const diet: DietForTargets = {
      author: 'self',
      dayTypes: [{ id: 'all_days' }, { id: 'training', weekdays: [1] }],
      days: [
        { dayTypeId: 'all_days', mealsTotals: null, mealsComplete: false, declaredTargets: { calories: 2000, protein: 150, carbs: 200, fat: 60 } },
        { dayTypeId: 'training', mealsTotals: null, mealsComplete: false, declaredTargets: { calories: 2600, protein: 180, carbs: 300, fat: 70 } },
      ],
    };
    const pro = resolveTargetsForDay(input({ mode: 'diet', diet, date: MONDAY, isPro: true }));
    assert.deepEqual([pro.dayTypeId, pro.targets.calories], ['training', 2600]);
    const free = resolveTargetsForDay(input({ mode: 'diet', diet, date: MONDAY, isPro: false }));
    assert.deepEqual([free.dayTypeId, free.targets.calories], ['all_days', 2000]);
    const proOtherDay = resolveTargetsForDay(input({ mode: 'diet', diet, date: TUESDAY, isPro: true }));
    assert.deepEqual([proOtherDay.dayTypeId, proOtherDay.targets.calories], ['all_days', 2000]);
  });

  it('tipo de dia sem totais na lista: usa os de all_days', () => {
    const diet: DietForTargets = {
      author: 'self',
      dayTypes: [{ id: 'all_days' }, { id: 'training', weekdays: [1] }],
      days: [{ dayTypeId: 'all_days', mealsTotals: null, mealsComplete: false, declaredTargets: { calories: 2100 } }],
    };
    assert.equal(resolveTargetsForDay(input({ mode: 'diet', diet, date: MONDAY, isPro: true })).targets.calories, 2100);
  });

  it('modo dieta sem dieta: dietMissing e as metas do BLENDi', () => {
    const result = resolveTargetsForDay(input({ mode: 'diet', diet: null }));
    assert.deepEqual(codes(result), ['dietMissing']);
    assert.deepEqual([result.source, result.effectiveMode, result.dayTypeId], ['user_profile', 'app', null]);
    assert.deepEqual(result.targets, APP_TARGETS);
  });
});

describe('CP-N3.4 — resolveTargetsForDay: piso, 1%/semana, menor e água', () => {
  const noBody = { maintenanceKcal: null, weightKg: null };

  it('piso: aviso + confirmação fora da nutricionista', () => {
    const result = resolveTargetsForDay(input({ ...noBody, sex: 'female', mode: 'manual', manual: { calories: 1100 } }));
    assert.deepEqual(result.warnings, [{ code: 'belowFloor', floorKcal: 1200, requiresConfirmation: true }]);
    assert.equal(result.floorKcal, 1200);
    assert.equal(floorConfirmationNeeded(result), true);
    // Sexo não informado: piso 1500.
    const unspecified = resolveTargetsForDay(input({ ...noBody, sex: null, mode: 'manual', manual: { calories: 1400 } }));
    assert.deepEqual(unspecified.warnings, [{ code: 'belowFloor', floorKcal: 1500, requiresConfirmation: true }]);
    // Exatamente no piso: sem aviso.
    assert.deepEqual(codes(resolveTargetsForDay(input({ ...noBody, mode: 'manual', manual: { calories: 1500 } }))), []);
  });

  it('piso: a mesma kcal já confirmada não pede de novo; outra kcal pede', () => {
    const confirmed = resolveTargetsForDay(
      input({ ...noBody, sex: 'female', mode: 'manual', manual: { calories: 1100 }, floorConfirmedFor: 1100 })
    );
    assert.deepEqual(confirmed.warnings, [{ code: 'belowFloor', floorKcal: 1200, requiresConfirmation: false }]);
    assert.equal(floorConfirmationNeeded(confirmed), false);
    const other = resolveTargetsForDay(
      input({ ...noBody, sex: 'female', mode: 'manual', manual: { calories: 1100 }, floorConfirmedFor: 1000 })
    );
    assert.equal(floorConfirmationNeeded(other), true);
  });

  it('piso: dieta da nutricionista avisa e não pede confirmação; dieta própria pede', () => {
    const declaredTargets = { calories: 1000 };
    const nutritionist = resolveTargetsForDay(input({ ...noBody, sex: 'female', mode: 'diet', diet: dietWith({ declaredTargets }, 'nutritionist') }));
    assert.deepEqual(nutritionist.warnings, [{ code: 'belowFloor', floorKcal: 1200, requiresConfirmation: false }]);
    const self = resolveTargetsForDay(input({ ...noBody, sex: 'female', mode: 'diet', diet: dietWith({ declaredTargets }, 'self') }));
    assert.equal(floorConfirmationNeeded(self), true);
  });

  it('1%/semana: só aviso fora do modo app (applied false); no app, nada', () => {
    const manual = resolveTargetsForDay(input({ mode: 'manual', manual: { calories: 1500 } }));
    assert.deepEqual(manual.warnings, [{ code: 'weeklyLossAboveLimit', maxWeeklyLossPercent: 1, applied: false }]);
    const atLimit = resolveTargetsForDay(input({ mode: 'manual', manual: { calories: 1530 } }));
    assert.deepEqual(codes(atLimit), []);
    const app = resolveTargetsForDay(input({ profile: { ...PROFILE, dailyCalorieTarget: 1500 } }));
    assert.deepEqual(codes(app), []);
    const diet = resolveTargetsForDay(input({ mode: 'diet', diet: dietWith({ declaredTargets: { calories: 1500 } }, 'nutritionist') }));
    assert.deepEqual(codes(diet), ['weeklyLossAboveLimit']);
    // Sem corpo real (manutenção/peso null): sem aviso.
    assert.deepEqual(codes(resolveTargetsForDay(input({ ...noBody, mode: 'manual', manual: { calories: 1500 } }))), []);
  });

  it('menor: bloqueia déficit no app, no manual e na dieta própria e cai na manutenção', () => {
    const maintenance = { calories: 2300, protein: 150, carbs: 252, fat: 77, hydrationMl: 3000 };
    const cases: Array<[string, Partial<ResolveTargetsInput>, string]> = [
      ['app', {}, 'user_profile'],
      ['manual', { mode: 'manual', manual: { calories: 1800 } }, 'manual'],
      ['dieta própria', { mode: 'diet', diet: dietWith({ declaredTargets: { calories: 1800 } }, 'self') }, 'diet_plan'],
    ];
    for (const [label, overrides, source] of cases) {
      const result = resolveTargetsForDay(input({ minor: true, ...overrides }));
      assert.equal(result.blocked, true, label);
      assert.deepEqual(codes(result), ['minorDeficitBlocked'], label);
      assert.deepEqual(result.targets, maintenance, label);
      assert.deepEqual(result.derived, { calories: false, protein: true, carbs: true, fat: true }, label);
      assert.equal(result.source, source, label);
    }
  });

  it('menor: dieta da nutricionista só avisa (minorDeficit), sem bloquear', () => {
    const result = resolveTargetsForDay(
      input({ minor: true, mode: 'diet', diet: dietWith({ declaredTargets: { calories: 1800 } }, 'nutritionist') })
    );
    assert.equal(result.blocked, false);
    assert.deepEqual(codes(result), ['minorDeficit']);
    assert.equal(result.targets.calories, 1800);
  });

  it('menor: dentro da folga de 5% ou sem manutenção (corpo não real) não bloqueia', () => {
    const withinSlack = resolveTargetsForDay(input({ minor: true, mode: 'manual', manual: { calories: 2200 } }));
    assert.equal(withinSlack.blocked, false);
    const noMaintenance = resolveTargetsForDay(input({ minor: true, maintenanceKcal: null, mode: 'manual', manual: { calories: 1600 } }));
    assert.equal(noMaintenance.blocked, false);
    assert.equal(noMaintenance.targets.calories, 1600);
  });

  it('água: sempre a do perfil, em qualquer modo', () => {
    const rows: Array<Partial<ResolveTargetsInput>> = [
      {},
      { mode: 'manual', manual: { calories: 1800 } },
      { mode: 'diet', diet: dietWith({ declaredTargets: { calories: 1800 } }) },
      { mode: 'diet', diet: null },
      { mode: 'diet', diet: dietWith({}), previous: { calories: 1900, protein: 140, carbs: 190, fat: 60, hydrationMl: 1000, source: 'manual' } },
    ];
    for (const overrides of rows) assert.equal(resolveTargetsForDay(input(overrides)).targets.hydrationMl, 3000, JSON.stringify(overrides));
  });
});
