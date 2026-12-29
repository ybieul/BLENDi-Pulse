// CP-N1.1 — Banco em memória para os testes do contador de calorias
// (FoodLog, DailyTarget e o User da meta). Só o subconjunto de consultas que
// os serviços usam: igualdade, $gt/$gte/$lt/$lte/$in/$nin/$ne, sort,
// $set/$setOnInsert com upsert, índices únicos e o aggregate $match+$group
// do histórico. Não é código de produção (só os testes importam).
//
// CP-N1.2 — também o BlendLog (índice único parcial userId+clientRequestId),
// o índice único parcial userId+blendLogId do FoodLog, countDocuments,
// exists, deleteMany, create em lista com sessão, o User do blend
// (blendCount/streak) e TRANSAÇÃO com desfazer de verdade: o que uma
// transação gravou some se ela falhar.
//
// CP-N1.3 — também HydrationLog (índice único parcial userId+clientRequestId,
// find com skip/limit, countDocuments e o aggregate $match+$group por
// localDate) e SupplementLog (aggregate por logDate).
//
// CP-N1.4a — também ActivityDay (índice único userId+localDate, find com
// sort/limit, upsert, deleteOne), exists em todas as coleções de registro,
// $or no filtro, updateOne do User (streak com streakRevision) e exec().
//
// CP-N1.4b — também XPLog (índice único userId+xpType+logDate, insertOne,
// find, findOneAndDelete), DailyMission (findOne), SupplementLog (find),
// findOneAndUpdate do User com $inc ou pipeline ($max/$subtract/$ifNull do
// revokeXP), caminho com ponto ('lastLevelUp.level') e $exists no filtro.
//
// CP-N1.4c — também WeeklyReport (find com sort/limit, findOne, exists,
// create com índice único userId+weekStartDate, updateOne com $set/$unset,
// updateMany), DailyMission (find), $type: 'date' e datas comparadas pelo
// valor (o staleAt lido precisa casar até o milissegundo).
//
// CP-N1.5 — aggregate do BlendLog do histórico de blends ($match + $facet,
// agrupando pelo localDate gravado).
//
// CP-N2.1 — updateOne do BlendLog (porção) e deleteOne do HydrationLog.
//
// CP-N3.3 (S15) — marcação da dieta: o índice único PARCIAL
// (userId, dietMealId, localDate) com source 'diet_plan' e dietMealId texto,
// conferido no create, no insertMany E no findOneAndUpdate; E11000 com
// keyPattern (o serviço separa o índice que colidiu); $type 'string'/'objectId',
// $not, campo-lista casando por elemento (markRequestIds), findOne com sort, e
// $unset/$push com $each/$slice no findOneAndUpdate. Registros das origens
// novas (diet_plan, user_food, saved_meal) passam pela validação REAL do
// Mongoose ao serem gravados.
//
// CP-N4.2 — DietPlan.find (versões do Progresso; o fake da dieta, instalado
// depois, substitui), aggregate do SupplementLog agrupado por supplementId
// com $min (migração do addedAt), updateOne do User com arrayFilters
// ('supplementStack.$[s0].addedAt') e contagem de find por coleção.
import { mock } from 'node:test';

import mongoose from 'mongoose';

import { ActivityDayModel } from '../models/ActivityDay';
import { BlendLogModel } from '../models/BlendLog';
import { DailyMissionModel } from '../models/DailyMission';
import { DailyTargetModel } from '../models/DailyTarget';
import { DietPlanModel } from '../models/DietPlan';
import { DIET_MARK_UNIQUE_INDEX_NAME, FoodLogModel } from '../models/FoodLog';
import { HydrationLogModel } from '../models/HydrationLog';
import { SupplementLogModel } from '../models/SupplementLog';
import { UserModel } from '../models/User';
import { WeeklyReportModel } from '../models/WeeklyReport';
import { XPLogModel } from '../models/XPLog';

type Doc = Record<string, unknown>;
type Filter = Record<string, unknown>;

const same = (a: unknown, b: unknown) =>
  (a == null && b == null) ||
  (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : String(a) === String(b));

// Datas e números comparam pelo valor; ObjectId e texto, como texto (o hex
// do ObjectId começa pela hora de criação, como no Mongo).
function comparable(value: unknown): number | string {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return String(value);
}

function compare(value: unknown, arg: unknown): number {
  const a = comparable(value);
  const b = comparable(arg);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (
    condition &&
    typeof condition === 'object' &&
    !(condition instanceof mongoose.Types.ObjectId) &&
    !(condition instanceof Date)
  ) {
    return Object.entries(condition as Record<string, unknown>).every(([op, arg]) => {
      switch (op) {
        case '$gt': return value != null && compare(value, arg) > 0;
        case '$gte': return value != null && compare(value, arg) >= 0;
        case '$lt': return value != null && compare(value, arg) < 0;
        case '$lte': return value != null && compare(value, arg) <= 0;
        case '$in': return (arg as unknown[]).some(item => same(item, value));
        case '$nin': return !(arg as unknown[]).some(item => same(item, value));
        case '$ne': return !same(value, arg);
        // CP-N3.3 — { $eq: x, $type: 'string' } (igualdade casada com o filtro parcial do índice).
        case '$eq': return Array.isArray(value) ? value.some(item => same(item, arg)) : value !== undefined && same(value, arg);
        case '$exists': return (value !== undefined) === Boolean(arg);
        case '$type':
          if (arg === 'date') return value instanceof Date;
          if (arg === 'string') return typeof value === 'string';
          if (arg === 'objectId') return value instanceof mongoose.Types.ObjectId;
          throw new Error(`fake: $type não suportado ${String(arg)}`);
        // CP-N3.3 — { $not: { $gt: x } }: casa campo ausente ou ≤ x (como o Mongo).
        case '$not': return !matchesCondition(value, arg);
        default: throw new Error(`fake: operador não suportado ${op}`);
      }
    });
  }
  // CP-N3.3 — campo-lista casa se ALGUM elemento é igual (markRequestIds).
  if (Array.isArray(value)) return value.some(item => same(item, condition));
  return same(value, condition);
}

/** Valor de um campo, com caminho de ponto ('lastLevelUp.level'). */
function readPath(doc: Doc, key: string): unknown {
  return key.split('.').reduce<unknown>(
    (value, part) => (value && typeof value === 'object' ? (value as Doc)[part] : undefined),
    doc
  );
}

export function matches(doc: Doc, filter: Filter): boolean {
  return Object.entries(filter).every(([key, condition]) =>
    key === '$or'
      ? (condition as Filter[]).some(option => matches(doc, option))
      : matchesCondition(readPath(doc, key), condition)
  );
}

/** Expressão de pipeline do update (só o que o revokeXP usa). */
function evaluateExpression(doc: Doc, expression: unknown): unknown {
  if (typeof expression === 'string' && expression.startsWith('$')) return readPath(doc, expression.slice(1));
  if (expression && typeof expression === 'object' && !Array.isArray(expression)) {
    const [[op, args]] = Object.entries(expression as Record<string, unknown[]>);
    const values = (args ?? []).map(arg => evaluateExpression(doc, arg));
    switch (op) {
      case '$max': return Math.max(...values.map(Number));
      case '$subtract': return Number(values[0]) - Number(values[1]);
      case '$ifNull': return values[0] ?? values[1];
      default: throw new Error(`fake: expressão não suportada ${op}`);
    }
  }
  return expression;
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
  let skipCount = 0;
  let limitCount: number | undefined;
  // CP-N1.3: skip/limit (paginação do histórico de água) só em listas.
  const run = () => {
    const value = resolve(sortSpec);
    if (!Array.isArray(value)) return value;
    return value.slice(skipCount, limitCount === undefined ? undefined : skipCount + limitCount) as T;
  };
  const query = {
    sort(spec: Record<string, 1 | -1>) { sortSpec = spec; return query; },
    select() { return query; },
    session() { return query; },
    skip(count: number) { skipCount = count; return query; },
    limit(count: number) { limitCount = count; return query; },
    // CP-N1.4c: .lean().exec() (o job do relatório).
    lean() { const result = Promise.resolve(run()); return Object.assign(result, { exec: () => result }); },
    exec() { return Promise.resolve(run()); },
    then(onFulfilled: (value: T) => unknown, onRejected?: (reason: unknown) => unknown) {
      return Promise.resolve().then(run).then(onFulfilled, onRejected);
    },
  };
  return query;
}

/** CP-N3.3 — com keyPattern (só os NOMES dos campos do índice), como o driver. */
function duplicateKeyError(keys: readonly string[] = []): Error {
  return Object.assign(new Error('E11000 duplicate key error'), {
    code: 11000,
    name: 'MongoServerError',
    ...(keys.length > 0 && { keyPattern: Object.fromEntries(keys.map(key => [key, 1])) }),
  });
}

/**
 * CP-N3.3 — O E11000 do insertMany como o driver manda (MongoBulkWriteError,
 * mongodb 6 lib/bulk/common.js): SEM keyPattern/keyValue, só
 * writeErrors[{ index, code, errmsg }] com o NOME do índice no errmsg.
 */
function bulkDuplicateKeyError(error: unknown, index: number): unknown {
  const keyPattern = (error as { keyPattern?: Record<string, number> } | null)?.keyPattern;
  if ((error as { code?: unknown } | null)?.code !== 11000 || !keyPattern) return error;
  const keys = Object.keys(keyPattern);
  const indexName = keys.includes('dietMealId') ? DIET_MARK_UNIQUE_INDEX_NAME : keys.map(key => `${key}_1`).join('_');
  const errmsg = `E11000 duplicate key error collection: test.foodlogs index: ${indexName} dup key: { }`;
  return Object.assign(new Error(errmsg), {
    name: 'MongoBulkWriteError',
    code: 11000,
    writeErrors: [{ index, code: 11000, errmsg }],
  });
}

export interface FakeDb {
  foodLogs: Doc[];
  dailyTargets: Doc[];
  users: Doc[];
  /** CP-N1.2 */
  blendLogs: Doc[];
  /** CP-N1.3 */
  hydrationLogs: Doc[];
  supplementLogs: Doc[];
  /** CP-N1.4a */
  activityDays: Doc[];
  /** CP-N1.4b */
  xpLogs: Doc[];
  dailyMissions: Doc[];
  /** CP-N1.4c */
  weeklyReports: Doc[];
  /** CP-N4.2 — versões da dieta (só leitura: DietPlan.find). */
  dietPlans: Doc[];
  /** CP-N1.4c — roda uma vez antes do próximo WeeklyReport.updateOne (corrida simulada). */
  beforeNextReportUpdate: (() => void) | null;
  /** Chamadas de updateOne/updateMany/aggregate (para conferir quantas consultas). */
  calls: {
    dailyTargetFind: number;
    dailyTargetFindOne: number;
    aggregate: number;
    /** CP-N1.2 */
    transactions: number;
    blendCountInc: number;
    streakUpdates: number;
    /** CP-N1.3 */
    hydrationAggregate: number;
    supplementAggregate: number;
    /** CP-N4.2 — find por coleção (quantas consultas o histórico faz). */
    foodLogFind: number;
    dietPlanFind: number;
    userFindById: number;
    userUpdateOne: number;
    supplementLogFind: number;
    /** CP-N4.5 — findOne do FoodLog e o aggregate da última opção comida. */
    foodLogFindOne: number;
    foodLogLastEatenAggregate: number;
  };
  /** Próximo create do FoodLog falha com chave duplicada DEPOIS de outro gravar (corrida). */
  raceOnNextCreate: Doc | null;
  /** CP-N1.2 — próximo create do BlendLog: outro envio grava este antes (corrida). */
  raceOnNextBlendCreate: Doc | null;
  /** CP-N1.2 — próximo create do FoodLog lança este erro (falha forçada). */
  failNextFoodLogCreate: Error | null;
  reset(): void;
}

const emptyCalls = () => ({
  dailyTargetFind: 0,
  dailyTargetFindOne: 0,
  aggregate: 0,
  transactions: 0,
  blendCountInc: 0,
  streakUpdates: 0,
  hydrationAggregate: 0,
  supplementAggregate: 0,
  foodLogFind: 0,
  dietPlanFind: 0,
  userFindById: 0,
  userUpdateOne: 0,
  supplementLogFind: 0,
  foodLogFindOne: 0,
  foodLogLastEatenAggregate: 0,
});

export function installNutritionFakes(): FakeDb {
  const db: FakeDb = {
    foodLogs: [],
    dailyTargets: [],
    users: [],
    blendLogs: [],
    hydrationLogs: [],
    supplementLogs: [],
    activityDays: [],
    xpLogs: [],
    dailyMissions: [],
    weeklyReports: [],
    dietPlans: [],
    beforeNextReportUpdate: null,
    calls: emptyCalls(),
    raceOnNextCreate: null,
    raceOnNextBlendCreate: null,
    failNextFoodLogCreate: null,
    reset() {
      this.foodLogs.length = 0;
      this.dailyTargets.length = 0;
      this.users.length = 0;
      this.blendLogs.length = 0;
      this.hydrationLogs.length = 0;
      this.supplementLogs.length = 0;
      this.activityDays.length = 0;
      this.xpLogs.length = 0;
      this.dailyMissions.length = 0;
      this.weeklyReports.length = 0;
      this.dietPlans.length = 0;
      this.beforeNextReportUpdate = null;
      this.calls = emptyCalls();
      this.raceOnNextCreate = null;
      this.raceOnNextBlendCreate = null;
      this.failNextFoodLogCreate = null;
    },
  };

  // ─── Transação (CP-N1.2): desfaz tudo o que a transação gravou se falhar ──
  // O que "outro envio" confirmou no meio (corrida) não é desta transação e
  // sobrevive ao desfazer.
  const committedByOthers: Array<{ list: Doc[]; doc: Doc }> = [];
  mock.method(mongoose.connection, 'startSession', async () => ({
    async withTransaction(work: () => Promise<unknown>) {
      db.calls.transactions += 1;
      const snapshot = {
        foodLogs: clone(db.foodLogs),
        blendLogs: clone(db.blendLogs),
        dailyTargets: clone(db.dailyTargets),
      };
      try {
        await work();
      } catch (error) {
        db.foodLogs.splice(0, db.foodLogs.length, ...snapshot.foodLogs);
        db.blendLogs.splice(0, db.blendLogs.length, ...snapshot.blendLogs);
        db.dailyTargets.splice(0, db.dailyTargets.length, ...snapshot.dailyTargets);
        for (const { list, doc } of committedByOthers) list.push(doc);
        throw error;
      } finally {
        committedByOthers.length = 0;
      }
    },
    async endSession() {},
  }));

  // ─── User ──────────────────────────────────────────────────────────────────
  mock.method(UserModel, 'findById', (id: unknown) => {
    db.calls.userFindById += 1;
    return chain(() => {
      const user = db.users.find(doc => same(doc._id, id));
      return user ? clone(user) : null;
    });
  });
  mock.method(UserModel, 'find', (filter: Filter) =>
    chain(() => clone(db.users.filter(item => matches(item, filter))))
  );
  // CP-N1.2 — blendCount ($inc). CP-N1.4a — streak: $inc streakRevision
  // (findByIdAndUpdate) e a gravação condicional (updateOne). streakUpdates
  // conta as gravações de currentStreak.
  const applyUserUpdate = (user: Doc, update: unknown, options?: { arrayFilters?: Filter[] }) => {
    const record = update as { $inc?: Doc; $max?: Doc; $set?: Doc; $unset?: Doc; $pull?: Record<string, Filter> };
    if (record.$inc?.blendCount) db.calls.blendCountInc += 1;
    if (record.$set && 'currentStreak' in record.$set) db.calls.streakUpdates += 1;
    for (const [key, value] of Object.entries(record.$inc ?? {})) user[key] = Number(user[key] ?? 0) + Number(value);
    for (const [key, value] of Object.entries(record.$set ?? {})) {
      // CP-N4.2 — 'lista.$[nome].campo' com arrayFilters: grava em cada
      // elemento que casa com o filtro de `nome`.
      const positional = /^([^.]+)\.\$\[([^\]]+)\]\.(.+)$/.exec(key);
      if (positional) {
        const [, listKey, name, field] = positional as unknown as [string, string, string, string];
        const filter = (options?.arrayFilters ?? []).find(item => Object.keys(item).some(path => path.startsWith(`${name}.`)));
        if (!filter) throw new Error(`fake: arrayFilters sem o filtro de ${name}`);
        const elementFilter = Object.fromEntries(Object.entries(filter).map(([path, cond]) => [path.slice(name.length + 1), cond]));
        for (const element of (user[listKey] as Doc[] | undefined) ?? []) {
          if (matches(element, elementFilter)) element[field] = clone(value);
        }
        continue;
      }
      // CP-N4.0 — caminho de ponto ('lastLevelUp.awardedAt') grava no subdocumento, como o Mongo.
      const parts = key.split('.');
      let target = user;
      for (const part of parts.slice(0, -1)) {
        if (!target[part] || typeof target[part] !== 'object') target[part] = {};
        target = target[part] as Doc;
      }
      target[parts[parts.length - 1] as string] = clone(value);
    }
    for (const [key, value] of Object.entries(record.$max ?? {})) user[key] = Math.max(Number(user[key] ?? 0), Number(value));
    for (const key of Object.keys(record.$unset ?? {})) delete user[key];
    // CP-N1.4c — $pull de item de lista (DELETE /supplement-stack/:id).
    for (const [key, filter] of Object.entries(record.$pull ?? {})) {
      user[key] = ((user[key] as Doc[] | undefined) ?? []).filter(item => !matches(item, filter));
    }
  };
  mock.method(UserModel, 'findByIdAndUpdate', (id: unknown, update: unknown) =>
    chain(() => {
      const user = db.users.find(doc => same(doc._id, id));
      if (!user) return null;
      applyUserUpdate(user, update);
      return clone(user);
    })
  );
  // CP-N1.4b — awardXP ($inc totalXP) e revokeXP (pipeline que trava em 0).
  mock.method(UserModel, 'findOneAndUpdate', (filter: Filter, update: unknown) =>
    chain(() => {
      const user = db.users.find(doc => matches(doc, filter));
      if (!user) return null;
      if (Array.isArray(update)) {
        for (const stage of update as Array<{ $set: Doc }>) {
          for (const [key, expression] of Object.entries(stage.$set)) user[key] = evaluateExpression(user, expression);
        }
      } else {
        applyUserUpdate(user, update);
      }
      return clone(user);
    })
  );
  mock.method(UserModel, 'updateOne', (filter: Filter, update: unknown, options?: { arrayFilters?: Filter[] }) => {
    db.calls.userUpdateOne += 1;
    return chain(() => {
      const user = db.users.find(doc => matches(doc, filter));
      if (!user) return { matchedCount: 0, modifiedCount: 0 };
      applyUserUpdate(user, update, options);
      return { matchedCount: 1, modifiedCount: 1 };
    });
  });

  // ─── XPLog e DailyMission (CP-N1.4b) ───────────────────────────────────────
  mock.method(XPLogModel, 'insertOne', async (input: Doc) => {
    if (db.xpLogs.some(doc => same(doc.userId, input.userId) && doc.xpType === input.xpType && doc.logDate === input.logDate)) {
      throw duplicateKeyError();
    }
    const doc: Doc = {
      _id: new mongoose.Types.ObjectId(),
      ...clone(input),
      userId: new mongoose.Types.ObjectId(String(input.userId)),
      createdAt: new Date(),
    };
    db.xpLogs.push(doc);
    return clone(doc);
  });
  mock.method(XPLogModel, 'find', (filter: Filter) =>
    chain(() => clone(db.xpLogs.filter(item => matches(item, filter))))
  );
  mock.method(XPLogModel, 'findOneAndDelete', (filter: Filter) =>
    chain(() => {
      const index = db.xpLogs.findIndex(item => matches(item, filter));
      if (index === -1) return null;
      const [removed] = db.xpLogs.splice(index, 1);
      return clone(removed);
    })
  );
  mock.method(DailyMissionModel, 'findOne', (filter: Filter) =>
    chain(() => {
      const doc = db.dailyMissions.find(item => matches(item, filter));
      return doc ? clone(doc) : null;
    })
  );

  mock.method(DailyMissionModel, 'find', (filter: Filter) =>
    chain(() => clone(db.dailyMissions.filter(item => matches(item, filter))))
  );

  // ─── WeeklyReport (CP-N1.4c) ───────────────────────────────────────────────
  const applyReportUpdate = (doc: Doc, update: { $set?: Doc; $unset?: Doc }) => {
    for (const [key, value] of Object.entries(update.$set ?? {})) doc[key] = clone(value);
    for (const key of Object.keys(update.$unset ?? {})) delete doc[key];
  };
  mock.method(WeeklyReportModel, 'find', (filter: Filter) =>
    chain(sort => {
      const found = db.weeklyReports.filter(item => matches(item, filter));
      return clone(sort ? sortDocs(found, sort) : found);
    })
  );
  mock.method(WeeklyReportModel, 'findOne', (filter: Filter) =>
    chain(() => {
      const doc = db.weeklyReports.find(item => matches(item, filter));
      return doc ? clone(doc) : null;
    })
  );
  mock.method(WeeklyReportModel, 'exists', (filter: Filter) =>
    chain(() => {
      const doc = db.weeklyReports.find(item => matches(item, filter));
      return doc ? { _id: doc._id } : null;
    })
  );
  mock.method(WeeklyReportModel, 'create', async (input: Doc) => {
    if (db.weeklyReports.some(doc => same(doc.userId, input.userId) && doc.weekStartDate === input.weekStartDate)) {
      throw duplicateKeyError();
    }
    // Valida como o Mongoose (o schema recusa adesão > 1, dia fora de 0–7...).
    const error = new WeeklyReportModel(input).validateSync();
    if (error) throw error;
    const doc: Doc = { _id: new mongoose.Types.ObjectId(), ...clone(input), createdAt: new Date() };
    db.weeklyReports.push(doc);
    return { toObject: () => clone(doc) };
  });
  mock.method(WeeklyReportModel, 'updateOne', async (filter: Filter, update: { $set?: Doc; $unset?: Doc }) => {
    const hook = db.beforeNextReportUpdate;
    db.beforeNextReportUpdate = null;
    hook?.();
    const doc = db.weeklyReports.find(item => matches(item, filter));
    if (!doc) return { matchedCount: 0, modifiedCount: 0 };
    applyReportUpdate(doc, update);
    return { matchedCount: 1, modifiedCount: 1 };
  });
  mock.method(WeeklyReportModel, 'updateMany', async (filter: Filter, update: { $set?: Doc; $unset?: Doc }) => {
    const found = db.weeklyReports.filter(item => matches(item, filter));
    for (const doc of found) applyReportUpdate(doc, update);
    return { matchedCount: found.length, modifiedCount: found.length };
  });

  // ─── ActivityDay (CP-N1.4a) ────────────────────────────────────────────────
  mock.method(ActivityDayModel, 'find', (filter: Filter) =>
    chain(sort => {
      const found = db.activityDays.filter(item => matches(item, filter));
      return clone(sort ? sortDocs(found, sort) : found);
    })
  );
  mock.method(ActivityDayModel, 'exists', (filter: Filter) =>
    chain(() => {
      const doc = db.activityDays.find(item => matches(item, filter));
      return doc ? { _id: doc._id } : null;
    })
  );
  mock.method(
    ActivityDayModel,
    'updateOne',
    async (filter: Filter, update: { $setOnInsert?: Doc }, options?: { upsert?: boolean }) => {
      if (db.activityDays.some(item => matches(item, filter))) return { matchedCount: 1, upsertedCount: 0 };
      if (!options?.upsert) return { matchedCount: 0, upsertedCount: 0 };
      db.activityDays.push({
        _id: new mongoose.Types.ObjectId(),
        ...clone(update.$setOnInsert ?? {}),
        userId: new mongoose.Types.ObjectId(String(filter.userId)),
        localDate: filter.localDate,
        createdAt: new Date(),
      });
      return { matchedCount: 0, upsertedCount: 1 };
    }
  );
  mock.method(ActivityDayModel, 'deleteOne', async (filter: Filter) => {
    const index = db.activityDays.findIndex(item => matches(item, filter));
    if (index === -1) return { deletedCount: 0 };
    db.activityDays.splice(index, 1);
    return { deletedCount: 1 };
  });

  // ─── BlendLog (CP-N1.2) ────────────────────────────────────────────────────
  const insertBlendLog = (input: Doc): Doc => {
    if (
      typeof input.clientRequestId === 'string' &&
      db.blendLogs.some(doc => same(doc.userId, input.userId) && doc.clientRequestId === input.clientRequestId)
    ) {
      throw duplicateKeyError();
    }
    const doc: Doc = {
      _id: new mongoose.Types.ObjectId(),
      portionFraction: 1,
      ...clone(input),
      userId: new mongoose.Types.ObjectId(String(input.userId)),
      createdAt: (input.createdAt as Date | undefined) ?? new Date(),
    };
    db.blendLogs.push(doc);
    return doc;
  };

  mock.method(BlendLogModel, 'create', async (input: Doc | Doc[]) => {
    const list = Array.isArray(input) ? input : [input];
    if (db.raceOnNextBlendCreate) {
      const winner = db.raceOnNextBlendCreate;
      db.raceOnNextBlendCreate = null;
      const stored = insertBlendLog(winner);
      committedByOthers.push({ list: db.blendLogs, doc: stored });
      // O outro envio também gravou o FoodLog dele (mesma transação).
      const storedFoodLog = insertFoodLog({
        userId: stored.userId,
        localDate: stored.localDate,
        mealSlot: 'other',
        source: 'blend',
        status: 'eaten',
        items: [{ name: 'Blend', calories: 0, protein: 0, carbs: 0, fat: 0 }],
        totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
        clientRequestId: stored.clientRequestId,
        blendLogId: stored._id,
      });
      committedByOthers.push({ list: db.foodLogs, doc: storedFoodLog });
    }
    const docs = list.map(item => {
      const doc = insertBlendLog(item);
      return { ...clone(doc), toObject: () => clone(doc) };
    });
    return Array.isArray(input) ? docs : docs[0];
  });
  mock.method(BlendLogModel, 'findOne', (filter: Filter) =>
    chain(sort => {
      const found = db.blendLogs.filter(item => matches(item, filter));
      const [first] = sort ? sortDocs(found, sort) : found;
      return first ? clone(first) : null;
    })
  );
  mock.method(BlendLogModel, 'find', (filter: Filter) =>
    chain(sort => {
      const found = db.blendLogs.filter(item => matches(item, filter));
      return clone(sort ? sortDocs(found, sort) : found);
    })
  );
  mock.method(BlendLogModel, 'exists', (filter: Filter) =>
    chain(() => {
      const doc = db.blendLogs.find(item => matches(item, filter));
      return doc ? { _id: doc._id } : null;
    })
  );
  mock.method(BlendLogModel, 'deleteOne', async (filter: Filter) => {
    const index = db.blendLogs.findIndex(item => matches(item, filter));
    if (index === -1) return { deletedCount: 0 };
    db.blendLogs.splice(index, 1);
    return { deletedCount: 1 };
  });
  // CP-N2.1 — PATCH da porção do blend: $set no BlendLog (com sessão).
  mock.method(BlendLogModel, 'updateOne', async (filter: Filter, update: { $set?: Doc }) => {
    const doc = db.blendLogs.find(item => matches(item, filter));
    if (!doc) return { matchedCount: 0, modifiedCount: 0 };
    Object.assign(doc, clone(update.$set ?? {}));
    return { matchedCount: 1, modifiedCount: 1 };
  });
  // CP-N1.5 — GET /blend-logs/history: [$match, $facet { summary, dailyBreakdown, total }]
  // agrupando pelo localDate gravado (só o que esse pipeline usa).
  mock.method(BlendLogModel, 'aggregate', async (pipeline: Array<Record<string, Doc>>) => {
    const [matchStage, facetStage] = pipeline;
    if (!matchStage?.$match || !facetStage?.$facet || pipeline.length !== 2) {
      throw new Error('fake: aggregate do BlendLog só aceita [$match, $facet]');
    }
    if (!(matchStage.$match.userId instanceof mongoose.Types.ObjectId)) {
      throw new Error('fake: userId do $match precisa ser ObjectId');
    }
    const dailyGroup = ((facetStage.$facet.dailyBreakdown as Array<Record<string, Doc>>)[0]?.$group ?? {}) as Doc;
    if (dailyGroup._id !== '$localDate') throw new Error('fake: dailyBreakdown só agrupa por $localDate');
    const rows = db.blendLogs.filter(item => matches(item, matchStage.$match as Filter));
    const total = (field: string) => rows.reduce((acc, row) => acc + Number(row[field] ?? 0), 0);
    const byDay = new Map<string, Doc[]>();
    for (const row of rows) byDay.set(String(row.localDate), [...(byDay.get(String(row.localDate)) ?? []), row]);
    const sumOf = (list: Doc[], field: string) => list.reduce((acc, row) => acc + Number(row[field] ?? 0), 0);
    return [
      {
        summary: rows.length
          ? [{ totalProtein: total('protein'), totalCarbs: total('carbs'), totalFat: total('fat'), totalCalories: total('calories'), blendCount: rows.length }]
          : [],
        dailyBreakdown: [...byDay.entries()]
          .sort(([a], [b]) => (a < b ? 1 : -1))
          .map(([date, list]) => ({ date, count: list.length, protein: sumOf(list, 'protein'), carbs: sumOf(list, 'carbs'), calories: sumOf(list, 'calories') })),
        total: rows.length ? [{ count: rows.length }] : [],
      },
    ];
  });

  // ─── FoodLog ───────────────────────────────────────────────────────────────
  /** CP-N3.3 — índice único parcial da marcação: só source 'diet_plan' com dietMealId texto. */
  const isDietMark = (doc: Doc) => doc.source === 'diet_plan' && typeof doc.dietMealId === 'string';
  const assertFoodLogUnique = (candidate: Doc) => {
    const others = db.foodLogs.filter(doc => doc !== candidate && !same(doc._id, candidate._id) && same(doc.userId, candidate.userId));
    if (others.some(doc => doc.clientRequestId === candidate.clientRequestId)) {
      throw duplicateKeyError(['userId', 'clientRequestId']);
    }
    // CP-N1.2 — índice único parcial (userId, blendLogId) só com ObjectId.
    if (
      candidate.blendLogId instanceof mongoose.Types.ObjectId &&
      others.some(doc => same(doc.blendLogId, candidate.blendLogId))
    ) {
      throw duplicateKeyError(['userId', 'blendLogId']);
    }
    if (
      isDietMark(candidate) &&
      others.some(doc => isDietMark(doc) && doc.dietMealId === candidate.dietMealId && doc.localDate === candidate.localDate)
    ) {
      throw duplicateKeyError(['userId', 'dietMealId', 'localDate']);
    }
  };
  /** CP-N3.3 — origens novas passam pela validação do Mongoose (tetos, enum, > 0). */
  const VALIDATED_SOURCES = new Set(['diet_plan', 'user_food', 'saved_meal']);
  const validateFoodLog = (doc: Doc) => {
    if (!VALIDATED_SOURCES.has(String(doc.source))) return;
    const error = new FoodLogModel(doc).validateSync();
    if (error) throw error;
  };

  const insertFoodLog = (input: Doc): Doc => {
    const now = new Date();
    const doc: Doc = {
      _id: new mongoose.Types.ObjectId(),
      status: 'eaten',
      ...clone(input),
      items: (input.items as Doc[]).map(item => ({ _id: new mongoose.Types.ObjectId(), ...clone(item) })),
      createdAt: now,
      updatedAt: now,
    };
    assertFoodLogUnique(doc);
    validateFoodLog(doc);
    db.foodLogs.push(doc);
    return doc;
  };

  mock.method(FoodLogModel, 'findOne', (filter: Filter) => {
    db.calls.foodLogFindOne += 1;
    return chain(sort => {
      const found = db.foodLogs.filter(item => matches(item, filter));
      // CP-N3.3 — com sort (a última opção comida), o primeiro na ordem pedida.
      const [doc] = sort ? sortDocs(found, sort) : found;
      return doc ? clone(doc) : null;
    });
  });
  mock.method(FoodLogModel, 'find', (filter: Filter) => {
    db.calls.foodLogFind += 1;
    return chain(sort => {
      const found = db.foodLogs.filter(item => matches(item, filter));
      return clone(sort ? sortDocs(found, sort) : found);
    });
  });
  // CP-N4.2 — versões da dieta do Progresso (o fake da dieta substitui quando instalado).
  mock.method(DietPlanModel, 'find', (filter: Filter) => {
    db.calls.dietPlanFind += 1;
    return chain(sort => {
      const found = db.dietPlans.filter(item => matches(item, filter));
      return clone(sort ? sortDocs(found, sort) : found);
    });
  });
  mock.method(FoodLogModel, 'create', async (input: Doc | Doc[]) => {
    if (db.failNextFoodLogCreate) {
      const failure = db.failNextFoodLogCreate;
      db.failNextFoodLogCreate = null;
      throw failure;
    }
    if (db.raceOnNextCreate) {
      const winner = db.raceOnNextCreate;
      db.raceOnNextCreate = null;
      insertFoodLog(winner);
    }
    // CP-N1.2: create([doc], { session }) devolve a lista.
    if (Array.isArray(input)) {
      return input.map(item => {
        const doc = insertFoodLog(item);
        return { toObject: () => clone(doc) };
      });
    }
    const doc = insertFoodLog(input);
    return { toObject: () => clone(doc) };
  });
  // CP-N2.3 — insertMany (cópia em lote, dentro da transação). Ordenado:
  // a primeira chave duplicada para o lote (a transação desfaz o resto).
  mock.method(FoodLogModel, 'insertMany', async (input: Doc[]) => {
    if (db.raceOnNextCreate) {
      const winner = db.raceOnNextCreate;
      db.raceOnNextCreate = null;
      committedByOthers.push({ list: db.foodLogs, doc: insertFoodLog(winner) });
    }
    return input.map((item, index) => {
      try {
        return insertFoodLog(item);
      } catch (error) {
        throw bulkDuplicateKeyError(error, index);
      }
    });
  });
  mock.method(FoodLogModel, 'countDocuments', (filter: Filter) =>
    chain(() => db.foodLogs.filter(item => matches(item, filter)).length)
  );
  mock.method(FoodLogModel, 'exists', (filter: Filter) =>
    chain(() => {
      const doc = db.foodLogs.find(item => matches(item, filter));
      return doc ? { _id: doc._id } : null;
    })
  );
  mock.method(FoodLogModel, 'deleteMany', async (filter: Filter) => {
    const before = db.foodLogs.length;
    const kept = db.foodLogs.filter(item => !matches(item, filter));
    db.foodLogs.splice(0, db.foodLogs.length, ...kept);
    return { deletedCount: before - kept.length };
  });
  mock.method(
    FoodLogModel,
    'findOneAndUpdate',
    (filter: Filter, update: { $set?: Doc; $unset?: Doc; $push?: Record<string, { $each: unknown[]; $slice?: number }> }) =>
      chain(() => {
        const index = db.foodLogs.findIndex(item => matches(item, filter));
        if (index === -1) return null;
        const current = db.foodLogs[index] as Doc;
        const next = clone(current);
        const set = clone(update.$set ?? {});
        if (Array.isArray(set.items)) {
          set.items = (set.items as Doc[]).map(item => ({ _id: new mongoose.Types.ObjectId(), ...item }));
        }
        Object.assign(next, set, { updatedAt: new Date() });
        for (const key of Object.keys(update.$unset ?? {})) delete next[key];
        // CP-N3.3 — $push { $each, $slice: -n } (markRequestIds).
        for (const [key, spec] of Object.entries(update.$push ?? {})) {
          const list = [...((next[key] as unknown[] | undefined) ?? []), ...clone(spec.$each)];
          next[key] = spec.$slice !== undefined && spec.$slice < 0 ? list.slice(spec.$slice) : list;
        }
        assertFoodLogUnique(next);
        validateFoodLog(next);
        // No lugar (testes guardam a referência do registro gravado).
        for (const key of Object.keys(current)) if (!(key in next)) delete current[key];
        Object.assign(current, next);
        return clone(current);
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
    // CP-N4.5 — a última opção comida de cada refeição: [$match, $sort, $group por $dietMealId com $first].
    if (pipeline.length === 3 && pipeline[1]?.$sort && pipeline[2]?.$group) {
      const [match, sortStage, group] = pipeline as [{ $match: Filter }, { $sort: Record<string, 1 | -1> }, { $group: Doc }];
      if (!(match.$match.userId instanceof mongoose.Types.ObjectId)) throw new Error('fake: userId do $match precisa ser ObjectId');
      if (group.$group._id !== '$dietMealId') throw new Error('fake: agrupar só por $dietMealId');
      db.calls.foodLogLastEatenAggregate += 1;
      const sorted = sortDocs(db.foodLogs.filter(item => matches(item, match.$match)), sortStage.$sort);
      const rows = new Map<string, Doc>();
      for (const doc of sorted) {
        const key = String(doc.dietMealId);
        if (rows.has(key)) continue;
        const row: Doc = { _id: key };
        for (const [field, spec] of Object.entries(group.$group)) {
          if (field === '_id') continue;
          const source = String((spec as { $first: string }).$first).replace('$', '');
          row[field] = doc[source] ?? null;
        }
        rows.set(key, row);
      }
      return [...rows.values()];
    }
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

  // ─── HydrationLog e SupplementLog (CP-N1.3) ───────────────────────────────
  /** aggregate [$match, $group] por um campo de dia, somando um campo (ou $ifNull). */
  const groupByDay = (list: Doc[], pipeline: Array<Record<string, Doc>>, dayField: string) => {
    const [matchStage, groupStage] = pipeline;
    if (!matchStage?.$match || !groupStage?.$group || pipeline.length !== 2) {
      throw new Error('fake: aggregate só aceita [$match, $group]');
    }
    if (!(matchStage.$match.userId instanceof mongoose.Types.ObjectId)) {
      throw new Error('fake: userId do $match precisa ser ObjectId');
    }
    const group = groupStage.$group as Record<string, unknown>;
    // CP-N4.2 — também por supplementId (primeiro registro de cada um, $min).
    const groupField = String(group._id).replace('$', '');
    if (groupField !== dayField && groupField !== 'supplementId') throw new Error('fake: agrupar só pelo campo de dia');
    const rows = new Map<string, Doc>();
    for (const doc of list.filter(item => matches(item, matchStage.$match as Filter))) {
      const key = String(doc[groupField]);
      const row = rows.get(key) ?? { _id: key };
      for (const [field, spec] of Object.entries(group)) {
        if (field === '_id') continue;
        if ('$min' in (spec as Doc)) {
          const value = doc[String((spec as { $min: string }).$min).replace('$', '')];
          if (row[field] === undefined || compare(value, row[field]) < 0) row[field] = value;
          continue;
        }
        const source = (spec as { $sum: unknown }).$sum;
        let value: number;
        if (typeof source === 'string') {
          value = Number(doc[source.replace('$', '')] ?? 0);
        } else {
          const [path, fallback] = (source as { $ifNull: [string, number] }).$ifNull;
          value = Number(doc[path.replace('$', '')] ?? fallback);
        }
        row[field] = Number(row[field] ?? 0) + value;
      }
      rows.set(key, row);
    }
    return [...rows.values()];
  };

  mock.method(HydrationLogModel, 'create', async (input: Doc) => {
    if (
      typeof input.clientRequestId === 'string' &&
      db.hydrationLogs.some(doc => same(doc.userId, input.userId) && doc.clientRequestId === input.clientRequestId)
    ) {
      throw duplicateKeyError();
    }
    const doc: Doc = {
      _id: new mongoose.Types.ObjectId(),
      ...clone(input),
      userId: new mongoose.Types.ObjectId(String(input.userId)),
      createdAt: new Date(),
    };
    db.hydrationLogs.push(doc);
    return { toObject: () => clone(doc) };
  });
  mock.method(HydrationLogModel, 'findOne', (filter: Filter) =>
    chain(() => {
      const doc = db.hydrationLogs.find(item => matches(item, filter));
      return doc ? clone(doc) : null;
    })
  );
  mock.method(HydrationLogModel, 'find', (filter: Filter) =>
    chain(sort => {
      const found = db.hydrationLogs.filter(item => matches(item, filter));
      return clone(sort ? sortDocs(found, sort) : found);
    })
  );
  // CP-N2.1 — DELETE /hydration-logs/:id.
  mock.method(HydrationLogModel, 'deleteOne', async (filter: Filter) => {
    const index = db.hydrationLogs.findIndex(item => matches(item, filter));
    if (index === -1) return { deletedCount: 0 };
    db.hydrationLogs.splice(index, 1);
    return { deletedCount: 1 };
  });
  mock.method(HydrationLogModel, 'exists', (filter: Filter) =>
    chain(() => {
      const doc = db.hydrationLogs.find(item => matches(item, filter));
      return doc ? { _id: doc._id } : null;
    })
  );
  mock.method(SupplementLogModel, 'find', (filter: Filter) => {
    db.calls.supplementLogFind += 1;
    return chain(() => clone(db.supplementLogs.filter(item => matches(item, filter))));
  });
  // CP-N4.0 — o check do suplemento (seed de demonstração): findOne + create
  // com o índice único { userId, supplementId, logDate }.
  // CP-N4.5 — sem .lean() (o check e o desmarcar do controller) devolve um
  // documento: save() grava os campos de volta e deleteOne() apaga.
  mock.method(SupplementLogModel, 'findOne', (filter: Filter) => {
    const query = chain(() => clone(db.supplementLogs.find(item => matches(item, filter)) ?? null));
    const asDocument = () => {
      const raw = db.supplementLogs.find(item => matches(item, filter));
      if (!raw) return null;
      const fields = () => Object.fromEntries(Object.entries(document).filter(([, value]) => typeof value !== 'function'));
      const document: Doc = {
        ...clone(raw),
        toObject: () => clone(fields()),
        save: async () => {
          Object.assign(raw, clone(fields()));
          return document;
        },
        deleteOne: async () => {
          const index = db.supplementLogs.indexOf(raw);
          if (index >= 0) db.supplementLogs.splice(index, 1);
          return { deletedCount: index >= 0 ? 1 : 0 };
        },
      };
      return document;
    };
    return Object.assign(query, {
      exec: () => Promise.resolve(asDocument()),
      then: (onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) =>
        Promise.resolve().then(asDocument).then(onFulfilled, onRejected),
    });
  });
  mock.method(SupplementLogModel, 'create', async (input: Doc) => {
    if (
      db.supplementLogs.some(
        doc => same(doc.userId, input.userId) && doc.supplementId === input.supplementId && doc.logDate === input.logDate
      )
    ) {
      throw duplicateKeyError(['userId', 'supplementId', 'logDate']);
    }
    const doc: Doc = {
      _id: new mongoose.Types.ObjectId(),
      ...clone(input),
      userId: new mongoose.Types.ObjectId(String(input.userId)),
      createdAt: new Date(),
    };
    db.supplementLogs.push(doc);
    return { ...clone(doc), toObject: () => clone(doc) };
  });
  // (CP-N1.5: o DELETE /supplement-stack/:id não apaga mais; fica para quem precisar.)
  mock.method(SupplementLogModel, 'deleteMany', async (filter: Filter) => {
    const before = db.supplementLogs.length;
    const kept = db.supplementLogs.filter(item => !matches(item, filter));
    db.supplementLogs.splice(0, db.supplementLogs.length, ...kept);
    return { deletedCount: before - kept.length };
  });
  mock.method(SupplementLogModel, 'exists', (filter: Filter) =>
    chain(() => {
      const doc = db.supplementLogs.find(item => matches(item, filter));
      return doc ? { _id: doc._id } : null;
    })
  );
  mock.method(HydrationLogModel, 'countDocuments', (filter: Filter) =>
    chain(() => db.hydrationLogs.filter(item => matches(item, filter)).length)
  );
  mock.method(HydrationLogModel, 'aggregate', async (pipeline: Array<Record<string, Doc>>) => {
    db.calls.hydrationAggregate += 1;
    return groupByDay(db.hydrationLogs, pipeline, 'localDate');
  });
  mock.method(SupplementLogModel, 'aggregate', async (pipeline: Array<Record<string, Doc>>) => {
    db.calls.supplementAggregate += 1;
    return groupByDay(db.supplementLogs, pipeline, 'logDate');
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
