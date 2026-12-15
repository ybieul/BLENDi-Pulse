// CP-N2.2a — BLENDi Burst: o Pro+ sem a peça extra da caixa. Nos prompts do
// Pulse AI e do Pantry ele tem o nome dele e TODAS as regras do Pro+ (gelo e
// congelado liberados, sem inverter o copo); a regra do Lite não aparece. Os
// modelos do banco aceitam 'Burst' (a lista vem do shared).
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BLENDI_MODELS } from '@blendi/shared';
import type { Schema } from 'mongoose';

import { BlendLogModel } from '../models/BlendLog';
import { FavoriteModel } from '../models/Favorite';
import { UserModel, type BlendiModel } from '../models/User';
import { getActiveRecipeRestrictions } from '../utils/recipeRestrictions.utils';
import { buildPantryRecipePrompt, buildPulseAiPrompt, type PulseAiPromptUserContext } from './promptBuilder.service';

const BASE: PulseAiPromptUserContext = {
  blendiModel: 'Burst',
  goal: 'Muscle',
  weightGoal: 'maintain',
  locale: 'en',
  unitSystem: 'metric',
  dailyProteinTarget: 160,
  dailyCarbTarget: 250,
  dailyCalorieTarget: 2600,
};

function prompts(blendiModel: BlendiModel, overrides: Partial<PulseAiPromptUserContext> = {}): string[] {
  const context = { ...BASE, ...overrides, blendiModel };
  return [
    buildPulseAiPrompt({ ...context, message: 'post-workout shake with ice' }).systemPrompt,
    buildPantryRecipePrompt({
      ...context,
      availableIngredients: [{ name: 'Banana' }, { name: 'Gelo' }, { name: 'Whey' }],
    }).systemPrompt,
  ];
}

const LITE_RULE = 'Never use ice or any frozen ingredient';

describe('CP-N2.2a — prompts do BLENDi Burst', () => {
  for (const locale of ['en', 'pt-BR'] as const) {
    it(`${locale}: nome "BLENDi Burst", 120W e sem regra nem nome do Lite (Pulse AI e Pantry)`, () => {
      for (const prompt of prompts('Burst', { locale })) {
        assert.ok(prompt.includes('BLENDi Burst'));
        assert.ok(prompt.includes('BLENDi model: BLENDi Burst (120W).'));
        assert.ok(!prompt.includes(LITE_RULE));
        assert.ok(!prompt.includes('BLENDi Lite'), 'nem no exemplo do aviso de capacidade');
        assert.ok(prompt.includes('Can process frozen fruit and tougher fiber with confidence.'));
      }
    });
  }

  it('o prompt do Burst é o do Pro+ com outro nome (mesmas regras, nada da peça extra)', () => {
    for (const locale of ['en', 'pt-BR'] as const) {
      for (const unitSystem of ['metric', 'imperial'] as const) {
        const burst = prompts('Burst', { locale, unitSystem });
        const proPlus = prompts('ProPlus', { locale, unitSystem });
        burst.forEach((prompt, index) => {
          assert.equal(prompt.replaceAll('BLENDi Burst', 'BLENDi Pro+'), proPlus[index], `${locale} ${unitSystem} ${index}`);
        });
      }
    }
  });

  it('o Lite continua com a regra de gelo e congelado', () => {
    for (const prompt of prompts('Lite')) {
      assert.ok(prompt.includes(LITE_RULE));
    }
  });

  it('restrição de gelo na validação das receitas: só no Lite', () => {
    assert.deepEqual(getActiveRecipeRestrictions([], 'Burst'), []);
    assert.deepEqual(getActiveRecipeRestrictions([], 'ProPlus'), []);
    assert.equal(getActiveRecipeRestrictions([], 'Lite').length, 1);
  });

  it('exemplo do aviso de capacidade usa o aparelho da pessoa', () => {
    const [en] = prompts('Burst');
    assert.ok(en?.includes('You asked for 900 kcal, but your BLENDi Burst cup holds up to 400 ml'));
    const [pt] = prompts('Burst', { locale: 'pt-BR' });
    assert.ok(pt?.includes('Você pediu 900 kcal, mas o copo do seu BLENDi Burst comporta até 400 ml'));
    const [steel] = prompts('Steel');
    assert.ok(steel?.includes('your BLENDi Steel cup holds up to 600 ml'));
  });
});

describe('CP-N2.2a — modelos do banco aceitam o Burst', () => {
  it('User, BlendLog e Favorite: enum = BLENDI_MODELS do shared', () => {
    const schemas: Array<[string, Schema]> = [
      ['User', UserModel.schema],
      ['BlendLog', BlendLogModel.schema],
      ['Favorite', FavoriteModel.schema],
    ];
    for (const [name, schema] of schemas) {
      const enumValues = (schema.path('blendiModel') as unknown as { enumValues: string[] }).enumValues;
      assert.deepEqual([...enumValues].sort(), [...BLENDI_MODELS].sort(), name);
    }
  });

  it('documento de usuário com Burst passa na validação do Mongoose; modelo desconhecido não', () => {
    const base = {
      email: 'burst@test.local',
      name: 'Burst',
      goal: 'Muscle',
      dailyProteinTarget: 150,
      dailyCalorieTarget: 2000,
    };
    assert.equal(new UserModel({ ...base, blendiModel: 'Burst' }).validateSync()?.errors.blendiModel, undefined);
    assert.ok(new UserModel({ ...base, blendiModel: 'Turbo' }).validateSync()?.errors.blendiModel);
  });
});
