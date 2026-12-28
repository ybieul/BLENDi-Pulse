// apps/api/src/services/targets.service.ts
// CP-N3.4 — Metas por modo (GET/PUT /users/me/targets), aviso único
// (POST /users/me/targets/notice/ack), consentimento de dados de saúde
// (POST /users/me/consents/health-data) e os efeitos da dieta na meta do dia
// (PUT/DELETE /diet-plan e PATCH /user-foods/:id com o modo dieta).
//
// Por que uma rota nova e não o PATCH /users/me (decisão de desenho 1):
// códigos próprios (400 menor, 409 piso/dieta indisponível, 403 recusa), uma
// operação atômica de configuração (modo + base + metas manuais + confirmação
// do piso) e o PATCH continua igual para os builds antigos.
//
// PUT /users/me/targets, na ordem:
// 1. consentimento recusado → 403 'consent/health-data-declined' (decisão 8);
// 2. resolve HOJE com a configuração NOVA (sem a meta anterior, para saber se
//    o modo serve de verdade);
// 3. modo dieta sem dieta no dia → 409 'targets/diet-unavailable'
//    { reason: 'dietMissing' }; dieta que não vira meta (incompleta sem metas
//    declaradas, ou acima do teto) → 409 com reason 'dietIncomplete' /
//    'dietAboveCap' (decisão de desenho 8);
// 4. menor com déficit fora da nutricionista (resolved.blocked) em QUALQUER
//    tipo de dia da dieta (Pro: os 7 dias da semana) → 400
//    'targets/minor-deficit-blocked' (decisão 1);
// 5. abaixo do piso sem confirmação (floorConfirmationNeeded) em qualquer
//    tipo de dia → 409 'targets/floor-confirmation-required' com o MENOR
//    valor { floorKcal, calories }; com confirmFloor: true grava
//    floorConfirmedAt e floorConfirmedFor = o MENOR valor abaixo do piso
//    entre os tipos (todo valor ≥ ele conta como confirmado —
//    applyFloorConfirmation), para nenhum tipo pedir de novo (decisão 2).
//    Nutricionista nunca pede. {mode:'app', confirmFloor:true} é a
//    confirmação do piso do modo app (o app chama depois do PATCH /users/me
//    que deixou a meta abaixo do piso);
// 6. âncora do passado (A3), grava a configuração, grava o dia
//    (recordTargetChangeOrThrow: propaga o erro, A8) e reconfere as metas de
//    hoje (XP/missão).
//
// Recusa do consentimento (decisão 8, C6, C14): limpa de fato o corpo
// (weight, height, targetWeight, weightHistory), as metas manuais, a
// confirmação do piso e o marcador de data real; volta ao PLACEHOLDER os
// campos obrigatórios do schema (birthDate, biologicalSex, activityLevel,
// weightGoal — WeightLoss mantém 'lose' — e hasRealBodyProfile false); as
// metas do BLENDi voltam ao padrão de conta (ACCOUNT_DEFAULT_*) e o modo
// volta a 'app'. A meta é gravada a partir de HOJE (o passado — DailyTarget e
// FoodLog — não muda; a dieta cadastrada fica, mas não vira meta). Aceitar de
// novo só reabilita: nada é restaurado.
//
// Nenhum log com valor (meta, peso, idade, sexo, consentimento); nada no
// PostHog (o evento de consentimento ficou de fora: o catálogo de eventos é
// do shared).

import {
  ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET,
  ADULT_AGE_YEARS,
  ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET,
  HEALTH_DATA_CONSENT_VERSION,
  PERCENT_BASE,
  TARGETS_ERROR_CODES,
  completePartialTargets,
  floorConfirmationNeeded,
  isWithinTargetCaps,
  targetDayTypeFor,
  type HealthDataConsentInput,
  type HealthDataConsentState,
  type NutrientTotals,
  type PutTargetsData,
  type ResolvedTargets,
  type TargetNoticeCode,
  type TargetsStateResponse,
} from '@blendi/shared';

import { UserModel, type IUserHealthDataConsent } from '../models/User';
import { getAccountCreationBodyProfileDefaults, getAccountCreationMacroTargets } from '../utils/accountDefaults.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { serializeHealthDataConsent } from '../utils/targetProfile.utils';
import {
  TARGET_USER_FIELDS,
  anchorPastTargets,
  previousTargetBefore,
  recordTargetChangeOrThrow,
  recordTargetChangeSafely,
  type TargetUser,
} from './dailyTarget.service';
import { onTodayChangedSafely } from './dayEffects.service';
import { dietApiError } from './dietFoods.service';
import { createTargetResolver, isConsentDeclined, type LoadedDiet, type TargetResolver } from './targetResolution.service';

const notFound = () => dietApiError(404, 'resource/not-found', 'User not found.');

async function loadUser(userId: unknown): Promise<TargetUser> {
  const user = await UserModel.findById(userId).select(TARGET_USER_FIELDS).lean<TargetUser>();
  if (!user) throw notFound();
  return user;
}

/** CP-N4.0 — a conta como o PUT a lê (conferência prévia do seed). */
export const loadTargetsUser = loadUser;

const pick4 = (value: NutrientTotals | null | undefined): NutrientTotals | null =>
  value ? { calories: value.calories, protein: value.protein, carbs: value.carbs, fat: value.fat } : null;

/** Prévia de cada tipo de dia da dieta: as duas bases lado a lado (tela Metas). */
function dietDayTypePreviews(diet: LoadedDiet, resolver: TargetResolver, fallbackProtein: number) {
  return diet.forTargets.days.map(day => {
    const completed = day.declaredTargets ? completePartialTargets(day.declaredTargets, fallbackProtein) : null;
    const declared = pick4(completed);
    const calculated = day.mealsComplete ? pick4(day.mealsTotals) : null;
    const chosen = resolver.basis === 'calculated' ? (calculated ?? declared) : (declared ?? calculated);
    const differencePercent =
      declared && calculated && declared.calories > 0
        ? Math.round(((calculated.calories - declared.calories) / declared.calories) * PERCENT_BASE)
        : null;
    return {
      dayTypeId: day.dayTypeId,
      name: diet.dayTypeNames.get(day.dayTypeId) ?? day.dayTypeId,
      declared,
      calculated,
      differencePercent,
      mealsComplete: day.mealsComplete,
      aboveCap: chosen ? !isWithinTargetCaps(chosen) : false,
    };
  });
}

const dietOnly = (resolved: ResolvedTargets): ResolvedTargets | null => (resolved.source === 'diet_plan' ? resolved : null);

/** GET /users/me/targets (e a resposta do PUT): targetsStateSchema do shared. */
export async function buildTargetsState(user: TargetUser, now: Date): Promise<TargetsStateResponse> {
  const resolver = createTargetResolver(user, now);
  const today = resolver.today;
  const previous = resolver.mode === 'diet' ? await previousTargetBefore(user, today) : null;
  const current = await resolver.resolve(today, { previous });
  const app = await resolver.resolve(today, { overrides: { mode: 'app' } });
  const manual =
    resolver.personalizationAllowed && user.manualTargets
      ? await resolver.resolve(today, { overrides: { mode: 'manual' } })
      : null;
  const diet = resolver.personalizationAllowed ? await resolver.dietFor(today) : null;

  let dietPreview: TargetsStateResponse['previews']['diet'] = null;
  if (diet) {
    const declared = await resolver.resolve(today, { overrides: { mode: 'diet', basis: 'declared' } });
    const calculated = await resolver.resolve(today, { overrides: { mode: 'diet', basis: 'calculated' } });
    dietPreview = {
      author: diet.plan.author,
      declared: dietOnly(declared.resolved),
      calculated: dietOnly(calculated.resolved),
      dayTypes: dietDayTypePreviews(diet, resolver, user.dailyProteinTarget),
      todayDayTypeId: targetDayTypeFor(diet.forTargets, today, resolver.planIsPro),
    };
  }

  const manualStored = user.manualTargets;
  return {
    mode: resolver.mode,
    basis: resolver.basis,
    manual: manualStored
      ? {
          calories: manualStored.calories ?? null,
          protein: manualStored.protein ?? null,
          carbs: manualStored.carbs ?? null,
          fat: manualStored.fat ?? null,
        }
      : null,
    floorConfirmedFor: user.floorConfirmedFor ?? null,
    minor: resolver.minor,
    isPro: resolver.planIsPro,
    personalizationAllowed: resolver.personalizationAllowed,
    today: { ...current.resolved, localDate: today },
    previews: { app: app.resolved, manual: manual?.resolved ?? null, diet: dietPreview },
    notice: user.targetNotice?.code ?? null,
  };
}

export async function getTargetsState(userId: unknown, now: Date): Promise<TargetsStateResponse> {
  return buildTargetsState(await loadUser(userId), now);
}

/** PUT /users/me/targets (regras no cabeçalho). */
/**
 * CP-N4.0 — As regras do PUT /users/me/targets, sem gravar nada:
 * consentimento recusado (403), dieta indisponível ou acima do teto (409),
 * menor com déficit (400) e piso sem confirmação (409). Lança o mesmo erro
 * do PUT. O putTargets e a conferência prévia do seed de demonstração usam
 * (o seed passa um resolvedor com a dieta do cenário, ainda não gravada).
 */
export async function checkTargetsChange(
  user: TargetUser,
  input: PutTargetsData,
  resolver: TargetResolver
): Promise<{ lowestBelowFloor: ResolvedTargets | null }> {
  if (isConsentDeclined(user)) {
    throw dietApiError(403, TARGETS_ERROR_CODES.healthDataConsentDeclined, 'Health data consent was declined.');
  }

  const manual = input.manual ?? user.manualTargets ?? null;
  const basis = input.basis ?? resolver.basis;
  const { resolved, byDayType, diet } = await resolver.resolve(resolver.today, {
    overrides: { mode: input.mode, basis, manual },
  });

  if (input.mode === 'diet') {
    if (!diet) {
      throw dietApiError(409, TARGETS_ERROR_CODES.dietUnavailable, 'There is no active diet plan.', { data: { reason: 'dietMissing' } });
    }
    if (resolved.source !== 'diet_plan') {
      const reason = resolved.warnings.some(warning => warning.code === 'dietAboveCap') ? 'dietAboveCap' : 'dietIncomplete';
      throw dietApiError(409, TARGETS_ERROR_CODES.dietUnavailable, 'The diet plan cannot be used as the daily target.', {
        data: { reason },
      });
    }
  }
  if (byDayType.some(result => result.blocked)) {
    throw dietApiError(400, TARGETS_ERROR_CODES.minorDeficitBlocked, `A deficit target is not available for users under ${ADULT_AGE_YEARS}.`);
  }
  // O menor valor entre os tipos de dia: o que a pessoa vê no 409 e o que a
  // confirmação grava (cobre todos os tipos de uma vez).
  const lowest = (results: ResolvedTargets[]) =>
    results.reduce<ResolvedTargets | null>(
      (min, result) => (min === null || result.targets.calories < min.targets.calories ? result : min),
      null
    );
  const needingConfirmation = lowest(byDayType.filter(result => floorConfirmationNeeded(result)));
  if (needingConfirmation && input.confirmFloor !== true) {
    throw dietApiError(409, TARGETS_ERROR_CODES.floorConfirmationRequired, 'The target is below the calorie floor.', {
      data: { floorKcal: needingConfirmation.floorKcal, calories: needingConfirmation.targets.calories },
    });
  }
  const lowestBelowFloor = lowest(byDayType.filter(result => result.warnings.some(warning => warning.code === 'belowFloor')));
  return { lowestBelowFloor };
}

export async function putTargets(userId: unknown, input: PutTargetsData, now: Date): Promise<TargetsStateResponse> {
  const user = await loadUser(userId);
  const { lowestBelowFloor } = await checkTargetsChange(user, input, createTargetResolver(user, now));

  // A3: a meta que valia ANTES fica nos dias passados.
  await anchorPastTargets(user, now);

  const set: Record<string, unknown> = {
    targetMode: input.mode,
    ...(input.basis !== undefined && { dietTargetsBasis: input.basis }),
    ...(input.manual !== undefined && { manualTargets: { ...input.manual } }),
    ...(input.confirmFloor === true &&
      lowestBelowFloor && { floorConfirmedAt: now, floorConfirmedFor: lowestBelowFloor.targets.calories }),
  };
  const updated = await UserModel.updateOne({ _id: user._id }, { $set: set }, { runValidators: true });
  if (updated.matchedCount === 0) throw notFound();

  await recordTargetChangeOrThrow(user, now);
  await onTodayChangedSafely(user._id, user.timezone, now);
  return buildTargetsState(await loadUser(user._id), now);
}

/** POST /users/me/targets/notice/ack — some o aviso único se for o mesmo código (idempotente). */
export async function ackTargetNotice(userId: unknown, code: TargetNoticeCode): Promise<void> {
  await UserModel.updateOne({ _id: userId, 'targetNotice.code': code }, { $unset: { targetNotice: 1 } });
}

/** Campos limpos de fato na recusa (se existiam). */
const DECLINE_UNSET_FIELDS = [
  'weight',
  'height',
  'targetWeight',
  'manualTargets',
  'floorConfirmedAt',
  'floorConfirmedFor',
  'birthDateSetAt',
] as const;

/** Campos que voltam ao placeholder/padrão na recusa (sempre). */
const DECLINE_RESET_FIELDS = [
  'birthDate',
  'biologicalSex',
  'activityLevel',
  'weightGoal',
  'hasRealBodyProfile',
  'dailyCalorieTarget',
  'dailyProteinTarget',
  'dailyCarbTarget',
  'dailyFatTarget',
  'targetMode',
] as const;

type ConsentUser = TargetUser & {
  weightHistory?: unknown[];
  targetWeight?: number | null;
  floorConfirmedAt?: Date | null;
  healthDataConsent?: IUserHealthDataConsent | null;
};

/** POST /users/me/consents/health-data (regras no cabeçalho). */
export async function recordHealthDataConsent(
  userId: unknown,
  input: HealthDataConsentInput,
  now: Date
): Promise<{ healthDataConsent: HealthDataConsentState; cleared: string[] }> {
  if (input.version !== HEALTH_DATA_CONSENT_VERSION) {
    throw dietApiError(400, TARGETS_ERROR_CODES.consentVersionMismatch, 'The consent version is not the current one.', {
      data: { currentVersion: HEALTH_DATA_CONSENT_VERSION },
    });
  }
  const user = await UserModel.findById(userId)
    .select({ ...TARGET_USER_FIELDS, weightHistory: 1, targetWeight: 1, floorConfirmedAt: 1 })
    .lean<ConsentUser>();
  if (!user) throw notFound();

  const previous = user.healthDataConsent ?? null;
  const statusChanged = previous !== null && previous.status !== input.status;
  const consent: IUserHealthDataConsent = {
    status: input.status,
    version: input.version,
    at: now,
    changedAt: statusChanged ? now : (previous?.changedAt ?? null),
    previousStatus: statusChanged ? previous.status : (previous?.previousStatus ?? null),
  };

  if (input.status === 'granted') {
    await UserModel.updateOne({ _id: user._id }, { $set: { healthDataConsent: consent } }, { runValidators: true });
    return { healthDataConsent: serializeHealthDataConsent(consent) as HealthDataConsentState, cleared: [] };
  }

  // Recusa: âncora ANTES (o passado guarda a meta que valia), depois limpa.
  await anchorPastTargets(user, now);
  const cleared = [
    ...DECLINE_UNSET_FIELDS.filter(field => user[field as keyof ConsentUser] !== undefined && user[field as keyof ConsentUser] !== null),
    ...((user.weightHistory ?? []).length > 0 ? ['weightHistory'] : []),
    ...DECLINE_RESET_FIELDS,
  ];
  const placeholders = getAccountCreationBodyProfileDefaults(user.goal ?? undefined);
  await UserModel.updateOne(
    { _id: user._id },
    {
      $set: {
        healthDataConsent: consent,
        ...placeholders,
        hasRealBodyProfile: false,
        weightHistory: [],
        dailyCalorieTarget: ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET,
        dailyProteinTarget: ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET,
        ...getAccountCreationMacroTargets(ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET, ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET),
        targetMode: 'app',
      },
      $unset: Object.fromEntries(DECLINE_UNSET_FIELDS.map(field => [field, 1])),
    },
    { runValidators: true }
  );
  await recordTargetChangeOrThrow(user, now);
  await onTodayChangedSafely(user._id, user.timezone, now);
  return { healthDataConsent: serializeHealthDataConsent(consent) as HealthDataConsentState, cleared };
}

// ─── Dieta como meta (PUT/DELETE /diet-plan, PATCH /user-foods/:id) ──────────

/**
 * ANTES de gravar a dieta/alimento: no modo dieta, a âncora (A3). Melhor
 * esforço: a dieta é o que a pessoa pediu; a âncora só protege a leitura
 * do passado.
 */
export async function beforeDietTargetChange(user: TargetUser, now: Date): Promise<void> {
  if (user.targetMode !== 'diet') return;
  try {
    await anchorPastTargets(user, now);
  } catch (error) {
    logger.warn('nutrition/target-write-failed', 'Falha ao gravar a âncora da meta (dieta).', {
      operation: 'anchor',
      ...describeErrorForLog(error),
    });
  }
}

/**
 * DEPOIS de gravar a dieta/alimento, no modo dieta (A4, D7): a meta de hoje
 * (e dos futuros já gravados) é refeita com a dieta nova e as metas de hoje
 * reconferidas. DELETE da dieta (decisão 5): volta ao modo app e deixa o
 * aviso único 'dietDeactivatedFallback' (GET /users/me, GET
 * /users/me/targets e os warnings de /nutrition/targets).
 */
export async function afterDietTargetChange(user: TargetUser, now: Date, options: { deactivated?: boolean } = {}): Promise<void> {
  if (user.targetMode !== 'diet') return;
  if (options.deactivated) {
    await UserModel.updateOne(
      { _id: user._id, targetMode: 'diet' },
      { $set: { targetMode: 'app', targetNotice: { code: 'dietDeactivatedFallback', at: now } } }
    );
  }
  await recordTargetChangeSafely(user, now);
  await onTodayChangedSafely(user._id, user.timezone, now);
}

