// CP-N3.4 — Contratos das metas, do consentimento e dos campos novos do
// perfil: entrada estrita (PUT /users/me/targets, consentimento) e respostas
// ADITIVAS (cache antigo e builds antigos continuam válidos).
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  dietDeclaredTargetsSchema,
  healthDataConsentInputSchema,
  nutritionTargetsSchema,
  putTargetsSchema,
  targetWarningSchema,
  userProfileSchema,
} from '../index';

const ok = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown, label = JSON.stringify(value)) =>
  assert.equal(schema.safeParse(value).success, true, label);
const fails = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown, label = JSON.stringify(value)) =>
  assert.equal(schema.safeParse(value).success, false, label);

describe('CP-N3.4 — putTargetsSchema', () => {
  it('aceita os 3 modos, base e confirmação do piso', () => {
    ok(putTargetsSchema, { mode: 'app' });
    ok(putTargetsSchema, { mode: 'diet', basis: 'calculated' });
    ok(putTargetsSchema, { mode: 'diet', basis: 'declared', confirmFloor: true });
    ok(putTargetsSchema, { mode: 'manual', manual: { calories: 1800 } });
    ok(putTargetsSchema, { mode: 'manual', manual: { calories: 1800, protein: 120 } });
    ok(putTargetsSchema, { mode: 'manual', manual: { protein: 150, carbs: 200, fat: 60 } });
  });

  it('modo manual exige as metas manuais', () => {
    const result = putTargetsSchema.safeParse({ mode: 'manual' });
    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues.map(issue => issue.path.join('.')), ['manual']);
  });

  it('manual sem kcal e sem os 3 macros: erro em calories', () => {
    for (const manual of [{}, { protein: 150 }, { protein: 150, carbs: 200 }]) {
      const result = putTargetsSchema.safeParse({ mode: 'manual', manual });
      assert.equal(result.success, false, JSON.stringify(manual));
      assert.ok(result.error?.issues.some(issue => issue.path.join('.') === 'manual.calories'), JSON.stringify(manual));
    }
  });

  it('manual: inteiros dentro das faixas', () => {
    fails(putTargetsSchema, { mode: 'manual', manual: { calories: 1800.5 } });
    fails(putTargetsSchema, { mode: 'manual', manual: { calories: 299 } });
    fails(putTargetsSchema, { mode: 'manual', manual: { calories: 15001 } });
    fails(putTargetsSchema, { mode: 'manual', manual: { calories: 1800, protein: 801 } });
    fails(putTargetsSchema, { mode: 'manual', manual: { calories: '1800' } });
  });

  it('strict: campo desconhecido (no corpo e nas metas manuais) é recusado; modo/base inválidos também', () => {
    fails(putTargetsSchema, { mode: 'app', extra: 1 });
    fails(putTargetsSchema, { mode: 'manual', manual: { calories: 1800, fiber: 30 } });
    fails(putTargetsSchema, { mode: 'outro' });
    fails(putTargetsSchema, { mode: 'diet', basis: 'outra' });
    fails(putTargetsSchema, {});
    fails(putTargetsSchema, { mode: 'app', confirmFloor: false });
  });
});

describe('CP-N3.4 — healthDataConsentInputSchema', () => {
  it('aceita granted/declined com versão inteira ≥ 1', () => {
    ok(healthDataConsentInputSchema, { status: 'granted', version: 1 });
    ok(healthDataConsentInputSchema, { status: 'declined', version: 2 });
  });

  it('recusa status/versão inválidos, ausentes e campo extra', () => {
    fails(healthDataConsentInputSchema, { status: 'maybe', version: 1 });
    fails(healthDataConsentInputSchema, { status: 'granted', version: 0 });
    fails(healthDataConsentInputSchema, { status: 'granted', version: 1.5 });
    fails(healthDataConsentInputSchema, { status: 'granted', version: '1' });
    fails(healthDataConsentInputSchema, { status: 'granted' });
    fails(healthDataConsentInputSchema, { version: 1 });
    fails(healthDataConsentInputSchema, { status: 'granted', version: 1, at: '2026-12-17' });
  });
});

describe('CP-N3.4 — targetWarningSchema', () => {
  it('aceita os avisos tipados e código desconhecido (app antigo não quebra)', () => {
    ok(targetWarningSchema, { code: 'belowFloor', floorKcal: 1200, requiresConfirmation: true });
    ok(targetWarningSchema, { code: 'weeklyLossAboveLimit', maxWeeklyLossPercent: 1, applied: false });
    ok(targetWarningSchema, { code: 'dietIncomplete' });
    ok(targetWarningSchema, { code: 'codigoNovoDoServidor', qualquer: 1 });
    // Campos extras de um código desconhecido são mantidos (passthrough).
    assert.deepEqual(targetWarningSchema.parse({ code: 'novo', extra: 2 }), { code: 'novo', extra: 2 });
  });

  it('recusa sem código ou código que não é texto', () => {
    fails(targetWarningSchema, {});
    fails(targetWarningSchema, { code: 5 });
  });
});

const PROFILE = {
  id: 'u1', email: 'a@test.local', name: 'Ana',
  blendiModel: 'ProPlus', blendiOwnership: 'blendi', otherBlenderModel: null, dietaryPreferences: [],
  goal: 'Muscle', preferredLanguage: 'pt-BR', unitSystem: 'metric', timezone: 'America/Sao_Paulo',
  notificationPreferences: {
    dailyPulse: true, streakReminder: true, supplementReminder: true, hydrationReminder: true, levelUp: true,
  },
  dailyPulseTime: { hour: 7, minute: 0 },
  dailyProteinTarget: 150, dailyCarbTarget: 200, dailyCalorieTarget: 2000, dailyFatTarget: 60, dailyHydrationTarget: 2500,
  isPro: false, currentStreak: 0, streakDays: 0, longestStreak: 0, totalXP: 0, currentLevel: 1, levelProgress: 0,
};

const NEW_FIELDS = {
  targetMode: 'diet',
  dietTargetsBasis: 'calculated',
  planFollowing: 'nutritionist',
  onboardingStatus: 'completed',
  onboardingCompletedAt: '2026-12-17T12:00:00.000Z',
  healthDataConsent: {
    status: 'granted',
    version: 1,
    at: '2026-12-17T12:00:00.000Z',
    changedAt: null,
    previousStatus: null,
  },
  healthDataConsentRequired: false,
  targetNotice: 'dietDeactivatedFallback',
  birthDateIsReal: true,
};

describe('CP-N3.4 — userProfileSchema com os campos novos', () => {
  it('continua aceitando o perfil SEM os campos novos (cache e builds antigos)', () => {
    ok(userProfileSchema, PROFILE, 'perfil antigo');
  });

  it('aceita o perfil COM os campos novos (e os nulos de conta pendente)', () => {
    ok(userProfileSchema, { ...PROFILE, ...NEW_FIELDS }, 'perfil novo');
    ok(
      userProfileSchema,
      { ...PROFILE, onboardingStatus: 'pending', onboardingCompletedAt: null, healthDataConsent: null, planFollowing: null, targetNotice: null },
      'conta pendente'
    );
    ok(userProfileSchema, { ...PROFILE, onboardingStatus: 'unknown' }, 'conta antiga');
  });

  it('recusa valor fora das listas', () => {
    fails(userProfileSchema, { ...PROFILE, targetMode: 'outro' });
    fails(userProfileSchema, { ...PROFILE, onboardingStatus: 'done' });
    fails(userProfileSchema, { ...PROFILE, healthDataConsent: { ...NEW_FIELDS.healthDataConsent, status: 'maybe' } });
  });
});

describe('CP-N3.4 — nutritionTargetsSchema', () => {
  const base = {
    localDate: '2026-12-17',
    calories: 2000,
    protein: 150,
    carbs: 200,
    fat: 60,
    hydrationMl: 2500,
    goal: 'Muscle',
    source: 'user_profile',
    resolution: 'day',
  };

  it('aceita as origens novas e os opcionais (e a resposta antiga sem eles)', () => {
    ok(nutritionTargetsSchema, base, 'antiga');
    ok(nutritionTargetsSchema, { ...base, source: 'diet_plan', dayTypeId: 'training', calorieFloor: 1200, warnings: ['belowFloor', 'codigoNovo'] });
    ok(nutritionTargetsSchema, { ...base, source: 'manual', dayTypeId: null });
    fails(nutritionTargetsSchema, { ...base, source: 'outra' });
    fails(nutritionTargetsSchema, { ...base, warnings: [{ code: 'belowFloor' }] });
  });
});

describe('CP-N3.4 — dietDeclaredTargetsSchema (metas declaradas parciais)', () => {
  it('aceita só kcal e kcal com parte dos macros', () => {
    ok(dietDeclaredTargetsSchema, { calories: 1800 });
    ok(dietDeclaredTargetsSchema, { calories: 1800, protein: 120 });
    ok(dietDeclaredTargetsSchema, { calories: 1800, protein: 120, carbs: 200, fat: 60 });
  });

  it('recusa sem kcal e fora das faixas', () => {
    fails(dietDeclaredTargetsSchema, { protein: 120, carbs: 200, fat: 60 });
    fails(dietDeclaredTargetsSchema, {});
    fails(dietDeclaredTargetsSchema, { calories: 100 });
    fails(dietDeclaredTargetsSchema, { calories: 1800, protein: 900 });
  });
});
