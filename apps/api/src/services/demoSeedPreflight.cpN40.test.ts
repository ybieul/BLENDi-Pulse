// CP-N4.0 — Conferência prévia do seed de demonstração pelas regras REAIS do
// PUT /users/me/targets (checkTargetsChange) e do PUT /diet-plan
// (buildDietPlanContent), sobre o banco em memória (dietMarkingTestFakes):
// consentimento, piso, teto e menor. Cada recusa sai só com o código e nada
// é gravado (nenhum documento criado; a conta igual).
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';

import { DAILY_CALORIE_TARGET_MAX, HEALTH_DATA_CONSENT_VERSION, TARGETS_ERROR_CODES, toLocalDate } from '@blendi/shared';
import { subYears } from 'date-fns';
import mongoose from 'mongoose';

import { installDietMarkingFakes, type DietMarkingFakeDb } from './dietMarkingTestFakes';
import { DemoSeedRefusal } from './demoSeed/accountData';
import { generateScenario } from './demoSeed/generateScenario';
import { DEMO_DIET_VERSIONS, type DemoDietVersion } from './demoSeed/scenario';

mock.module('./analytics.service', { namedExports: { captureServerEvent: mock.fn() } });

type Doc = Record<string, unknown>;


const TZ = 'America/Sao_Paulo';
const NOW = new Date('2026-12-22T00:00:00.000Z');
const scenario = generateScenario({ today: toLocalDate(NOW, TZ), timeZone: TZ, now: NOW });

let db: DietMarkingFakeDb;
let preflightDemoSeed: typeof import('./demoSeed/preflight').preflightDemoSeed;
let DEMO_PREFLIGHT_CODES: typeof import('./demoSeed/preflight').DEMO_PREFLIGHT_CODES;
let userId: mongoose.Types.ObjectId;

const granted = () => ({ status: 'granted', version: HEALTH_DATA_CONSENT_VERSION, at: subYears(NOW, 1) });

function addUser(overrides: Doc = {}): void {
  userId = new mongoose.Types.ObjectId();
  db.nutrition.users.push({
    _id: userId,
    email: 'cpn40-preflight@test.blendi.local',
    timezone: TZ,
    goal: 'Muscle',
    weightGoal: 'maintain',
    dailyCalorieTarget: 2200,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    birthDate: subYears(NOW, 30),
    biologicalSex: 'female',
    activityLevel: 'moderatelyActive',
    hasRealBodyProfile: false,
    isPro: true,
    healthDataConsent: granted(),
    ...overrides,
  });
}

/** As versões do cenário com outras calorias declaradas (treino e descanso). */
function versionsWithCalories(calories: number): DemoDietVersion[] {
  return DEMO_DIET_VERSIONS.map(version => ({
    ...version,
    targets: {
      training: { ...version.targets.training, calories },
      rest: { ...version.targets.rest, calories },
    },
  }));
}

/** Nada gravado: nenhum documento em coleção nenhuma e a conta igual. */
function assertNothingWritten(before: string): void {
  const { nutrition, diet } = db;
  for (const list of [
    nutrition.foodLogs, nutrition.dailyTargets, nutrition.blendLogs, nutrition.hydrationLogs, nutrition.supplementLogs,
    nutrition.activityDays, nutrition.xpLogs, nutrition.dailyMissions, nutrition.weeklyReports,
    diet.userFoods, diet.savedMeals, diet.dietPlans,
  ]) {
    assert.equal(list.length, 0);
  }
  assert.equal(JSON.stringify(nutrition.users), before);
}

async function expectRefusal(code: string, options: { versions?: DemoDietVersion[]; author?: 'self' } = {}): Promise<void> {
  const before = JSON.stringify(db.nutrition.users);
  await assert.rejects(preflightDemoSeed(userId, scenario, options), (error: Error) => {
    assert.ok(error instanceof DemoSeedRefusal);
    assert.ok(error.message.includes(code), error.message);
    // Só o código: nenhum número (meta, piso, idade) nem dado da conta.
    assert.doesNotMatch(error.message, /\d{3,}/);
    assert.ok(!error.message.includes(String(userId)) && !error.message.includes('@'));
    return true;
  });
  assertNothingWritten(before);
}

describe('CP-N4.0 — conferência prévia (regras reais do serviço)', () => {
  before(async () => {
    db = installDietMarkingFakes();
    ({ preflightDemoSeed, DEMO_PREFLIGHT_CODES } = await import('./demoSeed/preflight.js'));
  });

  beforeEach(() => db.reset());

  it('conta adulta com consentimento dado: as duas versões do cenário passam, sem gravar nada', async () => {
    addUser();
    const before = JSON.stringify(db.nutrition.users);
    await preflightDemoSeed(userId, scenario);
    assertNothingWritten(before);
  });

  it('consentimento recusado → consent/health-data-declined', async () => {
    addUser({ healthDataConsent: { ...granted(), status: 'declined' } });
    await expectRefusal(TARGETS_ERROR_CODES.healthDataConsentDeclined);
  });

  it('sem consentimento ou numa versão antiga → consentimento exigido', async () => {
    addUser({ healthDataConsent: null });
    await expectRefusal(DEMO_PREFLIGHT_CODES.consentRequired);
    db.reset();
    addUser({ healthDataConsent: { ...granted(), version: HEALTH_DATA_CONSENT_VERSION - 1 } });
    await expectRefusal(DEMO_PREFLIGHT_CODES.consentRequired);
  });

  it('piso: da nutricionista só avisa (o serviço não pede confirmação) — passa; dieta própria abaixo do piso → targets/floor-confirmation-required', async () => {
    addUser();
    await preflightDemoSeed(userId, scenario, { versions: versionsWithCalories(900) });
    await expectRefusal(TARGETS_ERROR_CODES.floorConfirmationRequired, { versions: versionsWithCalories(900), author: 'self' });
  });

  it('teto: acima do limite de meta → recusa (o schema da dieta usa as mesmas faixas do teto e barra antes do resolvedor)', async () => {
    addUser();
    await expectRefusal(DEMO_PREFLIGHT_CODES.dietInvalid, { versions: versionsWithCalories(DAILY_CALORIE_TARGET_MAX + 1) });
  });

  it('menor: dieta da nutricionista com déficit só avisa (passa); dieta própria com déficit → targets/minor-deficit-blocked', async () => {
    addUser({ birthDate: subYears(NOW, 15), hasRealBodyProfile: true, weight: 60, height: 165 });
    await preflightDemoSeed(userId, scenario, { versions: versionsWithCalories(1500) });
    await expectRefusal(TARGETS_ERROR_CODES.minorDeficitBlocked, { versions: versionsWithCalories(1500), author: 'self' });
  });

  it('conta que sumiu → recusa sem gravar', async () => {
    userId = new mongoose.Types.ObjectId();
    await assert.rejects(preflightDemoSeed(userId, scenario), DemoSeedRefusal);
  });
});
