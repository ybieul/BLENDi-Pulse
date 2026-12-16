// CP-N3.1 — Índices e regras dos modelos da dieta (UserFood, SavedMeal,
// DietPlan), lidos do PRÓPRIO schema (Model.schema.indexes()), e a validação
// real do Mongoose com os limites do shared. Sem banco.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DIET_MEALS_MAX, USER_FOOD_SERVINGS_MAX } from '@blendi/shared';
import mongoose from 'mongoose';

import { DietPlanModel } from './DietPlan';
import { SavedMealModel } from './SavedMeal';
import { UserFoodModel } from './UserFood';

type AnyModel = mongoose.Model<unknown>;

function indexesOf(model: AnyModel) {
  return model.schema.indexes().map(([keys, options]) => ({ keys: JSON.stringify(keys), options }));
}

function findIndex(model: AnyModel, keys: Record<string, number>) {
  return indexesOf(model).find(index => index.keys === JSON.stringify(keys));
}

describe('CP-N3.1 — índices dos modelos da dieta', () => {
  it('UserFood: (userId, archivedAt, normalizedName), (userId, createdAt) e único parcial (userId, clientRequestId)', () => {
    const model = UserFoodModel as unknown as AnyModel;
    assert.ok(findIndex(model, { userId: 1, archivedAt: 1, normalizedName: 1 }));
    assert.ok(findIndex(model, { userId: 1, createdAt: 1 }));
    const unique = findIndex(model, { userId: 1, clientRequestId: 1 });
    assert.equal(unique?.options.unique, true);
    assert.deepEqual(unique?.options.partialFilterExpression, { clientRequestId: { $type: 'string' } });
    assert.equal(indexesOf(model).length, 3);
  });

  it('SavedMeal: (userId, createdAt) e único parcial (userId, clientRequestId)', () => {
    const model = SavedMealModel as unknown as AnyModel;
    assert.ok(findIndex(model, { userId: 1, createdAt: -1 }));
    const unique = findIndex(model, { userId: 1, clientRequestId: 1 });
    assert.equal(unique?.options.unique, true);
    assert.deepEqual(unique?.options.partialFilterExpression, { clientRequestId: { $type: 'string' } });
  });

  it('DietPlan: uma ATIVA por pessoa (único parcial), versão e início sem repetir', () => {
    const model = DietPlanModel as unknown as AnyModel;
    const active = findIndex(model, { userId: 1, status: 1 });
    assert.equal(active?.options.unique, true);
    assert.deepEqual(active?.options.partialFilterExpression, { status: 'active' });
    assert.equal(findIndex(model, { userId: 1, version: 1 })?.options.unique, true);
    assert.equal(findIndex(model, { userId: 1, activeFrom: 1 })?.options.unique, true);
    // Nenhum índice com nome próprio (nome que ecoe dado).
    assert.ok(indexesOf(model).every(index => index.options.name === undefined));
  });

  it('nenhum dos três tem TTL (é dado da pessoa, apagado só com a conta)', () => {
    for (const model of [UserFoodModel, SavedMealModel, DietPlanModel] as unknown as AnyModel[]) {
      assert.ok(indexesOf(model).every(index => index.options.expireAfterSeconds === undefined));
    }
  });
});

describe('CP-N3.1 — validação do Mongoose com os limites do shared', () => {
  it('UserFood recusa mais porções que USER_FOOD_SERVINGS_MAX', async () => {
    const servings = Array.from({ length: USER_FOOD_SERVINGS_MAX + 1 }, (_, index) => ({ id: `s${index}`, label: `P${index}`, grams: 10 }));
    const doc = new UserFoodModel({
      userId: new mongoose.Types.ObjectId(),
      name: 'X',
      base: 'per_100g',
      calories: 1,
      protein: 0,
      carbs: 0,
      fat: 0,
      origin: 'manual',
      normalizedName: 'x',
      servings,
    });
    await assert.rejects(doc.validate(), { name: 'ValidationError' });
  });

  it('DietPlan recusa mais refeições que DIET_MEALS_MAX e status fora da lista', async () => {
    const meal = (index: number) => ({
      id: `m${index}`,
      name: 'R',
      referenceOptionId: 'a',
      options: [{ id: 'a', label: 'a', totals: { calories: 1, protein: 0, carbs: 0, fat: 0 } }],
    });
    const base = {
      userId: new mongoose.Types.ObjectId(),
      version: 1,
      revision: 1,
      activeFrom: '2026-12-16',
      status: 'active',
      author: 'self',
      source: 'manual',
      format: 'meal_totals',
      dayTypes: [{ id: 'all_days', name: 'Todos', weekdays: [] }],
    };
    await new DietPlanModel({ ...base, meals: Array.from({ length: DIET_MEALS_MAX }, (_, index) => meal(index)) }).validate();
    await assert.rejects(
      new DietPlanModel({ ...base, meals: Array.from({ length: DIET_MEALS_MAX + 1 }, (_, index) => meal(index)) }).validate(),
      { name: 'ValidationError' }
    );
    await assert.rejects(new DietPlanModel({ ...base, status: 'paused' }).validate(), { name: 'ValidationError' });
    // Opção sem itens fica SEM o campo (não vira lista vazia).
    const doc = new DietPlanModel({ ...base, meals: [meal(0)] });
    assert.equal(doc.toObject().meals[0]?.options[0]?.items, undefined);
  });
});
