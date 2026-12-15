// CP-N2.2a — BLENDi Burst e a lista única de modelos (BLENDI_MODELS).
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { sanitizeAnalyticsEvent } from './analytics/events';
import { BLENDER_LIMITS, BLENDI_MODELS, isBlendiModel } from './blenderLimits';
import { registerSchema } from './schemas/auth';
import { createBlendLogSchema } from './schemas/blendLog';
import { updateUserSchema } from './schemas/user';
import { userProfileSchema } from './schemas/userProfile';
import { getForbiddenHomeRecipeContents, isHomeRecipeAllowed } from './utils/homeRecipeCompatibility';

describe('CP-N2.2a — lista de modelos', () => {
  it('ordem de exibição: Burst, Pro+, Steel, Lite', () => {
    assert.deepEqual([...BLENDI_MODELS], ['Burst', 'ProPlus', 'Steel', 'Lite']);
  });

  it('isBlendiModel: só os da lista', () => {
    for (const model of BLENDI_MODELS) assert.equal(isBlendiModel(model), true);
    for (const value of ['burst', 'Turbo', '', null, undefined, 1]) assert.equal(isBlendiModel(value), false);
  });

  it('limites: o Burst tem o copo do Pro+ (400 ml / 13,5 oz)', () => {
    assert.deepEqual(BLENDER_LIMITS.Burst, BLENDER_LIMITS.ProPlus);
    assert.deepEqual(BLENDER_LIMITS.Burst, { maxVolumeMl: 400, maxVolumeOz: 13.5 });
    assert.deepEqual(Object.keys(BLENDER_LIMITS).sort(), [...BLENDI_MODELS].sort());
  });
});

describe('CP-N2.2a — schemas aceitam o Burst (e só modelos da lista)', () => {
  const blend = { protein: 30, carbs: 40, fat: 8, calories: 350, durationSeconds: 30 };
  const profileUpdate = { blendiOwnership: 'blendi' };

  it('blend, cadastro e perfil', () => {
    assert.equal(createBlendLogSchema.safeParse({ ...blend, blendiModel: 'Burst' }).success, true);
    assert.equal(createBlendLogSchema.safeParse({ ...blend, blendiModel: 'Turbo' }).success, false);
    assert.equal(updateUserSchema.safeParse({ ...profileUpdate, blendiModel: 'Burst' }).success, true);
    assert.equal(updateUserSchema.safeParse({ ...profileUpdate, blendiModel: 'Turbo' }).success, false);
    assert.equal(registerSchema.shape.blendiModel.safeParse('Burst').success, true);
    assert.equal(registerSchema.shape.blendiModel.safeParse('Turbo').success, false);
    assert.equal(userProfileSchema.shape.blendiModel.safeParse('Burst').success, true);
    assert.equal(userProfileSchema.shape.blendiModel.safeParse('Turbo').success, false);
  });

  it('analytics: blend_completed leva blendiModel Burst; modelo desconhecido é descartado', () => {
    assert.deepEqual(sanitizeAnalyticsEvent('blend_completed', { blendiModel: 'Burst', durationSeconds: 30 })?.properties, {
      blendiModel: 'Burst',
      durationSeconds: 30,
    });
    assert.deepEqual(sanitizeAnalyticsEvent('blend_completed', { blendiModel: 'Turbo' })?.dropped, ['blendiModel']);
  });
});

describe('CP-N2.2a — receitas da Home: Burst igual ao Pro+, com gelo', () => {
  const withIce = { contains: ['ice'] as const };

  it('receita com gelo: Burst e Pro+ sim; Lite não', () => {
    assert.equal(isHomeRecipeAllowed(withIce, [], 'Burst'), true);
    assert.equal(isHomeRecipeAllowed(withIce, [], 'ProPlus'), true);
    assert.equal(isHomeRecipeAllowed(withIce, [], 'Lite'), false);
  });

  it('mesmos conteúdos proibidos do Pro+ para qualquer dieta', () => {
    for (const diet of [[], ['vegan'], ['dairy_free', 'nut_free']] as const) {
      assert.deepEqual([...getForbiddenHomeRecipeContents(diet, 'Burst')], [...getForbiddenHomeRecipeContents(diet, 'ProPlus')]);
    }
  });
});
