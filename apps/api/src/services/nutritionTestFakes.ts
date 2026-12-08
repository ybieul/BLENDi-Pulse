// CP-N1.1 — Banco em memória para os testes do contador de calorias
// (FoodLog, DailyTarget e o User da meta). Só o subconjunto de consultas que
// os serviços usam: igualdade, $gt/$gte/$lt/$lte/$in/$nin/$ne, sort,
// $set/$setOnInsert com upsert, índices únicos e o aggregate $match+$group
// do histórico. Não é código de produção (só os testes importam).
import { mock } from 'node:test';

import mongoose from 'mongoose';

import { DailyTargetModel } from '../models/DailyTarget';
import { FoodLogModel } from '../models/FoodLog';
import { UserModel } from '../models/User';

type Doc = Record<string, unknown>;
type Filter = Record<string, unknown>;

const same = (a: unknown, b: unknown) => (a == null && b == null) || String(a) === String(b);

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (condition && typeof condition === 'object' && !(condition instanceof mongoose.Types.ObjectId)) {
    return Object.entries(condition as Record<string, unknown>).every(([op, arg]) => {
      switch (op) {
        case '$gt': return String(value) > String(arg);
        case '$gte': return String(value) >= String(arg);
        case '$lt': return String(value) < String(arg);
        case '$lte': return String(value) <= String(arg);
        case '$in': return (arg as unknown[]).some(item => same(item, value));
        case '$nin': return !(arg as unknown[]).some(item => same(item, value));
        case '$ne': return !same(value, arg);
        default: throw new Error(`fake: operador não suportado ${op}`);
      }
    });
  }
  return same(value, condition);
}

export function matches(doc: Doc, filter: Filter): boolean {
  return Object.entries(filter).every(([key, condition]) => matchesCondition(doc[key], condition));
}

// Cópia profunda que mantém ObjectId e Date (structuredClone perderia a classe).
function clone<T>(value: T): T {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (Array.isArray(value)) return value.map(item => clone(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)])) as T;
  }
  return value;
}

function sortDocs(docs: Doc[], spec: Record<string, 1 | -1>): Doc[] {
  const keys = Object.entries(spec);
  return [...docs].sort((a, b) => {
    for (const [key, direction] of keys) {
      const x = a[key] instanceof Date ? (a[key] as Date).getTime() : String(a[key]);
      const y = b[key] instanceof Date ? (b[key] as Date).getTime() : String(b[key]);
      if (x < y) return -direction;
      if (x > y) return direction;
    }
    return 0;
  });
}

function chain<T>(resolve: (sort?: Record<string, 1 | -1>) => T) {
  let sortSpec: Record<string, 1 | -1> | undefined;
  const query = {
    sort(spec: Record<string, 1 | -1>) { sortSpec = spec; return query; },
    select() { return query; },
    lean() { return Promise.resolve(resolve(sortSpec)); },
    then(onFulfilled: (value: T) => unknown, onRejected?: (reason: unknown) => unknown) {
      return Promise.resolve().then(() => resolve(sortSpec)).then(onFulfilled, onRejected);
    },
  };
  return query;
}

function duplicateKeyError(): Error {
  return Object.assign(new Error('E11000 duplicate key error'), { code: 11000, name: 'MongoServerError' });
}

export interface FakeDb {
  foodLogs: Doc[];
  dailyTargets: Doc[];
  users: Doc[];
  /** Chamadas de updateOne/updateMany/aggregate (para conferir quantas consultas). */
  calls: { dailyTargetFind: number; dailyTargetFindOne: number; aggregate: number };
  /** Próximo create do FoodLog falha com chave duplicada DEPOIS de outro gravar (corrida). */
  raceOnNextCreate: Doc | null;
  reset(): void;
}

export function installNutritionFakes(): FakeDb {
  const db: FakeDb = {
    foodLogs: [],
    dailyTargets: [],
    users: [],
    calls: { dailyTargetFind: 0, dailyTargetFindOne: 0, aggregate: 0 },
    raceOnNextCreate: null,
    reset() {
      this.foodLogs.length = 0;
      this.dailyTargets.length = 0;
      this.users.length = 0;
      this.calls = { dailyTargetFind: 0, dailyTargetFindOne: 0, aggregate: 0 };
      this.raceOnNextCreate = null;
    },
  };

  // ─── User ──────────────────────────────────────────────────────────────────
  mock.method(UserModel, 'findById', (id: unknown) =>
    chain(() => {
      const user = db.users.find(doc => same(doc._id, id));
      return user ? clone(user) : null;
    })
  );

  // ─── FoodLog ───────────────────────────────────────────────────────────────
  const insertFoodLog = (input: Doc): Doc => {
    if (db.foodLogs.some(doc => same(doc.userId, input.userId) && doc.clientRequestId === input.clientRequestId)) {
      throw duplicateKeyError();
    }
    const now = new Date();
    const doc: Doc = {
      _id: new mongoose.Types.ObjectId(),
      status: 'eaten',
      ...clone(input),
      items: (input.items as Doc[]).map(item => ({ _id: new mongoose.Types.ObjectId(), ...clone(item) })),
      createdAt: now,
      updatedAt: now,
    };
    db.foodLogs.push(doc);
    return doc;
  };

  mock.method(FoodLogModel, 'findOne', (filter: Filter) =>
    chain(() => {
      const doc = db.foodLogs.find(item => matches(item, filter));
      return doc ? clone(doc) : null;
    })
  );
  mock.method(FoodLogModel, 'find', (filter: Filter) =>
    chain(sort => {
      const found = db.foodLogs.filter(item => matches(item, filter));
      return clone(sort ? sortDocs(found, sort) : found);
    })
  );
  mock.method(FoodLogModel, 'create', async (input: Doc) => {
    if (db.raceOnNextCreate) {
      const winner = db.raceOnNextCreate;
      db.raceOnNextCreate = null;
      insertFoodLog(winner);
    }
    const doc = insertFoodLog(input);
    return { toObject: () => clone(doc) };
  });
  mock.method(FoodLogModel, 'findOneAndUpdate', (filter: Filter, update: { $set?: Doc }) =>
    chain(() => {
      const doc = db.foodLogs.find(item => matches(item, filter));
      if (!doc) return null;
      const set = clone(update.$set ?? {});
      if (Array.isArray(set.items)) {
        set.items = (set.items as Doc[]).map(item => ({ _id: new mongoose.Types.ObjectId(), ...item }));
      }
      Object.assign(doc, set, { updatedAt: new Date() });
      return clone(doc);
    })
  );
  mock.method(FoodLogModel, 'deleteOne', async (filter: Filter) => {
    const index = db.foodLogs.findIndex(item => matches(item, filter));
    if (index === -1) return { deletedCount: 0 };
    db.foodLogs.splice(index, 1);
    return { deletedCount: 1 };
  });
  mock.method(FoodLogModel, 'aggregate', async (pipeline: Array<Record<string, Doc>>) => {
    db.calls.aggregate += 1;
    const [matchStage, groupStage] = pipeline;
    if (!matchStage?.$match || !groupStage?.$group || pipeline.length !== 2) {
      throw new Error('fake: aggregate só aceita [$match, $group]');
    }
    if (!(matchStage.$match.userId instanceof mongoose.Types.ObjectId)) {
      // No Mongo real o aggregate NÃO converte string em ObjectId.
      throw new Error('fake: userId do $match precisa ser ObjectId');
    }
    const group = groupStage.$group as Record<string, unknown>;
    if (group._id !== '$localDate') throw new Error('fake: agrupar só por $localDate');
    const rows = new Map<string, Doc>();
    for (const doc of db.foodLogs.filter(item => matches(item, matchStage.$match as Filter))) {
      const key = String(doc.localDate);
      const row = rows.get(key) ?? { _id: key };
      for (const [field, spec] of Object.entries(group)) {
        if (field === '_id') continue;
        const source = (spec as { $sum: unknown }).$sum;
        const value =
          source === 1 ? 1 : Number((doc.totals as Doc)[String(source).replace('$totals.', '')] ?? 0);
        row[field] = Number(row[field] ?? 0) + value;
      }
      rows.set(key, row);
    }
    return [...rows.values()];
  });

  // ─── DailyTarget ───────────────────────────────────────────────────────────
  mock.method(DailyTargetModel, 'findOne', (filter: Filter) => {
    db.calls.dailyTargetFindOne += 1;
    return chain(sort => {
      const found = db.dailyTargets.filter(item => matches(item, filter));
      const [first] = sort ? sortDocs(found, sort) : found;
      return first ? clone(first) : null;
    });
  });
  mock.method(DailyTargetModel, 'find', (filter: Filter) => {
    db.calls.dailyTargetFind += 1;
    return chain(sort => {
      const found = db.dailyTargets.filter(item => matches(item, filter));
      return clone(sort ? sortDocs(found, sort) : found);
    });
  });
  mock.method(
    DailyTargetModel,
    'updateOne',
    async (filter: Filter, update: { $set?: Doc; $setOnInsert?: Doc }, options?: { upsert?: boolean }) => {
      const doc = db.dailyTargets.find(item => matches(item, filter));
      if (doc) {
        Object.assign(doc, clone(update.$set ?? {}), { updatedAt: new Date() });
        return { matchedCount: 1, upsertedCount: 0 };
      }
      if (!options?.upsert) return { matchedCount: 0, upsertedCount: 0 };
      db.dailyTargets.push({
        ...clone(filter),
        source: 'user_profile',
        carbs: null,
        goal: null,
        ...clone(update.$setOnInsert ?? {}),
        ...clone(update.$set ?? {}),
        updatedAt: new Date(),
      });
      return { matchedCount: 0, upsertedCount: 1 };
    }
  );
  mock.method(DailyTargetModel, 'updateMany', async (filter: Filter, update: { $set?: Doc }) => {
    const found = db.dailyTargets.filter(item => matches(item, filter));
    for (const doc of found) Object.assign(doc, clone(update.$set ?? {}), { updatedAt: new Date() });
    return { matchedCount: found.length };
  });

  return db;
}
