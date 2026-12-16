// CP-N3.1 — Banco em memória para os testes de /user-foods, /saved-meals e
// /diet-plan (UserFood, SavedMeal, DietPlan e o User do plano). Não é código
// de produção (só os testes importam).
//
// • Toda gravação passa pela validação REAL do Mongoose (new Model(doc)
//   .validate()): defaults, tetos e enums do modelo valem no teste.
// • Índices únicos (parciais inclusive) lidos do PRÓPRIO schema
//   (Model.schema.indexes()): um E11000 aqui é o E11000 do banco.
// • Transação com desfazer de verdade: o que a transação gravou some se ela
//   falhar (o que uma "corrida" gravou no meio sobrevive).
// • Consultas: igualdade, $in/$lte/$lt/$gte/$gt/$ne/$exists/$type/$regex/$not,
//   sort (números, datas, ObjectId e texto), skip/limit, $set/$unset.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mock } from 'node:test';

import express from 'express';
import mongoose from 'mongoose';

import { DietPlanModel } from '../models/DietPlan';
import { SavedMealModel } from '../models/SavedMeal';
import { UserModel } from '../models/User';
import { UserFoodModel } from '../models/UserFood';

type Doc = Record<string, unknown>;
type Filter = Record<string, unknown>;
type AnyModel = mongoose.Model<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !(value instanceof mongoose.Types.ObjectId) &&
    !(value instanceof Date) &&
    !(value instanceof RegExp) &&
    !Array.isArray(value)
  );
}

const same = (a: unknown, b: unknown) =>
  (a == null && b == null) ||
  (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a != null && b != null && String(a) === String(b));

function comparable(value: unknown): number | string {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return String(value);
}

function compare(a: unknown, b: unknown): number {
  const x = comparable(a);
  const y = comparable(b);
  if (x < y) return -1;
  if (x > y) return 1;
  return 0;
}

function toRegExp(arg: unknown): RegExp {
  return arg instanceof RegExp ? arg : new RegExp(String(arg));
}

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (condition instanceof RegExp) return typeof value === 'string' && condition.test(value);
  if (!isPlainObject(condition)) return same(value, condition);
  return Object.entries(condition).every(([op, arg]) => {
    switch (op) {
      case '$gt': return value != null && compare(value, arg) > 0;
      case '$gte': return value != null && compare(value, arg) >= 0;
      case '$lt': return value != null && compare(value, arg) < 0;
      case '$lte': return value != null && compare(value, arg) <= 0;
      case '$in': return (arg as unknown[]).some(item => same(item, value));
      case '$ne': return !same(value, arg);
      case '$exists': return (value !== undefined) === Boolean(arg);
      case '$type': return arg === 'string' ? typeof value === 'string' : arg === 'objectId' ? value instanceof mongoose.Types.ObjectId : false;
      case '$regex': return typeof value === 'string' && toRegExp(arg).test(value);
      case '$not': return !matchesCondition(value, arg);
      default: throw new Error(`fake: operador não suportado ${op}`);
    }
  });
}

export function matchesFilter(doc: Doc, filter: Filter): boolean {
  return Object.entries(filter).every(([key, condition]) => matchesCondition(doc[key], condition));
}

// Cópia profunda que mantém ObjectId e Date.
function clone<T>(value: T): T {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (Array.isArray(value)) return value.map(item => clone(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)])) as T;
  }
  return value;
}

function sortDocs(docs: Doc[], spec: Record<string, 1 | -1> | undefined): Doc[] {
  if (!spec) return docs;
  const keys = Object.entries(spec);
  return [...docs].sort((a, b) => {
    for (const [key, direction] of keys) {
      const result = compare(a[key], b[key]);
      if (result !== 0) return result * direction;
    }
    return 0;
  });
}

function chain<T>(resolve: (sort?: Record<string, 1 | -1>, skip?: number, limit?: number) => T) {
  let sortSpec: Record<string, 1 | -1> | undefined;
  let skipCount = 0;
  let limitCount: number | undefined;
  const run = () => resolve(sortSpec, skipCount, limitCount);
  const query = {
    sort(spec: Record<string, 1 | -1>) { sortSpec = spec; return query; },
    select() { return query; },
    session() { return query; },
    skip(count: number) { skipCount = count; return query; },
    limit(count: number) { limitCount = count; return query; },
    lean() { const result = Promise.resolve().then(run); return Object.assign(result, { exec: () => result }); },
    exec() { return Promise.resolve().then(run); },
    then(onFulfilled: (value: T) => unknown, onRejected?: (reason: unknown) => unknown) {
      return Promise.resolve().then(run).then(onFulfilled, onRejected);
    },
  };
  return query;
}

function duplicateKeyError(keyValue: Doc): Error {
  return Object.assign(new Error('E11000 duplicate key error'), { code: 11000, name: 'MongoServerError', keyValue });
}

function applyUpdate(doc: Doc, update: Doc): void {
  for (const [key, value] of Object.entries((update.$set as Doc | undefined) ?? {})) doc[key] = clone(value);
  for (const key of Object.keys((update.$unset as Doc | undefined) ?? {})) delete doc[key];
}

export interface DietFakeDb {
  users: Doc[];
  userFoods: Doc[];
  savedMeals: Doc[];
  dietPlans: Doc[];
  /** Roda uma vez antes do próximo create do modelo (corrida simulada). */
  beforeNextCreate: Partial<Record<'UserFood' | 'SavedMeal' | 'DietPlan', () => void>>;
  calls: { transactions: number };
  reset(): void;
}

/** Instala os fakes (uma vez por arquivo de teste, no before). */
export function installDietFakes(): DietFakeDb {
  const db: DietFakeDb = {
    users: [],
    userFoods: [],
    savedMeals: [],
    dietPlans: [],
    beforeNextCreate: {},
    calls: { transactions: 0 },
    reset() {
      this.users.length = 0;
      this.userFoods.length = 0;
      this.savedMeals.length = 0;
      this.dietPlans.length = 0;
      this.beforeNextCreate = {};
      this.calls = { transactions: 0 };
    },
  };

  mock.method(mongoose.connection, 'startSession', async () => ({
    async withTransaction(work: () => Promise<unknown>) {
      db.calls.transactions += 1;
      const snapshot = { userFoods: clone(db.userFoods), savedMeals: clone(db.savedMeals), dietPlans: clone(db.dietPlans) };
      try {
        await work();
      } catch (error) {
        db.userFoods.splice(0, db.userFoods.length, ...snapshot.userFoods);
        db.savedMeals.splice(0, db.savedMeals.length, ...snapshot.savedMeals);
        db.dietPlans.splice(0, db.dietPlans.length, ...snapshot.dietPlans);
        throw error;
      }
    },
    async endSession() {},
  }));

  mock.method(UserModel, 'findById', (id: unknown) =>
    chain(() => {
      const user = db.users.find(doc => same(doc._id, id));
      return user ? clone(user) : null;
    })
  );

  installCollection(UserFoodModel as unknown as AnyModel, 'UserFood', () => db.userFoods, db);
  installCollection(SavedMealModel as unknown as AnyModel, 'SavedMeal', () => db.savedMeals, db);
  installCollection(DietPlanModel as unknown as AnyModel, 'DietPlan', () => db.dietPlans, db);
  return db;
}

function installCollection(
  model: AnyModel,
  name: 'UserFood' | 'SavedMeal' | 'DietPlan',
  list: () => Doc[],
  db: DietFakeDb
): void {
  const uniqueIndexes = model.schema
    .indexes()
    .filter(([, options]) => options.unique === true)
    .map(([keys, options]) => ({ keys: Object.keys(keys), partial: options.partialFilterExpression as Filter | undefined }));

  const assertUnique = (candidate: Doc) => {
    for (const { keys, partial } of uniqueIndexes) {
      if (partial && !matchesFilter(candidate, partial)) continue;
      const clash = list().find(
        other =>
          !same(other._id, candidate._id) &&
          (!partial || matchesFilter(other, partial)) &&
          keys.every(key => same(other[key], candidate[key]))
      );
      if (clash) throw duplicateKeyError(Object.fromEntries(keys.map(key => [key, candidate[key]])));
    }
  };

  /** Valida com o Mongoose de verdade e devolve o objeto gravável. */
  const validated = async (input: Doc): Promise<Doc> => {
    const document = new model(input);
    await document.validate();
    return document.toObject({ depopulate: true }) as Doc;
  };

  const select = (filter: Filter, sort?: Record<string, 1 | -1>, skip = 0, limit?: number) => {
    const found = sortDocs(list().filter(doc => matchesFilter(doc, filter)), sort);
    return found.slice(skip, limit === undefined ? undefined : skip + limit).map(doc => clone(doc));
  };

  const insert = async (input: Doc) => {
    const hook = db.beforeNextCreate[name];
    if (hook) {
      delete db.beforeNextCreate[name];
      hook();
    }
    const now = new Date();
    const doc = await validated({ _id: new mongoose.Types.ObjectId(), createdAt: now, updatedAt: now, ...clone(input) });
    assertUnique(doc);
    list().push(doc);
    return { ...clone(doc), toObject: () => clone(doc) };
  };

  mock.method(model, 'create', async (input: Doc | Doc[]) => {
    if (Array.isArray(input)) {
      const created = [];
      for (const item of input) created.push(await insert(item));
      return created;
    }
    return insert(input);
  });

  mock.method(model, 'findOne', (filter: Filter) => chain(sort => select(filter, sort)[0] ?? null));
  mock.method(model, 'find', (filter: Filter) => chain((sort, skip, limit) => select(filter, sort, skip, limit)));
  mock.method(model, 'countDocuments', (filter: Filter) => chain(() => list().filter(doc => matchesFilter(doc, filter)).length));

  const updateFirst = async (filter: Filter, update: Doc): Promise<Doc | null> => {
    const index = list().findIndex(doc => matchesFilter(doc, filter));
    if (index === -1) return null;
    const next = clone(list()[index] as Doc);
    applyUpdate(next, update);
    next.updatedAt = new Date();
    const doc = await validated(next);
    assertUnique(doc);
    list()[index] = doc;
    return clone(doc);
  };

  mock.method(model, 'updateOne', (filter: Filter, update: Doc) => {
    const result = updateFirst(filter, update).then(doc => ({ matchedCount: doc ? 1 : 0, modifiedCount: doc ? 1 : 0 }));
    return Object.assign(result, { exec: () => result, session: () => result });
  });
  mock.method(model, 'findOneAndUpdate', (filter: Filter, update: Doc) => {
    const result = updateFirst(filter, update);
    return Object.assign(result, { lean: () => result, exec: () => result });
  });
  mock.method(model, 'deleteOne', (filter: Filter) => {
    const index = list().findIndex(doc => matchesFilter(doc, filter));
    if (index !== -1) list().splice(index, 1);
    return Promise.resolve({ deletedCount: index === -1 ? 0 : 1 });
  });
}

// ─── Servidor de teste (Express real + errorHandler) ─────────────────────────

export interface TestServer {
  baseUrl: string;
  close(): Promise<void>;
}

/** Sobe um Express na porta livre; `mount` registra parser, rotas e o errorHandler. */
export async function startTestServer(mount: (app: express.Express) => void): Promise<TestServer> {
  const app = express();
  mount(app);
  const server = await new Promise<Server>(resolve => {
    const started = app.listen(0, '127.0.0.1', () => resolve(started));
  });
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

export interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; message?: string; data?: unknown; errors?: unknown } | null;
}

/** Requisição com Bearer; `rawBody` manda o texto como veio (teste de tamanho). */
export async function callApi(
  baseUrl: string,
  path: string,
  init: { method?: string; body?: unknown; rawBody?: string; token: string }
): Promise<ApiResult> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${init.token}`, 'Content-Type': 'application/json' },
    body: init.rawBody ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** Tudo o que for para o console (o logger escreve nele) fica nesta lista. */
export function captureConsole(): string[] {
  const logged: string[] = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  return logged;
}
