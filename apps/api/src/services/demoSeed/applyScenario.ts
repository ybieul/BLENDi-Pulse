// apps/api/src/services/demoSeed/applyScenario.ts
// CP-N4.0 — Grava o cenário (generateScenario) PELO CÓDIGO REAL, do dia mais
// antigo para o mais novo. Cada ação passa pelo mesmo schema do shared que a
// rota usa (o corpo do POST) e pela MESMA função de serviço, seguida dos
// mesmos efeitos que o controller da rota chama, na mesma ordem:
//
//   marcação  → markDietMealSchema → markDietMeal → onDayChanged
//   rápido    → createFoodLogSchema → createManualFoodLog → onDayChanged
//   alimento  → userFoodLogSchema → createUserFoodLog → onDayChanged
//   salva     → logSavedMealSchema → logSavedMeal → onDayChanged
//   blend     → createBlendLogSchema → janela/teto → createBlendWithFoodLog →
//               ensureDailyTarget → blendCount → onDayChanged → XP do blend
//   água      → createHydrationLogSchema → createHydrationLog → onDayChanged
//   suplemento→ o check do controller (SupplementLog do dia) → onDayChanged
//   dieta     → putDietPlanSchema → before/putDietPlan/afterDietTargetChange
//   metas     → putTargetsSchema → putTargets
//   stack     → supplementItemSchema → $set do stack → onDayChanged (hoje)
//   relatório → storeWeeklyReport (o mesmo do job; CP-N4.4: grátis e Pro)
//
// CP-N4.5: os registros levam a hora do toque (loggedAt; no blend, o
// completedAt), como o app manda — o servidor grava pela mesma regra
// (resolveLoggedAt).
//
// O "agora" de cada serviço é o instante simulado da ação (todos recebem
// `now`): a meta do dia sai da resolução real (tipo de dia, piso), o streak
// pela tolerância real, o XP pelo dia certo. Onde o código usa o relógio
// real, ver o relatório do CP-N4.0:
//   • missões (updateMissionProgress não recebe `now`): só HOJE marca missão;
//     nos dias passados o ponto único roda com `missions: false`;
//   • createdAt/updatedAt (timestamps do Mongoose): depois de cada gravação
//     o instante simulado é gravado no documento (deps.stamp), para o Diário
//     mostrar a hora e a ordem certas; o XPLog NÃO (TTL de 90 dias pelo
//     createdAt) nem o DailyMission;
//   • lastLevelUp.awardedAt: quando o nível sobe num dia simulado, recebe o
//     instante da última ação do dia (o relatório usa para levelUpOccurred).
//
// Conta grátis: opção B vira A (o grátis não marca B; a adaptação vai no
// resultado). CP-N4.4: o relatório é gerado também para o grátis, como no
// job; `reportsSkippedFree` fica no resultado (sempre 0) para quem já lia.
// Nada aqui faz log nem imprime dado.

import {
  createBlendLogSchema,
  createFoodLogSchema,
  createHydrationLogSchema,
  createSavedMealSchema,
  createUserFoodSchema,
  isStreakEligible,
  logSavedMealSchema,
  markDietMealSchema,
  putDietPlanSchema,
  putTargetsSchema,
  resolveBlendEligibilityInstant,
  resolveLoggedAt,
  supplementItemSchema,
  userFoodLogSchema,
  type LocalDate,
  type PutDietPlanInput,
  type DietAuthor,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { FoodLogModel } from '../../models/FoodLog';
import { SupplementLogModel } from '../../models/SupplementLog';
import { UserModel, type IUserSupplement, type IUserSupplementPeriod } from '../../models/User';
import { WeeklyReportModel } from '../../models/WeeklyReport';
import { todayLocalDateKey } from '../../utils/timezone.utils';
import { createBlendWithFoodLog, findBlendByClientRequestId } from '../blendFoodLog.service';
import { TARGET_USER_FIELDS, ensureDailyTargetSafely, type TargetUser } from '../dailyTarget.service';
import { onDayChanged } from '../dayEffects.service';
import { awardBlendXP } from '../dayGoals.service';
import { markDietMeal } from '../dietMealLog.service';
import { putDietPlan } from '../dietPlan.service';
import { assertDailyCapacity, assertWithinWindow, createManualFoodLog } from '../foodLog.service';
import { createHydrationLog } from '../hydration.service';
import { updateMissionProgress } from '../missionProgress.service';
import { createSavedMeal, logSavedMeal } from '../savedMeal.service';
import { afterDietTargetChange, beforeDietTargetChange, putTargets } from '../targets.service';
import { createUserFood, loadIsPro } from '../userFood.service';
import { createUserFoodLog } from '../userFoodLog.service';
import { buildStackChange } from '../supplementStackHistory.service';
import type { AccountDataCollection } from './accountData';
import { deterministicUuid, type DemoEvent, type DemoEventType, type DemoScenario } from './generateScenario';
import {
  DEMO_BLENDI_MODEL,
  DEMO_BLENDS,
  DEMO_DIET_AUTHOR,
  DEMO_DIET_IDS,
  DEMO_DIET_SOURCE,
  DEMO_DIET_VERSIONS,
  DEMO_FOODS,
  DEMO_SAVED_MEAL,
  DEMO_SCENARIO_SEED,
  DEMO_SUPPLEMENTS,
  DEMO_SUPPLEMENT_DAILY_COUNT,
  DEMO_TARGETS_BASIS,
  DEMO_TARGET_MODE,
  DEMO_TRAINING_WEEKDAYS,
  type DemoDietVersion,
  type DemoFood,
  type DemoFoodKey,
  type DemoItem,
  type DemoMealKey,
  type DemoOptionLabel,
  type DemoSupplementKey,
} from './scenario';
import { DEMO_TEXTS } from './scenarioTexts';

export interface ApplyScenarioDeps {
  /** Grava o instante simulado em createdAt/updatedAt de um documento da conta. */
  stamp(collection: AccountDataCollection, id: unknown, at: Date, fields: ReadonlyArray<'createdAt' | 'updatedAt'>): Promise<void>;
  /** O mesmo do job (notifications.jobs.storeWeeklyReport). */
  storeWeeklyReport(userId: unknown, weekStartDate: string, weekEndDate: string, now: Date): Promise<unknown>;
  /** Chamado ao fim de cada dia (progresso no terminal: só contagens). */
  onDayDone?(index: number, total: number): void;
  seed?: string;
}

export interface ApplyScenarioResult {
  applied: Record<DemoEventType, number>;
  /** Conta grátis: marcações de B gravadas como A; relatórios não gerados. */
  adaptations: { optionBAsA: number; reportsSkippedFree: number };
  /** Blends criados (o manifesto desconta do blendCount na limpeza). */
  blendsCreated: number;
  /** supplementId de cada suplemento posto no stack. */
  supplementIds: string[];
  /** Plano da conta (getEntitlement) durante o seed. */
  pro: boolean;
}

interface Context {
  userId: mongoose.Types.ObjectId;
  user: TargetUser;
  pro: boolean;
  seed: string;
  today: LocalDate;
  foodIds: Map<DemoFoodKey, string>;
  savedMealId: string | null;
  supplementIds: Map<DemoSupplementKey, string>;
  result: ApplyScenarioResult;
  deps: ApplyScenarioDeps;
}

async function loadUser(userId: mongoose.Types.ObjectId): Promise<TargetUser> {
  const user = await UserModel.findById(userId).select(TARGET_USER_FIELDS).lean<TargetUser>();
  if (!user) throw new Error('A conta sumiu no meio do seed.');
  return user;
}

// ─── Montagem dos corpos (os mesmos das rotas) ───────────────────────────────

const mealId = (key: DemoMealKey) => DEMO_DIET_IDS.meals[key];
const optionId = (meal: DemoMealKey, label: DemoOptionLabel) => `${mealId(meal)}_${label}`;

function foodIdOf(ctx: Pick<Context, 'foodIds'>, key: DemoFoodKey): string {
  const id = ctx.foodIds.get(key);
  if (!id) throw new Error('Alimento do cenário sem id (setup não rodou).');
  return id;
}

/** Item no formato do app (refeição salva, "comi diferente"). */
function toAppItem(ctx: Pick<Context, 'foodIds'>, item: DemoItem) {
  if (item.kind === 'total') {
    return { kind: 'total' as const, name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
  }
  return { kind: 'food' as const, userFoodId: foodIdOf(ctx, item.food), quantity: item.quantity, unit: item.unit };
}

/** O corpo do POST /user-foods de um alimento do cenário (setup e conferência prévia). */
export function demoFoodInput(food: DemoFood, seed: string) {
  return createUserFoodSchema.parse({
    name: DEMO_TEXTS.foods[food.key],
    base: food.base,
    calories: food.calories,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    ...(food.unitWeightGrams !== undefined && { unitWeightGrams: food.unitWeightGrams }),
    origin: 'manual',
    clientRequestId: deterministicUuid(`${seed}|food|${food.key}`),
  });
}

/** O corpo do PUT /diet-plan de uma versão do cenário. */
export function buildDietPlanInput(
  versionIndex: number,
  foodIds: ReadonlyMap<DemoFoodKey, string>,
  versions: readonly DemoDietVersion[] = DEMO_DIET_VERSIONS,
  author: DietAuthor = DEMO_DIET_AUTHOR
): PutDietPlanInput {
  const version = versions[versionIndex];
  if (!version) throw new Error('Versão da dieta inexistente no cenário.');
  const ctx = { foodIds: foodIds as Map<DemoFoodKey, string> };
  return {
    author,
    source: DEMO_DIET_SOURCE,
    dayTypes: [
      {
        id: DEMO_DIET_IDS.trainingDayType,
        name: DEMO_TEXTS.dayTypes.training,
        weekdays: [...DEMO_TRAINING_WEEKDAYS],
        declaredTargets: { ...version.targets.training },
      },
      { id: DEMO_DIET_IDS.restDayType, name: DEMO_TEXTS.dayTypes.rest, weekdays: [], declaredTargets: { ...version.targets.rest } },
    ],
    meals: version.meals.map(meal => ({
      id: mealId(meal.key),
      name: DEMO_TEXTS.meals[meal.key],
      time: meal.time,
      mealSlot: meal.mealSlot,
      dayTypeIds: [],
      referenceOptionId: optionId(meal.key, meal.referenceOption),
      options: meal.options.map(option => {
        const id = optionId(meal.key, option.label);
        if (option.totals) return { id, label: option.label, totals: { ...option.totals } };
        return {
          id,
          label: option.label,
          items: (option.items ?? []).map((item, index) => ({
            id: `${id}_${index}_${item.kind === 'food' ? item.food : 'total'}`,
            ...toAppItem(ctx, item),
          })),
        };
      }),
    })),
  };
}

// ─── Configuração ────────────────────────────────────────────────────────────

/** Os efeitos que o controller chama, com as missões só HOJE (ver o cabeçalho). */
async function effects(ctx: Context, localDate: LocalDate, now: Date, eligibleLocalDate: LocalDate | null): Promise<void> {
  await onDayChanged({
    userId: ctx.userId,
    timeZone: ctx.user.timezone,
    localDates: [localDate],
    now,
    eligibleLocalDate,
    missions: localDate === ctx.today,
  });
}

async function setDiet(ctx: Context, versionIndex: number, now: Date): Promise<void> {
  const data = putDietPlanSchema.parse(buildDietPlanInput(versionIndex, ctx.foodIds));
  const user = await loadUser(ctx.userId);
  await beforeDietTargetChange(user, now);
  await putDietPlan(user, data, now);
  await afterDietTargetChange(user, now);
}

async function setStack(ctx: Context, keys: readonly DemoSupplementKey[], now: Date): Promise<void> {
  const stack: IUserSupplement[] = keys.map((key, order) => {
    const definition = DEMO_SUPPLEMENTS.find(item => item.key === key);
    const parsed = supplementItemSchema.parse({
      name: DEMO_TEXTS.supplements[key],
      dosage: DEMO_TEXTS.supplementDosages[key],
      dailyTargetCount: DEMO_SUPPLEMENT_DAILY_COUNT,
      timing: definition?.timing,
      isActive: true,
    });
    let supplementId = ctx.supplementIds.get(key);
    if (!supplementId) {
      supplementId = deterministicUuid(`${ctx.seed}|supplement|${key}`);
      ctx.supplementIds.set(key, supplementId);
    }
    return { ...parsed, supplementId, order };
  });
  // CP-N4.2 — como o PUT: o histórico do stack no dia SIMULADO (a Vitamina D
  // entra com addedAt do dia em que o cenário a põe).
  const today = todayLocalDateKey(ctx.user.timezone, now);
  const current = await UserModel.findById(ctx.userId)
    .select({ supplementStack: 1, supplementStackHistory: 1 })
    .lean<{ supplementStack?: IUserSupplement[]; supplementStackHistory?: IUserSupplementPeriod[] }>();
  const change = buildStackChange(current?.supplementStack ?? [], current?.supplementStackHistory ?? [], stack, today);
  await UserModel.findByIdAndUpdate(
    ctx.userId,
    { $set: { supplementStack: change.supplementStack, supplementStackHistory: change.supplementStackHistory } },
    { new: true, runValidators: true }
  );
  await effects(ctx, today, now, today);
}

async function setup(ctx: Context, event: DemoEvent): Promise<void> {
  const now = event.at;
  for (const food of DEMO_FOODS) {
    const { userFood } = await createUserFood(ctx.userId, demoFoodInput(food, ctx.seed));
    ctx.foodIds.set(food.key, userFood.id);
  }

  const savedMeal = createSavedMealSchema.parse({
    name: DEMO_TEXTS.savedMeals[DEMO_SAVED_MEAL.key],
    mealSlot: DEMO_SAVED_MEAL.mealSlot,
    items: DEMO_SAVED_MEAL.items.map(item => toAppItem(ctx, item)),
    clientRequestId: deterministicUuid(`${ctx.seed}|savedMeal|${DEMO_SAVED_MEAL.key}`),
  });
  const created = await createSavedMeal(ctx.userId, savedMeal);
  ctx.savedMealId = created.savedMeal?.id ?? null;

  await setDiet(ctx, 0, now);
  await putTargets(ctx.userId, putTargetsSchema.parse({ mode: DEMO_TARGET_MODE, basis: DEMO_TARGETS_BASIS }), now);
  await setStack(
    ctx,
    DEMO_SUPPLEMENTS.filter(item => item.addedDaysAgo === null).map(item => item.key),
    now
  );
}

// ─── Registros ───────────────────────────────────────────────────────────────

async function stampFoodLog(ctx: Context, id: unknown, at: Date): Promise<void> {
  await ctx.deps.stamp('food_logs', id, at, ['createdAt', 'updatedAt']);
}

async function mark(ctx: Context, event: Extract<DemoEvent, { type: 'mark' }>): Promise<void> {
  let label = event.option;
  if (label === 'b' && !ctx.pro) {
    label = 'a';
    ctx.result.adaptations.optionBAsA += 1;
  }
  const data = markDietMealSchema.parse({
    localDate: event.localDate,
    status: event.status,
    ...(event.status !== 'skipped' && label !== undefined && { optionId: optionId(event.meal, label) }),
    ...(event.status === 'eaten' && event.portionFraction !== undefined && { portionFraction: event.portionFraction }),
    ...(event.status === 'deviated' && { items: (event.items ?? []).map(item => toAppItem(ctx, item)) }),
    clientRequestId: event.clientRequestId,
    clientMarkedAt: event.at.toISOString(),
  });
  const result = await markDietMeal(ctx.user, mealId(event.meal), data, event.at);
  await effects(ctx, result.localDate, event.at, result.eligibleLocalDate);
  await stampFoodLog(ctx, result.foodLog.id, event.at);
}

async function quickLog(ctx: Context, event: Extract<DemoEvent, { type: 'quickLog' }>): Promise<void> {
  const data = createFoodLogSchema.parse({
    localDate: event.localDate,
    mealSlot: event.mealSlot,
    clientRequestId: event.clientRequestId,
    loggedAt: event.at.toISOString(),
    items: event.items.map(item => {
      if (item.kind !== 'total') throw new Error('Registro rápido do cenário só com totais.');
      return { name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
    }),
  });
  const result = await createManualFoodLog(ctx.user, data, event.at);
  await effects(ctx, event.localDate, event.at, result.streakEligible ? event.localDate : null);
  await stampFoodLog(ctx, result.foodLog.id, event.at);
}

async function savedMealLog(ctx: Context, event: Extract<DemoEvent, { type: 'savedMealLog' }>): Promise<void> {
  if (!ctx.savedMealId) throw new Error('Refeição salva do cenário sem id (setup não rodou).');
  const data = logSavedMealSchema.parse({
    localDate: event.localDate,
    mealSlot: event.mealSlot,
    clientRequestId: event.clientRequestId,
    loggedAt: event.at.toISOString(),
  });
  const result = await logSavedMeal(ctx.user, ctx.savedMealId, data, event.at);
  await effects(ctx, event.localDate, event.at, result.streakEligible ? event.localDate : null);
  await stampFoodLog(ctx, result.foodLog.id, event.at);
}

async function userFoodLog(ctx: Context, event: Extract<DemoEvent, { type: 'userFoodLog' }>): Promise<void> {
  const data = userFoodLogSchema.parse({
    userFoodId: foodIdOf(ctx, event.food),
    quantity: event.quantity,
    unit: event.unit,
    mealSlot: event.mealSlot,
    localDate: event.localDate,
    clientRequestId: event.clientRequestId,
    loggedAt: event.at.toISOString(),
  });
  const result = await createUserFoodLog(ctx.user, data, event.at);
  await effects(ctx, event.localDate, event.at, result.streakEligible ? event.localDate : null);
  await stampFoodLog(ctx, result.foodLog.id, event.at);
}

/** A sequência do POST /blend-logs (blendLog.controller.createBlendLog). */
async function blend(ctx: Context, event: Extract<DemoEvent, { type: 'blend' }>): Promise<void> {
  const recipe = DEMO_BLENDS[event.blendIndex];
  if (!recipe) throw new Error('Blend inexistente no cenário.');
  const now = event.at;
  const userId = String(ctx.userId);
  const parsed = createBlendLogSchema.parse({
    recipeName: recipe.recipeName,
    protein: recipe.protein,
    carbs: recipe.carbs,
    fat: recipe.fat,
    calories: recipe.calories,
    blendiModel: DEMO_BLENDI_MODEL,
    durationSeconds: recipe.durationSeconds,
    rating: recipe.rating,
    clientRequestId: event.clientRequestId,
    localDate: event.localDate,
    mealSlot: event.mealSlot,
    completedAt: now.toISOString(),
    portionFraction: event.portionFraction,
  });
  const {
    clientRequestId: sentClientRequestId,
    localDate: sentLocalDate,
    portionFraction,
    mealSlot,
    completedAt,
    fromFavoriteId: _fromFavoriteId,
    ...blendFields
  } = parsed;
  const clientRequestId = sentClientRequestId as string;
  const localDate = sentLocalDate as LocalDate;
  if (await findBlendByClientRequestId(userId, clientRequestId)) return;

  assertWithinWindow(localDate, ctx.user.timezone, now);
  await assertDailyCapacity(userId, localDate);
  const streakEligible = isStreakEligible(localDate, ctx.user.timezone, resolveBlendEligibilityInstant(completedAt, now));
  const { created, blendLog } = await createBlendWithFoodLog({
    userId,
    clientRequestId,
    localDate,
    mealSlot: mealSlot ?? 'other',
    portionFraction: portionFraction ?? 1,
    streakEligible,
    loggedAt: resolveLoggedAt(completedAt, localDate, ctx.user.timezone, now),
    blend: blendFields,
  });
  if (!created) return;
  ctx.result.blendsCreated += 1;

  await ensureDailyTargetSafely(ctx.user, localDate, now);
  await UserModel.findByIdAndUpdate(userId, { $inc: { blendCount: 1 } }, { new: true });
  await effects(ctx, localDate, now, streakEligible ? localDate : null);
  if (streakEligible) await awardBlendXP(userId, ctx.user.timezone, localDate, blendLog._id);
  // Missão do blend: só hoje (o controller também só marca no dia de hoje).
  if (streakEligible && localDate === ctx.today) await updateMissionProgress(userId, 'makeBlend', ctx.user.timezone);

  await ctx.deps.stamp('blend_logs', blendLog._id, now, ['createdAt']);
  const linked = await FoodLogModel.findOne({ userId: ctx.userId, blendLogId: blendLog._id }).select({ _id: 1 }).lean<{ _id: unknown }>();
  if (linked) await stampFoodLog(ctx, linked._id, now);
}

async function water(ctx: Context, event: Extract<DemoEvent, { type: 'water' }>): Promise<void> {
  const data = createHydrationLogSchema.parse({
    amountMl: event.amountMl,
    clientRequestId: event.clientRequestId,
    localDate: event.localDate,
    loggedAt: event.at.toISOString(),
  });
  const result = await createHydrationLog(ctx.user, data, event.at);
  if (!result.created) return;
  const localDate = result.log.localDate as LocalDate;
  await effects(ctx, localDate, event.at, result.log.streakEligible !== false ? localDate : null);
  await ctx.deps.stamp('hydration_logs', result.log._id, event.at, ['createdAt']);
}

/** O check do suplemento (supplementStack.controller.checkSupplement), no dia simulado. */
async function supplement(ctx: Context, event: Extract<DemoEvent, { type: 'supplement' }>): Promise<void> {
  const now = event.at;
  const supplementId = ctx.supplementIds.get(event.supplement);
  const doc = await UserModel.findById(ctx.userId).select({ supplementStack: 1 }).lean<{ supplementStack?: IUserSupplement[] }>();
  const item = (doc?.supplementStack ?? []).find(entry => entry.supplementId === supplementId);
  if (!item) throw new Error('Suplemento do cenário fora do stack.');
  const logDate = todayLocalDateKey(ctx.user.timezone, now);
  const existing = await SupplementLogModel.findOne({ userId: ctx.userId, supplementId: item.supplementId, logDate }).lean();
  if (existing) return;
  const created = await SupplementLogModel.create({
    userId: ctx.userId,
    supplementId: item.supplementId,
    supplementName: item.name,
    snapshotDosage: item.dosage,
    snapshotDailyTargetCount: item.dailyTargetCount,
    logDate,
    consumedCount: 1,
    streakEligible: true,
  });
  await effects(ctx, logDate, now, logDate);
  await ctx.deps.stamp('supplement_logs', created._id, now, ['createdAt']);
}

async function weeklyReport(ctx: Context, event: Extract<DemoEvent, { type: 'weeklyReport' }>): Promise<boolean> {
  if (await WeeklyReportModel.exists({ userId: ctx.userId, weekStartDate: event.weekStartDate })) return false;
  await ctx.deps.storeWeeklyReport(ctx.userId, event.weekStartDate, event.weekEndDate, event.at);
  return true;
}

// ─── Execução ────────────────────────────────────────────────────────────────

async function lastLevel(userId: mongoose.Types.ObjectId): Promise<number> {
  const user = await UserModel.findById(userId).select({ lastLevelUp: 1 }).lean<{ lastLevelUp?: { level?: number } }>();
  return user?.lastLevelUp?.level ?? 0;
}

const emptyCounts = (): Record<DemoEventType, number> => ({
  setup: 0,
  dietVersion: 0,
  stack: 0,
  mark: 0,
  quickLog: 0,
  savedMealLog: 0,
  userFoodLog: 0,
  blend: 0,
  water: 0,
  supplement: 0,
  weeklyReport: 0,
});

/** Grava o cenário inteiro (regras no cabeçalho). Lança no primeiro erro (o manifesto registra o que entrou). */
export async function applyScenario(
  userId: unknown,
  scenario: DemoScenario,
  deps: ApplyScenarioDeps,
  progress?: { result: ApplyScenarioResult }
): Promise<ApplyScenarioResult> {
  const id = userId instanceof mongoose.Types.ObjectId ? userId : new mongoose.Types.ObjectId(String(userId));
  const pro = await loadIsPro(id);
  const result: ApplyScenarioResult = progress?.result ?? {
    applied: emptyCounts(),
    adaptations: { optionBAsA: 0, reportsSkippedFree: 0 },
    blendsCreated: 0,
    supplementIds: [],
    pro,
  };
  result.pro = pro;
  const ctx: Context = {
    userId: id,
    user: await loadUser(id),
    pro,
    seed: deps.seed ?? DEMO_SCENARIO_SEED,
    today: scenario.to,
    foodIds: new Map(),
    savedMealId: null,
    supplementIds: new Map(),
    result,
    deps,
  };

  for (const [index, day] of scenario.days.entries()) {
    const levelBefore = await lastLevel(id);
    for (const event of day.events) {
      let applied = true;
      switch (event.type) {
        case 'setup':
          await setup(ctx, event);
          break;
        case 'dietVersion':
          await setDiet(ctx, event.versionIndex, event.at);
          break;
        case 'stack':
          await setStack(ctx, event.supplements, event.at);
          break;
        case 'mark':
          await mark(ctx, event);
          break;
        case 'quickLog':
          await quickLog(ctx, event);
          break;
        case 'savedMealLog':
          await savedMealLog(ctx, event);
          break;
        case 'userFoodLog':
          await userFoodLog(ctx, event);
          break;
        case 'blend':
          await blend(ctx, event);
          break;
        case 'water':
          await water(ctx, event);
          break;
        case 'supplement':
          await supplement(ctx, event);
          break;
        case 'weeklyReport':
          applied = await weeklyReport(ctx, event);
          break;
      }
      if (applied) result.applied[event.type] += 1;
      // Configuração muda o que a conta lê (modo, stack): relê.
      if (event.type === 'setup' || event.type === 'dietVersion' || event.type === 'stack') ctx.user = await loadUser(id);
      result.supplementIds = [...ctx.supplementIds.values()];
    }

    // Nível subiu neste dia simulado: o instante da última ação do dia.
    const last = day.events[day.events.length - 1];
    if (last && (await lastLevel(id)) > levelBefore) {
      await UserModel.updateOne({ _id: id }, { $set: { 'lastLevelUp.awardedAt': last.at } });
    }
    deps.onDayDone?.(index + 1, scenario.days.length);
  }
  return result;
}
