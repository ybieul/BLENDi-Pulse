// CP-N1.1 — Meta de cada dia (DailyTarget): mudar a meta hoje não muda
// ontem; dia sem meta usa a anterior; conta sem nenhuma usa a atual; registro
// retroativo congela a meta que valia no dia; mudança atualiza dias futuros
// já gravados; histórico com duas consultas. Banco em memória.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { addDays, todayLocalDate, type LocalDate } from '@blendi/shared';
import mongoose from 'mongoose';

import { DailyTargetModel } from '../models/DailyTarget';
import {
  ensureDailyTarget,
  getTargetsForDate,
  getTargetsForDates,
  recordTargetChange,
  recordTargetChangeSafely,
  snapshotFromUser,
  touchesDailyTargets,
  type TargetUser,
} from './dailyTarget.service';
import { installNutritionFakes, type FakeDb } from './nutritionTestFakes';

const SP = 'America/Sao_Paulo';
// 08/12/2026 12:00 em SP.
const NOW = new Date('2026-12-08T15:00:00.000Z');
const TODAY = todayLocalDate(SP, NOW);
const YESTERDAY = addDays(TODAY, -1);

let db: FakeDb;
const logged: string[] = [];

function makeUser(overrides: Partial<TargetUser> = {}): TargetUser {
  return {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    ...overrides,
  };
}

before(() => {
  db = installNutritionFakes();
  for (const level of ['info', 'warn', 'error'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
  }
});

after(() => mock.restoreAll());

beforeEach(() => {
  db.reset();
  logged.length = 0;
});

describe('CP-N1.1 — snapshotFromUser', () => {
  it('CP-N1.3: carbo ausente → o que sobra das kcal; gordura ausente → 30% das kcal ÷ 9; água e goal', () => {
    // (2000 − 150×4 − 67×9) ÷ 4 = 199,25 → 199 (resolveDailyTargets)
    assert.deepEqual(snapshotFromUser(makeUser()), {
      calories: 2000,
      protein: 150,
      carbs: 199,
      fat: 67,
      hydrationMl: 2500,
      goal: 'Muscle',
    });
  });

  it('metas gravadas prevalecem; água ausente (conta antiga) usa o padrão da API', () => {
    const snapshot = snapshotFromUser(
      makeUser({ dailyCarbTarget: 180, dailyFatTarget: 55.55, dailyHydrationTarget: undefined, goal: undefined })
    );
    assert.equal(snapshot.carbs, 180);
    assert.equal(snapshot.fat, 55.6);
    assert.equal(snapshot.hydrationMl, 2500);
    assert.equal(snapshot.goal, null);
  });
});

describe('CP-N1.1 — ensureDailyTarget e recordTargetChange', () => {
  it('primeiro registro do dia grava a meta atual; o segundo não sobrescreve', async () => {
    const user = makeUser();
    await ensureDailyTarget(user, TODAY, NOW);
    await ensureDailyTarget({ ...user, dailyCalorieTarget: 1500 }, TODAY, NOW);
    assert.equal(db.dailyTargets.length, 1);
    assert.equal(db.dailyTargets[0]?.calories, 2000);
  });

  it('mudar a meta hoje não altera a meta de ontem', async () => {
    const user = makeUser();
    await ensureDailyTarget(user, YESTERDAY, NOW);
    await recordTargetChange({ ...user, dailyCalorieTarget: 1600 }, NOW);

    const yesterday = await getTargetsForDate(user, YESTERDAY);
    const today = await getTargetsForDate(user, TODAY);
    assert.equal(yesterday.calories, 2000);
    assert.equal(yesterday.resolution, 'day');
    assert.equal(today.calories, 1600);
    assert.equal(today.resolution, 'day');
  });

  it('recordTargetChange duas vezes no mesmo dia: vale a última', async () => {
    const user = makeUser();
    await recordTargetChange({ ...user, dailyCalorieTarget: 1800 }, NOW);
    await recordTargetChange({ ...user, dailyCalorieTarget: 1700 }, NOW);
    assert.equal(db.dailyTargets.length, 1);
    assert.equal((await getTargetsForDate(user, TODAY)).calories, 1700);
  });

  it('registro retroativo num dia sem meta congela a meta que valia nele (a anterior), não a atual', async () => {
    const user = makeUser();
    const fiveDaysAgo = addDays(TODAY, -5);
    await ensureDailyTarget(user, fiveDaysAgo, NOW);
    const changed = { ...user, dailyCalorieTarget: 1500 };
    await recordTargetChange(changed, NOW);

    // Hoje a pessoa lança a refeição de anteontem (meta atual já é 1500).
    const twoDaysAgo = addDays(TODAY, -2);
    await ensureDailyTarget(changed, twoDaysAgo, NOW);
    assert.equal((await getTargetsForDate(changed, twoDaysAgo)).calories, 2000);
  });

  it('dia futuro já gravado (folga de +1) acompanha a mudança de meta feita hoje', async () => {
    const user = makeUser();
    const tomorrow = addDays(TODAY, 1);
    await ensureDailyTarget(user, tomorrow, NOW);
    await recordTargetChange({ ...user, dailyCalorieTarget: 1500 }, NOW);
    assert.equal((await getTargetsForDate(user, tomorrow)).calories, 1500);
    assert.equal((await getTargetsForDate(user, YESTERDAY, NOW)).resolution, 'current');
  });

  it('corrida de dois primeiros registros do mesmo dia (chave duplicada) não falha', async () => {
    const user = makeUser();
    const original = DailyTargetModel.updateOne;
    DailyTargetModel.updateOne = (async () => {
      throw Object.assign(new Error('E11000'), { code: 11000 });
    }) as unknown as typeof DailyTargetModel.updateOne;
    try {
      await ensureDailyTarget(user, TODAY, NOW);
    } finally {
      DailyTargetModel.updateOne = original;
    }
  });

  it('recordTargetChangeSafely: falha só loga (sem id nem valor) e não lança', async () => {
    const user = makeUser({ timezone: 'Mars/Olympus' });
    await recordTargetChangeSafely(user, NOW);
    assert.equal(logged.length, 1);
    assert.match(logged[0] ?? '', /nutrition\/target-write-failed/);
    assert.equal((logged[0] ?? '').includes(String(user._id)), false);
    assert.equal((logged[0] ?? '').includes('2000'), false);
    await recordTargetChangeSafely(null, NOW);
  });

  it('touchesDailyTargets: metas e goal sim; o resto não', () => {
    assert.equal(touchesDailyTargets({ dailyHydrationTarget: 3000 }), true);
    assert.equal(touchesDailyTargets({ goal: 'Energy' }), true);
    assert.equal(touchesDailyTargets({ locale: 'pt-BR', weight: 80 }), false);
  });
});

describe('CP-N1.1 — getTargetsForDate / getTargetsForDates', () => {
  it('dia sem meta usa a última anterior; conta sem nenhuma usa a atual (sem gravar)', async () => {
    const user = makeUser();
    assert.deepEqual(await getTargetsForDate(user, TODAY), {
      localDate: TODAY,
      calories: 2000,
      protein: 150,
      carbs: 199,
      fat: 67,
      hydrationMl: 2500,
      goal: 'Muscle',
      source: 'user_profile',
      resolution: 'current',
      // CP-N3.4 — tipo de dia (só modo dieta), piso do dia (sem sexo informado: 1.500) e avisos.
      dayTypeId: null,
      calorieFloor: 1500,
      warnings: [],
    });
    assert.equal(db.dailyTargets.length, 0);

    await ensureDailyTarget(user, addDays(TODAY, -10), NOW);
    const later = await getTargetsForDate({ ...user, dailyCalorieTarget: 1200 }, addDays(TODAY, -3));
    assert.equal(later.calories, 2000);
    assert.equal(later.resolution, 'previous');
  });

  it('intervalo: mesmo resultado de getTargetsForDate dia a dia, com 1 find + 1 findOne', async () => {
    const user = makeUser();
    const days: LocalDate[] = Array.from({ length: 30 }, (_, index) => addDays(TODAY, index - 29));
    const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);
    // Mudanças de meta feitas há 40 e há 20 dias.
    await recordTargetChange({ ...user, dailyCalorieTarget: 2500 }, daysAgo(40));
    await recordTargetChange({ ...user, dailyCalorieTarget: 1900 }, daysAgo(20));
    await recordTargetChange({ ...user, dailyCalorieTarget: 1700 }, NOW);

    db.calls.dailyTargetFind = 0;
    db.calls.dailyTargetFindOne = 0;
    const map = await getTargetsForDates(user, days);
    assert.equal(db.calls.dailyTargetFind, 1);
    assert.equal(db.calls.dailyTargetFindOne, 1);

    for (const day of days) {
      assert.deepEqual(map.get(day), await getTargetsForDate(user, day), day);
    }
    assert.equal(map.get(days[0] as LocalDate)?.calories, 2500);
    assert.equal(map.get(addDays(TODAY, -20))?.calories, 1900);
    assert.equal(map.get(TODAY)?.calories, 1700);
  });
});
