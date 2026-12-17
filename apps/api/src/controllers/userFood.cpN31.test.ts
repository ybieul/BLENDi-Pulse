// CP-N3.1 — /user-foods (servidor Express real com o errorHandler; UserFood e
// User em memória): CRUD, dono/estranho/id inválido, busca sem acento
// (prefixo antes de "contém") com paginação, PATCH conferido no alimento
// mesclado, DELETE arquiva (idempotente), cota do grátis (50 ATIVOS → 403
// plan/pro-required com data), Pro sem cota, ex-Pro acima da cota continua
// usando, teto total (arquivados contam), reenvio do clientRequestId sem
// duplicar nem gastar cota, E11000 nunca vira 500. Toda resposta de sucesso
// conferida com os schemas do shared; nada do alimento no log.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DIET_LIST_PAGE_SIZE_DEFAULT,
  FREE_USER_FOODS,
  PLAN_PRO_REQUIRED_CODE,
  USER_FOODS_TOTAL_MAX,
  USER_FOOD_SERVINGS_MAX,
  userFoodListResponseSchema,
  userFoodResponseSchema,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { errorHandler } from '../middlewares/errorHandler';
import { userFoodsRouter } from '../routes/userFoods';
import { generateAccessToken } from '../services/auth.service';
import {
  callApi,
  captureConsole,
  installDietFakes,
  startTestServer,
  type ApiResult,
  type DietFakeDb,
  type TestServer,
} from '../services/dietTestFakes';

const SECRET_FOOD = 'Pão-de-Queijo-Secreto-CPN31';
const SECRET_BRAND = 'Marca-Secreta-CPN31';

let db: DietFakeDb;
let server: TestServer;
let logged: string[];

type Doc = Record<string, unknown>;
type User = Doc & { _id: mongoose.Types.ObjectId };

function addUser(overrides: Doc = {}): { user: User; token: string } {
  const user = { _id: new mongoose.Types.ObjectId(), timezone: 'America/Sao_Paulo', dailyCalorieTarget: 2000, dailyProteinTarget: 150, isPro: false, ...overrides };
  db.users.push({ ...user });
  return { user, token: generateAccessToken(String(user._id), 'cpn31@test.blendi.local') };
}

let me: { user: User; token: string };

const call = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
  callApi(server.baseUrl, `/user-foods${path}`, { ...init, token: init.token ?? me.token });

const RICE = {
  name: SECRET_FOOD,
  brand: SECRET_BRAND,
  base: 'per_100g',
  calories: 130,
  protein: 2.7,
  carbs: 28,
  fat: 0.3,
  densityGPerMl: 0.8,
  servings: [{ id: 'cup_cooked', label: '1 xícara', grams: 160 }, { id: 'ladle', label: 'Concha', ml: 100 }],
  state: 'cooked',
};

function storedFood(userId: mongoose.Types.ObjectId, overrides: Doc = {}): Doc & { _id: mongoose.Types.ObjectId } {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId,
    name: 'Banana',
    base: 'per_unit',
    calories: 90,
    protein: 1,
    carbs: 23,
    fat: 0.3,
    servings: [],
    origin: 'manual',
    aiSuggested: false,
    normalizedName: 'banana',
    archivedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.userFoods.push(doc);
  return doc;
}

function fillFoods(userId: mongoose.Types.ObjectId, count: number, overrides: Doc = {}): void {
  for (let index = 0; index < count; index += 1) storedFood(userId, { name: `Food ${index}`, normalizedName: `food ${index}`, ...overrides });
}

function userFoodOf(result: ApiResult) {
  const parsed = userFoodResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
  return parsed.data.userFood;
}

function listOf(result: ApiResult) {
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const parsed = userFoodListResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
  return parsed.data;
}

before(async () => {
  db = installDietFakes();
  logged = captureConsole();
  server = await startTestServer(app => {
    app.use(express.json({ limit: '1mb' }));
    app.use('/user-foods', userFoodsRouter);
    app.use(errorHandler);
  });
});

after(async () => {
  await server.close();
  mock.restoreAll();
});

beforeEach(() => {
  db.reset();
  logged.length = 0;
  me = addUser();
});

describe('CP-N3.1 — POST /user-foods', () => {
  it('cria (201): nome saneado, nome normalizado gravado, campos do servidor (aiSuggested, archivedAt) e resposta no contrato', async () => {
    const result = await call('', { method: 'POST', body: { ...RICE, name: `  ${SECRET_FOOD}  `, aiSuggested: true } });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const food = userFoodOf(result);
    assert.equal(food.name, SECRET_FOOD);
    assert.equal(food.origin, 'manual');
    assert.equal(food.aiSuggested, false);
    assert.equal(food.archivedAt, null);
    assert.deepEqual(food.servings, [
      { id: 'cup_cooked', label: '1 xícara', grams: 160, ml: null },
      { id: 'ladle', label: 'Concha', grams: null, ml: 100 },
    ]);
    assert.equal(db.userFoods.length, 1);
    assert.equal(db.userFoods[0]?.normalizedName, 'pao de queijo secreto cpn31');
    assert.equal(String(db.userFoods[0]?.userId), String(me.user._id));
  });

  it('corpo inválido → 400 com caminho e chave (porção em ml sem densidade num per_100g; base desconhecida)', async () => {
    const noDensity = await call('', { method: 'POST', body: { ...RICE, densityGPerMl: undefined } });
    assert.equal(noDensity.status, 400);
    assert.equal(noDensity.body?.code, 'validation/invalid-input');
    assert.deepEqual(noDensity.body?.errors, [{ field: 'servings.1', message: 'errors.validation.invalid_option' }]);
    const badBase = await call('', { method: 'POST', body: { ...RICE, base: 'per_kg' } });
    assert.equal(badBase.status, 400);
    assert.equal(db.userFoods.length, 0);
  });

  it(`porções: ${USER_FOOD_SERVINGS_MAX} passam, +1 → 400 (decisão 7)`, async () => {
    const servings = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `s${index}`, label: `Porção ${index}`, grams: 10 }));
    const ok = await call('', { method: 'POST', body: { ...RICE, servings: servings(USER_FOOD_SERVINGS_MAX) } });
    assert.equal(ok.status, 201);
    assert.equal(userFoodOf(ok).servings.length, USER_FOOD_SERVINGS_MAX);
    const over = await call('', { method: 'POST', body: { ...RICE, servings: servings(USER_FOOD_SERVINGS_MAX + 1) } });
    assert.equal(over.status, 400);
    const patch = await call(`/${userFoodOf(ok).id}`, { method: 'PATCH', body: { servings: servings(USER_FOOD_SERVINGS_MAX + 1) } });
    assert.equal(patch.status, 400);
  });

  it('reenvio do mesmo clientRequestId → 200 com o mesmo alimento, sem duplicar nem gastar cota', async () => {
    const clientRequestId = randomUUID();
    const first = await call('', { method: 'POST', body: { ...RICE, clientRequestId } });
    assert.equal(first.status, 201);
    // A cota enche entre o envio e o reenvio: o reenvio continua 200.
    fillFoods(me.user._id, FREE_USER_FOODS);
    const again = await call('', { method: 'POST', body: { ...RICE, clientRequestId: clientRequestId.toUpperCase() } });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(userFoodOf(again).id, userFoodOf(first).id);
    assert.equal(db.userFoods.filter(doc => doc.clientRequestId === clientRequestId).length, 1);
  });

  it('corrida do mesmo clientRequestId (E11000) → 200 com o que venceu; E11000 sem dono → 409, nunca 500', async () => {
    const clientRequestId = randomUUID();
    let winnerId = '';
    db.beforeNextCreate.UserFood = () => {
      winnerId = String(storedFood(me.user._id, { clientRequestId })._id);
    };
    const raced = await call('', { method: 'POST', body: { ...RICE, clientRequestId } });
    assert.equal(raced.status, 200, JSON.stringify(raced.body));
    assert.equal(userFoodOf(raced).id, winnerId);

    // E11000 sem alimento com o id na releitura: 409 com o nosso código, sem a chave.
    db.beforeNextCreate.UserFood = () => {
      throw Object.assign(new Error(`E11000 duplicate key error dup key: { name: "${SECRET_FOOD}" }`), {
        code: 11000,
        name: 'MongoServerError',
        keyValue: { name: SECRET_FOOD },
      });
    };
    const conflict = await call('', { method: 'POST', body: { ...RICE, clientRequestId: randomUUID() } });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body?.code, 'userFood/conflict');
    assert.ok(!JSON.stringify(conflict.body).includes(SECRET_FOOD));
  });
});

describe('CP-N3.1 — cota do grátis e teto total', () => {
  it(`grátis com ${FREE_USER_FOODS} ATIVOS → 403 plan/pro-required com data; arquivados não contam`, async () => {
    fillFoods(me.user._id, FREE_USER_FOODS - 1);
    fillFoods(me.user._id, 10, { archivedAt: new Date() });
    const last = await call('', { method: 'POST', body: RICE });
    assert.equal(last.status, 201, JSON.stringify(last.body));

    const blocked = await call('', { method: 'POST', body: RICE });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body?.code, PLAN_PRO_REQUIRED_CODE);
    assert.deepEqual(blocked.body?.data, { limit: 'user_foods', max: FREE_USER_FOODS });
    assert.equal(db.userFoods.filter(doc => doc.archivedAt === null).length, FREE_USER_FOODS);
  });

  it('Pro não tem cota do grátis', async () => {
    const pro = addUser({ isPro: true });
    fillFoods(pro.user._id, FREE_USER_FOODS + 5);
    const result = await call('', { method: 'POST', body: RICE, token: pro.token });
    assert.equal(result.status, 201);
  });

  it('ex-Pro com mais que a cota: lista, lê, edita, arquiva — só criar bloqueia', async () => {
    fillFoods(me.user._id, FREE_USER_FOODS + 10);
    const list = listOf(await call(`?limit=${DIET_LIST_PAGE_SIZE_DEFAULT}`));
    assert.equal(list.total, FREE_USER_FOODS + 10);
    const target = String(db.userFoods[FREE_USER_FOODS + 5]?._id);
    assert.equal((await call(`/${target}`)).status, 200);
    const edited = await call(`/${target}`, { method: 'PATCH', body: { calories: 95 } });
    assert.equal(edited.status, 200);
    assert.equal(userFoodOf(edited).calories, 95);
    assert.equal((await call(`/${target}`, { method: 'DELETE' })).status, 204);
    assert.equal((await call('', { method: 'POST', body: RICE })).status, 403);
  });

  it(`teto total (${USER_FOODS_TOTAL_MAX}, arquivados contam, todos os planos) → 409 userFood/total-limit`, async () => {
    const pro = addUser({ isPro: true });
    fillFoods(pro.user._id, USER_FOODS_TOTAL_MAX - 1, { archivedAt: new Date() });
    assert.equal((await call('', { method: 'POST', body: RICE, token: pro.token })).status, 201);
    const blocked = await call('', { method: 'POST', body: RICE, token: pro.token });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body?.code, 'userFood/total-limit');
    assert.deepEqual(blocked.body?.data, { max: USER_FOODS_TOTAL_MAX });
  });
});

describe('CP-N3.1 — GET /user-foods', () => {
  it('só ativos, ordem estável por nome normalizado, paginação simples', async () => {
    storedFood(me.user._id, { name: 'Ovo', normalizedName: 'ovo' });
    storedFood(me.user._id, { name: 'Arroz', normalizedName: 'arroz' });
    storedFood(me.user._id, { name: 'Café', normalizedName: 'cafe' });
    storedFood(me.user._id, { name: 'Arquivado', normalizedName: 'arquivado', archivedAt: new Date() });
    storedFood(addUser().user._id, { name: 'Abacate', normalizedName: 'abacate' });

    const first = listOf(await call('?limit=2'));
    assert.deepEqual(first.userFoods.map(food => food.name), ['Arroz', 'Café']);
    assert.deepEqual([first.page, first.limit, first.total, first.totalPages], [1, 2, 3, 2]);
    const second = listOf(await call('?limit=2&page=2'));
    assert.deepEqual(second.userFoods.map(food => food.name), ['Ovo']);
    const empty = listOf(await call('?limit=2&page=3'));
    assert.deepEqual(empty.userFoods, []);
  });

  it('?search= sem acento: primeiro os que começam com o termo, depois os que o contêm; paginação atravessa os grupos', async () => {
    storedFood(me.user._id, { name: 'Pão francês', normalizedName: 'pao frances' });
    storedFood(me.user._id, { name: 'Requeijão', normalizedName: 'requeijao' });
    storedFood(me.user._id, { name: 'Pão de queijo', normalizedName: 'pao de queijo' });
    storedFood(me.user._id, { name: 'Queijo minas', normalizedName: 'queijo minas' });
    storedFood(me.user._id, { name: 'Pizza de queijo', normalizedName: 'pizza de queijo' });
    storedFood(me.user._id, { name: 'Queijo velho', normalizedName: 'queijo velho', archivedAt: new Date() });

    const all = listOf(await call(`?search=${encodeURIComponent('QUEIJÃO')}`));
    assert.deepEqual(all.userFoods.map(food => food.name), ['Requeijão']);

    const queijo = listOf(await call('?search=queijo'));
    assert.deepEqual(queijo.userFoods.map(food => food.name), ['Queijo minas', 'Pão de queijo', 'Pizza de queijo']);
    assert.equal(queijo.total, 3);
    const page2 = listOf(await call('?search=queijo&limit=2&page=2'));
    assert.deepEqual(page2.userFoods.map(food => food.name), ['Pizza de queijo']);
    const page1 = listOf(await call('?search=queijo&limit=2'));
    assert.deepEqual(page1.userFoods.map(food => food.name), ['Queijo minas', 'Pão de queijo']);

    // Metacaractere vira espaço na normalização: nunca quebra a regex.
    assert.equal(listOf(await call(`?search=${encodeURIComponent('(.*')}`)).total, 5);
  });

  it('query inválida → 400 (limit acima do máximo, page 0)', async () => {
    assert.equal((await call('?limit=9999')).status, 400);
    assert.equal((await call('?page=0')).status, 400);
  });
});

describe('CP-N3.1 — GET/PATCH/DELETE /user-foods/:id: dono, estranho e id inválido', () => {
  it('estranho ou inexistente → 404; id mal formado → 400 (antes de consultar)', async () => {
    const other = storedFood(addUser().user._id);
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const body = method === 'PATCH' ? { calories: 1 } : undefined;
      const foreign = await call(`/${String(other._id)}`, { method, body });
      assert.equal(foreign.status, 404, method);
      assert.equal(foreign.body?.code, 'userFood/not-found');
      assert.equal((await call(`/${new mongoose.Types.ObjectId().toHexString()}`, { method, body })).status, 404);
      const invalid = await call('/not-an-id', { method, body });
      assert.equal(invalid.status, 400, method);
      assert.equal(invalid.body?.code, 'userFood/invalid-id');
    }
    assert.equal(db.userFoods[0]?.archivedAt, null);
    assert.equal(db.userFoods[0]?.calories, 90);
  });

  it('PATCH: parcial, null apaga, servings substitui, nome normalizado acompanha; base/origin recusados', async () => {
    const created = userFoodOf(await call('', { method: 'POST', body: RICE }));
    const result = await call(`/${created.id}`, {
      method: 'PATCH',
      body: { name: 'Arroz Integral', brand: null, servings: [{ id: 'cup_cooked', label: '1 xícara', grams: 150 }] },
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const food = userFoodOf(result);
    assert.equal(food.name, 'Arroz Integral');
    assert.equal(food.brand, null);
    assert.deepEqual(food.servings, [{ id: 'cup_cooked', label: '1 xícara', grams: 150, ml: null }]);
    assert.equal(db.userFoods[0]?.normalizedName, 'arroz integral');
    assert.equal('brand' in (db.userFoods[0] ?? {}), false);

    for (const body of [{ base: 'per_unit' }, { origin: 'ai' }, {}]) {
      assert.equal((await call(`/${created.id}`, { method: 'PATCH', body })).status, 400, JSON.stringify(body));
    }
  });

  it('PATCH conferido no alimento MESCLADO: tirar a densidade quebra a porção em ml → 400, nada muda', async () => {
    const created = userFoodOf(await call('', { method: 'POST', body: RICE }));
    const result = await call(`/${created.id}`, { method: 'PATCH', body: { densityGPerMl: null } });
    assert.equal(result.status, 400);
    assert.deepEqual(result.body?.errors, [{ field: 'servings.1', message: 'errors.validation.invalid_option' }]);
    assert.equal(db.userFoods[0]?.densityGPerMl, 0.8);
    // Macros acima da massa (P + C + G > 100 g + folga) no alimento mesclado.
    const heavy = await call(`/${created.id}`, { method: 'PATCH', body: { protein: 60, carbs: 60 } });
    assert.equal(heavy.status, 400);
  });

  it('DELETE arquiva (204, idempotente): some da lista, mas GET /:id ainda mostra (archivedAt)', async () => {
    const created = userFoodOf(await call('', { method: 'POST', body: RICE }));
    assert.equal((await call(`/${created.id}`, { method: 'DELETE' })).status, 204);
    const archivedAt = db.userFoods[0]?.archivedAt;
    assert.ok(archivedAt instanceof Date);
    assert.equal((await call(`/${created.id}`, { method: 'DELETE' })).status, 204);
    assert.equal((db.userFoods[0]?.archivedAt as Date).getTime(), (archivedAt as Date).getTime());
    assert.equal(listOf(await call('')).total, 0);
    const read = await call(`/${created.id}`);
    assert.equal(read.status, 200);
    assert.equal(userFoodOf(read).archivedAt, (archivedAt as Date).toISOString());
    assert.equal(db.userFoods.length, 1);
  });

  it('nada do alimento (nome, marca) vai para o log', async () => {
    const created = userFoodOf(await call('', { method: 'POST', body: RICE }));
    await call(`/${created.id}`, { method: 'PATCH', body: { densityGPerMl: null } });
    await call('', { method: 'POST', body: { ...RICE, base: 'x' } });
    await call(`/${created.id}`, { method: 'DELETE' });
    const text = logged.join('\n');
    assert.ok(!text.includes(SECRET_FOOD), 'nome no log');
    assert.ok(!text.includes(SECRET_BRAND), 'marca no log');
  });
});

describe('CP-N3.2 — D9: nome de alimento em qualquer escrita (normalização Unicode)', () => {
  const BASIC = { base: 'per_100g', calories: 100, protein: 1, carbs: 1, fat: 1 };

  it('POST "一杯" cria (normalizedName não vazio) e GET ?search=一 encontra', async () => {
    const created = await call('', { method: 'POST', body: { ...BASIC, name: '一杯' } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(userFoodOf(created).name, '一杯');
    assert.equal(db.userFoods[0]?.normalizedName, '一杯');
    storedFood(me.user._id, { name: 'Arroz', normalizedName: 'arroz' });

    const found = listOf(await call(`?search=${encodeURIComponent('一')}`));
    assert.deepEqual(found.userFoods.map(food => food.name), ['一杯']);
    // "Contém" (não só prefixo) também funciona com CJK.
    const contains = listOf(await call(`?search=${encodeURIComponent('杯')}`));
    assert.deepEqual(contains.userFoods.map(food => food.name), ['一杯']);
  });

  it('"😀 bolo" grava "bolo"; "½ xícara" e "xícara" são porções diferentes', async () => {
    const servings = [
      { id: 'cup', label: 'xícara', grams: 120 },
      { id: 'half', label: '½ xícara', grams: 60 },
    ];
    const created = await call('', { method: 'POST', body: { ...BASIC, name: '😀 bolo', servings } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(db.userFoods[0]?.normalizedName, 'bolo');
    assert.deepEqual(listOf(await call('?search=bolo')).userFoods.map(food => food.name), ['😀 bolo']);
  });

  it('nome só com emoji → 400 no campo name com a chave própria (POST e PATCH), nada gravado', async () => {
    const rejected = await call('', { method: 'POST', body: { ...BASIC, name: '😀' } });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body?.code, 'validation/invalid-input');
    assert.deepEqual(rejected.body?.errors, [{ field: 'name', message: 'errors.validation.name_not_searchable' }]);
    assert.equal(db.userFoods.length, 0);

    const created = userFoodOf(await call('', { method: 'POST', body: { ...BASIC, name: 'Pão' } }));
    const patch = await call(`/${created.id}`, { method: 'PATCH', body: { name: '🍞' } });
    assert.equal(patch.status, 400);
    assert.deepEqual(patch.body?.errors, [{ field: 'name', message: 'errors.validation.name_not_searchable' }]);
    assert.equal(db.userFoods[0]?.normalizedName, 'pao');
  });
});
