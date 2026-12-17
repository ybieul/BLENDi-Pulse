// CP-N3.3 — Diário com a dieta (Tarefas 4 e 7; M4, M8, M9, M14):
//   • a marcação que espera na fila marca a do servidor da mesma refeição como
//     "será substituída" (esmaecida, sem sumir) e só a ÚLTIMA pendente
//     aparece; valores do preview (calculados no aparelho); só da conta logada;
//   • Meus alimentos e refeição salva apagáveis; diet_plan não abre a edição
//     manual (a folha da marcação cuida);
//   • invalidação do Diário inclui o dia da dieta; só o dia de HOJE da dieta
//     vai para o aparelho;
//   • "Comi algo diferente": totais ao vivo (alimento carregado, escala linear
//     offline, sem conta) e o corpo sem ids locais.

jest.mock('./diaryUndo', () => ({
  diaryItemKey: (target: { kind: string; id?: string; clientRequestId?: string }) =>
    target.kind === 'queue' ? `queue:${target.clientRequestId}` : `${target.kind}:${target.id}`,
}));
jest.mock('../../locales/i18n', () => ({ __esModule: true, default: { language: 'pt-BR', t: (key: string) => key } }));
jest.mock('../../config/storage', () => ({
  createAppStorage: () => {
    const store = new Map<string, string>();
    return {
      getString: (key: string) => store.get(key),
      set: (key: string, value: string | number | boolean) => {
        store.set(key, String(value));
      },
      delete: (key: string) => {
        store.delete(key);
      },
    };
  },
}));
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});

import { addDays, todayLocalDate, type FoodLogResponse, type LocalDate, type UserFoodResponse } from '@blendi/shared';

import { shouldPersistQuery } from '../../config/queryClient';
import { dietQueryKeys } from '../diet/hooks/dietQueryKeys';
import { computeDeviationTotals, deviationItemsToInput, deviationReducer, type DeviationDraft } from '../diet/model/deviationDraft';
import { diaryInvalidationKeys } from '../../utils/diaryInvalidation.utils';
import {
  setPendingLogOwnerResolver,
  type PendingDietMealLog,
  type PendingLog,
  type PendingUserFoodLog,
} from '../../utils/pendingBlends.utils';
import { latestQueuedMarks } from '../diet/marking/dietDayView';
import { buildMealGroups, dayHasFood, isDeletableSource, isEditableSource, pendingTotals } from './diaryDay.utils';

const DAY = '2026-12-16' as LocalDate;
const STAMP = '2026-12-16T12:00:00.000Z';
const TOTALS = { calories: 500, protein: 30, carbs: 50, fat: 15 };

function serverMark(): FoodLogResponse {
  return {
    id: 'l'.repeat(24),
    localDate: DAY,
    mealSlot: 'lunch',
    source: 'diet_plan',
    status: 'eaten',
    items: [{ name: 'Almoço', calories: 500, protein: 30, carbs: 50, fat: 15 }],
    totals: TOTALS,
    clientRequestId: '11111111-1111-4111-8111-111111111111',
    dietMealId: 'm1',
    dietOptionId: 'o1',
    portionFraction: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
  } as FoodLogResponse;
}

function pendingMark(id: string, queuedAt: string, calories: number): PendingDietMealLog {
  return {
    type: 'diet_meal',
    localId: id,
    clientRequestId: id,
    localDate: DAY,
    queuedAt,
    loggedAt: queuedAt,
    attemptCount: 0,
    mealId: 'm1',
    mealSlot: 'lunch',
    body: { localDate: DAY, status: 'eaten', optionId: 'o2', portionFraction: 0.5, clientRequestId: id, clientMarkedAt: queuedAt },
    preview: { name: 'Almoço', totals: { ...TOTALS, calories }, status: 'eaten', optionId: 'o2', portionFraction: 0.5 },
  };
}

describe('CP-N3.3 — linhas da dieta no Diário', () => {
  it('a última marcação da fila substitui a do servidor (uma linha por refeição), com os valores do preview', () => {
    const pending: PendingLog[] = [pendingMark('a', '2026-12-16T12:01:00.000Z', 300), pendingMark('b', '2026-12-16T12:02:00.000Z', 250)];
    const lunch = buildMealGroups([serverMark()], pending, DAY, new Set()).find(group => group.mealSlot === 'lunch');
    const rows = lunch?.rows ?? [];
    // Revisão: a do servidor continua visível, marcada como substituída.
    expect(rows).toHaveLength(2);
    const serverRow = rows.find(row => row.kind === 'food');
    expect(serverRow?.kind === 'food' && serverRow.superseded).toBe(true);
    const pendingRows = rows.filter(row => row.kind === 'pending');
    expect(pendingRows).toHaveLength(1);
    const [row] = pendingRows;
    expect(row.kind === 'pending' && row.totals.calories).toBe(250);
  });

  it('revisão: sem pendente, a linha do servidor não é marcada como substituída', () => {
    const lunch = buildMealGroups([serverMark()], [], DAY, new Set()).find(group => group.mealSlot === 'lunch');
    const [row] = lunch?.rows ?? [];
    expect(row.kind === 'food' && row.superseded).toBeFalsy();
  });

  it('revisão: pendente de OUTRA conta no aparelho não aparece nem substitui (Diário e dia da dieta)', () => {
    setPendingLogOwnerResolver(() => 'user-A');
    try {
      const other: PendingDietMealLog = { ...pendingMark('x', '2026-12-16T12:03:00.000Z', 100), ownerId: 'user-B' };
      const mine: PendingDietMealLog = { ...pendingMark('y', '2026-12-16T12:01:00.000Z', 300), ownerId: 'user-A' };
      const lunch = buildMealGroups([serverMark()], [mine, other], DAY, new Set()).find(group => group.mealSlot === 'lunch');
      const pendingRows = (lunch?.rows ?? []).filter(row => row.kind === 'pending');
      expect(pendingRows).toHaveLength(1);
      expect(pendingRows[0].kind === 'pending' && pendingRows[0].totals.calories).toBe(300);
      expect(latestQueuedMarks([mine, other], DAY).get('m1')?.clientRequestId).toBe('y');
      // Só a outra conta na fila: nada pendente, servidor intacto.
      const onlyOther = buildMealGroups([serverMark()], [other], DAY, new Set()).find(group => group.mealSlot === 'lunch');
      expect(onlyOther?.rows.map(row => row.kind)).toEqual(['food']);
      expect(latestQueuedMarks([other], DAY).size).toBe(0);
    } finally {
      setPendingLogOwnerResolver(() => undefined);
    }
  });

  it('pendentes de Meus alimentos usam o preview; diet_plan não é editável pela folha manual', () => {
    const food: PendingUserFoodLog = {
      type: 'user_food_log',
      localId: 'u',
      clientRequestId: 'u',
      localDate: DAY,
      queuedAt: STAMP,
      attemptCount: 0,
      mealSlot: 'lunch',
      body: { userFoodId: 'f', quantity: 100, unit: 'g', mealSlot: 'lunch', localDate: DAY, clientRequestId: 'u' },
      preview: { name: 'Arroz', totals: TOTALS },
    };
    expect(pendingTotals(food)).toEqual(TOTALS);
    expect(dayHasFood([], [food], DAY)).toBe(true);
    expect(isEditableSource('diet_plan')).toBe(false);
    expect(isDeletableSource('diet_plan')).toBe(false);
    expect(isDeletableSource('user_food')).toBe(true);
    expect(isDeletableSource('saved_meal')).toBe(true);
  });
});

describe('CP-N3.3 — cache do dia da dieta', () => {
  it('a invalidação do Diário inclui ["dietPlan","day",d] (M9)', () => {
    expect(diaryInvalidationKeys([DAY], 'food')).toContainEqual(dietQueryKeys.dietDay(DAY));
  });

  it('só o dia de HOJE da dieta vai para o aparelho (M8)', () => {
    const now = new Date();
    const today = todayLocalDate(Intl.DateTimeFormat().resolvedOptions().timeZone, now);
    expect(shouldPersistQuery(dietQueryKeys.dietDay(today), now)).toBe(true);
    expect(shouldPersistQuery(dietQueryKeys.dietDay(addDays(today, -1)), now)).toBe(false);
  });
});

describe('CP-N3.3 — "Comi algo diferente" (totais e corpo)', () => {
  const rice = {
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
    servings: [],
    state: 'cooked',
    origin: 'label',
    aiSuggested: false,
    archivedAt: null,
    createdAt: STAMP,
    updatedAt: STAMP,
  } as UserFoodResponse;
  const serverItems = new Map([
    ['i1', { name: 'Arroz', quantity: 100, unit: 'g' as const, servingId: null, nutrients: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 }, unresolved: null, archived: false }],
  ]);

  it('mistura alimento e total (G4); offline sem o alimento → escala linear do servidor', () => {
    const items = [
      { kind: 'food' as const, id: 'i1', userFoodId: rice.id, quantity: 200, unit: 'g' as const },
      { kind: 'total' as const, id: 'i2', name: 'Suco', calories: 100, protein: 0, carbs: 25, fat: 0 },
    ];
    const offline = computeDeviationTotals(items, new Map(), serverItems);
    expect(offline.computed).toBe(true);
    expect(offline.totals?.calories).toBe(360);
    const online = computeDeviationTotals(items, new Map([[rice.id, rice]]), serverItems);
    expect(online.totals?.calories).toBe(360);
  });

  it('outra unidade sem o alimento: sem conta no aparelho (precisa de internet)', () => {
    const items = [{ kind: 'food' as const, id: 'i1', userFoodId: rice.id, quantity: 1, unit: 'serving' as const, servingId: 's' }];
    expect(computeDeviationTotals(items, new Map(), serverItems).computed).toBe(false);
  });

  it('reducer e corpo: remover/adicionar; o corpo vai sem os ids locais', () => {
    let draft: DeviationDraft = { items: [{ kind: 'food', id: 'i1', userFoodId: rice.id, quantity: 100, unit: 'g' }], dirty: false };
    draft = deviationReducer(draft, { type: 'update', itemId: 'i1', patch: { quantity: 150 } });
    draft = deviationReducer(draft, { type: 'add', item: { kind: 'total', id: 'x', name: 'Café', calories: 5, protein: 0, carbs: 1, fat: 0 } });
    expect(draft.dirty).toBe(true);
    expect(deviationItemsToInput(draft.items)).toEqual([
      { kind: 'food', userFoodId: rice.id, quantity: 150, unit: 'g' },
      { kind: 'total', name: 'Café', calories: 5, protein: 0, carbs: 1, fat: 0 },
    ]);
    expect(deviationReducer(draft, { type: 'remove', itemId: 'i1' }).items).toHaveLength(1);
  });
});
