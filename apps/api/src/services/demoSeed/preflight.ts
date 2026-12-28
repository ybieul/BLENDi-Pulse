// apps/api/src/services/demoSeed/preflight.ts
// CP-N4.0 — Conferência prévia do seed de demonstração: roda no dry-run e no
// --apply ANTES do backup e de qualquer apagamento. Diz se o cenário vai
// passar nas regras de meta da conta, para o script não descobrir no meio
// (depois de já ter apagado) que o putTargets recusa.
//
// Nada de regra copiada: monta a dieta de cada versão do cenário com as
// funções do próprio serviço (buildDietPlanContent valida os itens como o
// PUT /diet-plan; loadDietForTargets prepara a dieta para as metas) e roda
// checkTargetsChange, as mesmas regras do PUT /users/me/targets
// (consentimento recusado, dieta indisponível ou acima do teto, menor com
// déficit, piso sem confirmação), com um resolvedor que lê a dieta do
// cenário em vez da gravada. Cada versão é conferida no instante em que o
// cenário a grava (idade e "hoje" daquele dia).
//
// Além das regras do serviço, o seed exige o consentimento de dados de
// saúde DADO na versão atual (o cenário inteiro é dado de saúde).
//
// Recusa = DemoSeedRefusal com o CÓDIGO (e o motivo do código, quando há),
// nunca valores (meta, piso, idade) nem dado pessoal. Nada é gravado aqui.
import { putDietPlanSchema, putTargetsSchema, type DietAuthor, type LocalDate } from '@blendi/shared';
import mongoose from 'mongoose';

import { isHealthDataConsentRequired } from '../../utils/targetProfile.utils';
import { toDietFoodLookup, type StoredUserFood } from '../dietFoods.service';
import { buildDietPlanContent, type StoredDietPlan } from '../dietPlan.service';
import { createTargetResolver, isConsentDeclined, loadDietForTargets } from '../targetResolution.service';
import { checkTargetsChange, loadTargetsUser } from '../targets.service';
import { DemoSeedRefusal } from './accountData';
import { buildDietPlanInput, demoFoodInput } from './applyScenario';
import type { DemoScenario } from './generateScenario';
import {
  DEMO_DIET_VERSIONS,
  DEMO_FOODS,
  DEMO_SCENARIO_SEED,
  DEMO_TARGET_MODE,
  DEMO_TARGETS_BASIS,
  type DemoDietVersion,
  type DemoFoodKey,
} from './scenario';

/** Códigos próprios da conferência (os outros vêm do serviço). */
export const DEMO_PREFLIGHT_CODES = {
  consentRequired: 'demoSeed/health-data-consent-required',
  dietInvalid: 'demoSeed/diet-invalid',
} as const;

function refusal(code: string, reason?: unknown): DemoSeedRefusal {
  const detail = typeof reason === 'string' ? ` (${reason})` : '';
  return new DemoSeedRefusal(`Conferência prévia recusou: ${code}${detail}. Nada foi apagado nem gravado.`);
}

/** O código do erro do serviço (dietApiError) e o motivo, sem valores. */
function asRefusal(error: unknown): DemoSeedRefusal {
  const { code, data } = (error ?? {}) as { code?: unknown; data?: { reason?: unknown } };
  if (typeof code === 'string') return refusal(code, data?.reason);
  return refusal(DEMO_PREFLIGHT_CODES.dietInvalid);
}

/** Os instantes em que o cenário grava cada versão da dieta. */
function versionInstants(scenario: DemoScenario): Array<{ versionIndex: number; at: Date }> {
  const instants: Array<{ versionIndex: number; at: Date }> = [];
  for (const day of scenario.days) {
    for (const event of day.events) {
      if (event.type === 'setup') instants.push({ versionIndex: 0, at: event.at });
      if (event.type === 'dietVersion') instants.push({ versionIndex: event.versionIndex, at: event.at });
    }
  }
  return instants;
}

export async function preflightDemoSeed(
  userId: unknown,
  scenario: DemoScenario,
  /** versions/author: só para os testes (padrão = o cenário). */
  options: { seed?: string; versions?: readonly DemoDietVersion[]; author?: DietAuthor } = {}
): Promise<void> {
  const seed = options.seed ?? DEMO_SCENARIO_SEED;
  const versions = options.versions ?? DEMO_DIET_VERSIONS;
  const user = await loadTargetsUser(userId).catch(() => {
    throw new DemoSeedRefusal('A conta sumiu no meio: nada foi feito.');
  });

  if (isConsentDeclined(user)) throw refusal('consent/health-data-declined');
  if (isHealthDataConsentRequired((user.healthDataConsent ?? null) as Parameters<typeof isHealthDataConsentRequired>[0])) throw refusal(DEMO_PREFLIGHT_CODES.consentRequired);

  // Os alimentos do cenário como ficariam gravados (ids provisórios).
  const foodIds = new Map<DemoFoodKey, string>();
  const stored = new Map<string, StoredUserFood>();
  for (const food of DEMO_FOODS) {
    const input = demoFoodInput(food, seed);
    const _id = new mongoose.Types.ObjectId();
    foodIds.set(food.key, String(_id));
    stored.set(String(_id), {
      _id,
      userId: new mongoose.Types.ObjectId(String(userId)),
      name: input.name,
      base: input.base,
      calories: input.calories,
      protein: input.protein,
      carbs: input.carbs,
      fat: input.fat,
      ...(input.unitWeightGrams != null && { unitWeightGrams: input.unitWeightGrams }),
      servings: [],
      origin: input.origin,
    } as unknown as StoredUserFood);
  }
  const foods = toDietFoodLookup(stored);
  const targetsInput = putTargetsSchema.parse({ mode: DEMO_TARGET_MODE, basis: DEMO_TARGETS_BASIS });

  for (const { versionIndex, at } of versionInstants(scenario)) {
    try {
      const input = putDietPlanSchema.parse(buildDietPlanInput(versionIndex, foodIds, versions, options.author));
      const content = buildDietPlanContent(user, input, foods);
      const plan = {
        _id: new mongoose.Types.ObjectId(),
        userId: user._id,
        version: versionIndex + 1,
        revision: versionIndex + 1,
        activeFrom: scenario.from,
        status: 'active',
        ...content,
      } as unknown as StoredDietPlan;
      const diet = await loadDietForTargets(user, plan, foods);
      const resolver = createTargetResolver(user, at, { dietFor: async (_date: LocalDate) => diet });
      await checkTargetsChange(user, targetsInput, resolver);
    } catch (error) {
      if (error instanceof DemoSeedRefusal) throw error;
      throw asRefusal(error);
    }
  }
}
