// apps/api/src/services/dietMealLog.service.ts
// CP-N3.3 — Marcar refeição da dieta (POST /diet-plan/meals/:mealId/log) e o
// dia da dieta para o card "Hoje" e o Diário (GET /diet-plan/day).
//
// ── Versão do dia ─────────────────────────────────────────────────────────────
// A marcação usa a versão que vale em localDate (activeFrom ≤ dia < activeTo —
// findDietPlanVersionFor), não a de hoje: dieta trocada hoje não muda a
// marcação de ontem. Sem versão no dia → 404 'dietPlan/not-found' (com
// data.revision se a conta já teve dieta); refeição fora dela → 404
// 'dietPlan/meal-not-found'. Refeição de outro tipo de dia pode ser marcada
// (a pessoa comeu; o tipo de dia só decide o que aparece).
//
// ── Uma marcação por refeição por dia (decisão 1) ────────────────────────────
// Índice único parcial (userId, dietMealId, localDate) só para source
// 'diet_plan'. Marcar de novo (outra opção/porção, pulei, comi diferente)
// ATUALIZA o mesmo registro. O clientRequestId do registro é o da 1ª
// marcação e não muda; os das seguintes entram em markRequestIds (os últimos
// DIET_MARK_REQUEST_IDS_MAX). Regras de idempotência (S2):
// • id já visto (clientRequestId OU markRequestIds) → 200 'unchanged' com o
//   estado ATUAL, sem aplicar nada (id de outra refeição/origem → 409);
// • clientMarkedAt (instante do toque) mais antigo que o gravado → 200
//   'unchanged' (a fila mandou fora de ordem) — conferido ANTES de versão,
//   opção e Pro; a atualização é condicional ao clientMarkedAt gravado
//   (corrida entre dois envios). O app SEMPRE manda clientMarkedAt; sem ele
//   vale `now` e a ordem fica só por conta dos ids já vistos (os últimos 20);
// • sem upsert: findOne → update condicional, ou create com E11000 olhado
//   pelo keyPattern (S3): índice da dieta → refaz UMA vez como substituição;
//   índice do clientRequestId → reenvio.
// Risco aceito: DELETE seguido do reenvio de um id antigo recria a marcação
// (o app tira da fila os pendentes da refeição antes de desmarcar).
//
// ── Opção (decisão 2 + G2) e Pro ─────────────────────────────────────────────
// Ordem: corpo → reenvio → janela → toque velho → versão/refeição → Pro (S10). Sem
// optionId: resolveTapOption (Pro: a última opção comida naquela refeição até
// o dia, derivada do último FoodLog 'eaten' da refeição — sem coleção nova —,
// senão a de referência; grátis: a de menor rótulo). optionId que o grátis
// não pode marcar → 403 'plan/pro-required' { feature: 'diet_option' }.
// Tipo de dia nunca bloqueia a marcação (Tarefa 8: só criar/editar tipos é Pro).
//
// ── Valores ───────────────────────────────────────────────────────────────────
// 'eaten': snapshot da opção (buildDietMealLogSnapshot do shared, a MESMA
// conta do app offline) × porção; item sem conta → 400 com reason por item;
// opção vazia → 400 'dietPlan/option-empty'. 'skipped': 1 item zerado com o
// nome da refeição. 'deviated': itens do app calculados pelo servidor.
//
// ── XP / streak (S8) ─────────────────────────────────────────────────────────
// Marcação nova: teto do dia (assertDailyCapacity) e streakEligible pela
// regra normal. Substituição: mantém o streakEligible gravado e não conta no
// teto. O controller chama onDayChanged depois de gravar (também no 200).
//
// Nenhum log: nome de refeição/alimento, valores e ids nunca vão para log.

import {
  DIET_MARK_REQUEST_IDS_MAX,
  DIET_PLAN_ERROR_CODES,
  DIET_PORTION_FULL,
  DIET_PRO_FEATURE_KEYS,
  buildDietItemResponse,
  buildDietMealLogSnapshot,
  buildSkippedDietMealLogItems,
  dietItemsToLogSource,
  dietOptionResponseToLogSource,
  evaluateDietItem,
  isOptionMarkable,
  isStreakEligible,
  localHour,
  mealAppliesToDayType,
  orderDietMealsByTime,
  parseDietMealTime,
  resolveClientMarkedAt,
  targetDayTypeFor,
  resolveDietMealSlot,
  resolveTapOption,
  sumNutrients,
  type DietDayMark,
  type DietDayResponse,
  type DietMarkOutcome,
  type DietMealLogItem,
  type DietMealLogSnapshot,
  type FoodLogResponse,
  type LocalDate,
  type MarkDietMealData,
} from '@blendi/shared';

import mongoose from 'mongoose';

import type { IDietMeal, IDietOption } from '../models/DietPlan';
import { FoodLogModel, type IFoodLog } from '../models/FoodLog';
import { PRO_REQUIRED_CODE } from '../utils/entitlement.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { ensureDailyTargetSafely, type TargetUser } from './dailyTarget.service';
import {
  collectUserFoodIds,
  dietApiError,
  dietItemsValidationError,
  loadFoodLookup,
  toDietFoodLookup,
  toDietItemLike,
  toStoredDietItem,
} from './dietFoods.service';
import {
  assertDietDateNotTooFar,
  buildDietPlanResponse,
  declaredFallbackProtein,
  dietPlanNotFound,
  findDietPlanVersionFor,
  loadDietPlanFoods,
  type StoredDietPlan,
} from './dietPlan.service';
import {
  assertDailyCapacity,
  assertWithinWindow,
  clientRequestIdConflict,
  foodLogNotFound,
  isDietMarkKeyError,
  isDuplicateKeyError,
  serializeFoodLog,
  toStoredLogItem,
  type StoredFoodLog,
} from './foodLog.service';
import { loadIsPro } from './userFood.service';

const mealNotFound = () =>
  dietApiError(404, DIET_PLAN_ERROR_CODES.mealNotFound, 'The meal does not exist in the diet plan of that day.');
const optionNotFound = () =>
  dietApiError(404, DIET_PLAN_ERROR_CODES.optionNotFound, 'The option does not exist in this meal.');
const optionEmpty = () => dietApiError(400, DIET_PLAN_ERROR_CODES.optionEmpty, 'The option has no items or totals.');
const proRequired = () =>
  dietApiError(403, PRO_REQUIRED_CODE, 'Pulse Pro required.', { data: { feature: DIET_PRO_FEATURE_KEYS.dietOption } });

/** Filtro de "é uma marcação da dieta" (o do índice parcial). */
const DIET_MARK = { source: 'diet_plan' as const };

function toObjectId(id: unknown): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/**
 * Igualdade de dietMealId COM o $type do filtro parcial do índice único
 * (userId, dietMealId, localDate): sem ele o planner não pode usar o índice
 * parcial para a busca por igualdade.
 */
const dietMealIdIs = (mealId: string) => ({ $eq: mealId, $type: 'string' as const });

/** A marcação da refeição no dia (no máximo uma — índice único). */
function findMark(userId: unknown, mealId: string, localDate: LocalDate) {
  return FoodLogModel.findOne({ userId, ...DIET_MARK, dietMealId: dietMealIdIs(mealId), localDate }).lean<StoredFoodLog>();
}

/** A marcação gravada é de um toque MAIS NOVO que este (fila fora de ordem — S2)? */
function isNewerThan(stored: StoredFoodLog, markedAt: Date): boolean {
  return Boolean(stored.clientMarkedAt) && new Date(stored.clientMarkedAt as Date).getTime() > markedAt.getTime();
}

export interface MarkDietMealResult {
  outcome: DietMarkOutcome;
  foodLog: FoodLogResponse;
  previous: FoodLogResponse | null;
  localDate: LocalDate;
  /** Dia em que esta ação pode dar XP/missão (onDayChanged); null = só tirar. */
  eligibleLocalDate: LocalDate | null;
}

/** O registro que já viu este id (como 1ª marcação ou como substituição). */
function findByRequestId(userId: unknown, clientRequestId: string) {
  return FoodLogModel.findOne({
    userId,
    $or: [{ clientRequestId }, { ...DIET_MARK, markRequestIds: clientRequestId }],
  }).lean<StoredFoodLog>();
}

/** 200 'unchanged' com o estado atual. Id de outra refeição ou de outro tipo de registro → 409. */
function unchanged(current: StoredFoodLog, mealId: string): MarkDietMealResult {
  if (current.source !== 'diet_plan' || current.dietMealId !== mealId) throw clientRequestIdConflict();
  const localDate = current.localDate as LocalDate;
  return {
    outcome: 'unchanged',
    foodLog: serializeFoodLog(current),
    previous: null,
    localDate,
    eligibleLocalDate: current.streakEligible !== false ? localDate : null,
  };
}

/**
 * Opção do último "comi" daquela refeição até `upTo` (S9: pelo índice
 * userId+dietMealId+localDate). null se nunca foi comida.
 * CP-N4.5: a MESMA consulta do dia da dieta (findLastEatenOptionIds), com uma
 * refeição só — um lugar para a regra.
 */
export async function findLastEatenOptionId(userId: unknown, mealId: string, upTo: LocalDate): Promise<string | null> {
  return (await findLastEatenOptionIds(userId, [mealId], upTo)).get(mealId) ?? null;
}

/**
 * CP-N4.5 — A opção do último "comi" de CADA refeição até `upTo`, numa
 * consulta só (antes, uma por refeição no GET /diet-plan/day). Pelo índice
 * único parcial (userId, dietMealId, localDate): há no máximo uma marcação
 * por refeição por dia, então "o mais recente" é o de maior localDate (o
 * updatedAt só desempata o impossível, como antes). Marcação "comi" sem opção
 * (não acontece hoje) fica de fora, como no findOne de antes ficava null.
 * Refeição nunca comida: ausente do mapa.
 */
export async function findLastEatenOptionIds(
  userId: unknown,
  mealIds: readonly string[],
  upTo: LocalDate
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (mealIds.length === 0) return result;
  const rows = await FoodLogModel.aggregate<{ _id: string; dietOptionId: string | null }>([
    {
      $match: {
        // O aggregate não converte texto em ObjectId (o find converte).
        userId: toObjectId(userId),
        ...DIET_MARK,
        dietMealId: { $in: [...new Set(mealIds)], $type: 'string' },
        status: 'eaten',
        localDate: { $lte: upTo },
      },
    },
    { $sort: { dietMealId: 1, localDate: -1, updatedAt: -1 } },
    { $group: { _id: '$dietMealId', dietOptionId: { $first: '$dietOptionId' } } },
  ]);
  for (const row of rows) if (typeof row.dietOptionId === 'string') result.set(row._id, row.dietOptionId);
  return result;
}

/** Snapshot de uma opção gravada, pela MESMA conta do app (resposta do item → shared). */
async function snapshotOfOption(
  userId: unknown,
  meal: IDietMeal,
  option: IDietOption,
  fraction: MarkDietMealData['portionFraction']
): Promise<DietMealLogSnapshot> {
  const items = (option.items ?? []).map(toDietItemLike);
  const foods = toDietFoodLookup(await loadFoodLookup(userId, collectUserFoodIds(option.items ?? [])));
  const responses = items.map(item =>
    buildDietItemResponse(
      item,
      evaluateDietItem(item, foods),
      item.kind === 'food' ? foods.get(String(item.userFoodId)) : undefined
    )
  );
  return buildDietMealLogSnapshot({
    mealName: meal.name,
    source: dietOptionResponseToLogSource({ items: responses.length > 0 ? responses : null, declaredTotals: option.totals ?? null }),
    ...(fraction !== undefined && { fraction }),
    dietMealId: meal.id,
    dietOptionId: option.id,
  });
}

/** Itens de "comi diferente" calculados com os alimentos DA PESSOA. */
async function snapshotOfDeviation(
  userId: unknown,
  meal: IDietMeal,
  items: NonNullable<MarkDietMealData['items']>,
  optionId: string | undefined
): Promise<DietMealLogSnapshot> {
  const stored = items.map(item => toStoredDietItem(item));
  const foods = toDietFoodLookup(await loadFoodLookup(userId, collectUserFoodIds(stored)));
  return buildDietMealLogSnapshot({
    mealName: meal.name,
    source: { items: dietItemsToLogSource(stored.map(toDietItemLike), foods), totals: null },
    dietMealId: meal.id,
    ...(optionId !== undefined && { dietOptionId: optionId }),
  });
}

function itemsOrThrow(snapshot: DietMealLogSnapshot): { items: DietMealLogItem[]; totals: IFoodLog['totals'] } {
  if (snapshot.ok) return { items: snapshot.items, totals: snapshot.totals };
  if (snapshot.error === 'option_empty') throw optionEmpty();
  throw dietItemsValidationError(snapshot.problems, index => `items.${index}`);
}

/** O que a marcação grava (o mesmo para criar e para substituir). */
interface MarkFields {
  status: IFoodLog['status'];
  items: DietMealLogItem[];
  totals: IFoodLog['totals'];
  mealSlot: IFoodLog['mealSlot'];
  /** O mealSlot veio da hora do toque (refeição sem horário e sem mealSlot). */
  mealSlotFromTapHour: boolean;
  dietOptionId?: string;
  portionFraction?: number;
}

async function buildMarkFields(
  user: TargetUser,
  meal: IDietMeal,
  input: MarkDietMealData,
  markedAt: Date
): Promise<MarkFields> {
  // Sem horário e sem mealSlot: a hora local do TOQUE no fuso da conta (regra
  // em resolveDietMealSlot; o app usa a mesma no pendente offline).
  const slotSource = { mealSlot: meal.mealSlot ?? null, time: meal.time ?? null };
  const mealSlotFromTapHour = !slotSource.mealSlot && parseDietMealTime(slotSource.time) === null;
  const slot = { mealSlot: resolveDietMealSlot(slotSource, localHour(markedAt, user.timezone)), mealSlotFromTapHour };
  const findOption = (id: string) => (meal.options ?? []).find(option => option.id === id);

  if (input.status === 'skipped') {
    const items = buildSkippedDietMealLogItems(meal.name, meal.id);
    return { status: 'skipped', items, totals: sumNutrients(items), ...slot };
  }

  if (input.status === 'deviated') {
    // A opção de base é só informação (sem regra de plano): os itens são os do app.
    if (input.optionId !== undefined && !findOption(input.optionId)) throw optionNotFound();
    const { items, totals } = itemsOrThrow(await snapshotOfDeviation(user._id, meal, input.items ?? [], input.optionId));
    return { status: 'deviated', items, totals, ...slot, ...(input.optionId !== undefined && { dietOptionId: input.optionId }) };
  }

  const isPro = await loadIsPro(user._id);
  const markable = { options: (meal.options ?? []).map(option => ({ id: option.id, label: option.label })) };
  let option: IDietOption | undefined;
  if (input.optionId !== undefined) {
    option = findOption(input.optionId);
    if (!option) throw optionNotFound();
    if (!isOptionMarkable(markable, option.id, isPro)) throw proRequired();
  } else {
    const lastEaten = isPro ? await findLastEatenOptionId(user._id, meal.id, input.localDate) : null;
    const tap = resolveTapOption({ referenceOptionId: meal.referenceOptionId, options: markable.options }, lastEaten, isPro);
    option = tap ? findOption(tap.id) : undefined;
    if (!option) throw optionNotFound();
  }
  const portionFraction = input.portionFraction ?? DIET_PORTION_FULL;
  const { items, totals } = itemsOrThrow(await snapshotOfOption(user._id, meal, option, portionFraction));
  return { status: 'eaten', items, totals, ...slot, dietOptionId: option.id, portionFraction };
}

interface WriteContext {
  user: TargetUser;
  plan: StoredDietPlan;
  mealId: string;
  input: MarkDietMealData;
  fields: MarkFields;
  markedAt: Date;
  now: Date;
  /** Marcação já lida em markDietMeal (null = não havia); ausente = ler. */
  existing?: StoredFoodLog | null;
}

async function writeMark(ctx: WriteContext, attempt = 0): Promise<MarkDietMealResult> {
  const { user, plan, mealId, input, fields, markedAt, now } = ctx;
  const userId = user._id;
  const localDate = input.localDate;
  const items = fields.items.map(toStoredLogItem);
  const link = {
    dietPlanId: plan._id,
    dietPlanVersion: plan.version,
    dietPlanRevision: plan.revision,
    dietMealId: mealId,
  };

  // 1ª tentativa: a marcação já lida em markDietMeal; repetição: lê de novo.
  const existing = attempt === 0 && ctx.existing !== undefined ? ctx.existing : await findMark(userId, mealId, localDate);

  if (!existing) {
    await assertDailyCapacity(userId, localDate);
    const streakEligible = isStreakEligible(localDate, user.timezone, now);
    let created: StoredFoodLog;
    try {
      const doc = await FoodLogModel.create({
        userId,
        localDate,
        mealSlot: fields.mealSlot,
        source: 'diet_plan',
        status: fields.status,
        items,
        totals: fields.totals,
        clientRequestId: input.clientRequestId,
        streakEligible,
        ...link,
        ...(fields.dietOptionId !== undefined && { dietOptionId: fields.dietOptionId }),
        ...(fields.portionFraction !== undefined && { portionFraction: fields.portionFraction }),
        clientMarkedAt: markedAt,
      });
      created = doc.toObject() as StoredFoodLog;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      // Outra marcação da mesma refeição/dia gravou primeiro: vira substituição (uma vez).
      if (isDietMarkKeyError(error) && attempt === 0) return writeMark(ctx, attempt + 1);
      // Mesmo id ao mesmo tempo: o reenvio do outro venceu.
      const winner = await findByRequestId(userId, input.clientRequestId);
      if (!winner) throw clientRequestIdConflict();
      return unchanged(winner, mealId);
    }
    await ensureDailyTargetSafely(user, localDate, now);
    return {
      outcome: 'created',
      foodLog: serializeFoodLog(created),
      previous: null,
      localDate,
      eligibleLocalDate: streakEligible ? localDate : null,
    };
  }

  // Substituição. Marcação mais antiga que a gravada (fila fora de ordem): não se aplica.
  if (isNewerThan(existing, markedAt)) return unchanged(existing, mealId);
  // Refeição sem horário e sem mealSlot: a substituição fica na refeição do
  // Diário da 1ª marcação (não muda de lugar porque o toque foi em outra hora).
  const mealSlot = fields.mealSlotFromTapHour ? existing.mealSlot : fields.mealSlot;
  const unset: Record<string, 1> = {};
  if (fields.dietOptionId === undefined) unset.dietOptionId = 1;
  if (fields.portionFraction === undefined) unset.portionFraction = 1;
  const updated = await FoodLogModel.findOneAndUpdate(
    // Condicional: um envio com toque mais novo que gravou no meio vence.
    { _id: existing._id, userId, ...DIET_MARK, clientMarkedAt: { $not: { $gt: markedAt } } },
    {
      $set: {
        mealSlot,
        status: fields.status,
        items,
        totals: fields.totals,
        ...link,
        ...(fields.dietOptionId !== undefined && { dietOptionId: fields.dietOptionId }),
        ...(fields.portionFraction !== undefined && { portionFraction: fields.portionFraction }),
        clientMarkedAt: markedAt,
      },
      ...(Object.keys(unset).length > 0 && { $unset: unset }),
      $push: { markRequestIds: { $each: [input.clientRequestId], $slice: -DIET_MARK_REQUEST_IDS_MAX } },
    },
    { new: true, runValidators: true }
  ).lean<StoredFoodLog>();

  if (!updated) {
    const current = await FoodLogModel.findOne({ _id: existing._id, userId }).lean<StoredFoodLog>();
    if (current) return unchanged(current, mealId);
    // Apagado entre a leitura e a escrita (Desmarcar em outro aparelho): grava de novo, uma vez.
    if (attempt === 0) return writeMark(ctx, attempt + 1);
    throw foodLogNotFound();
  }

  await ensureDailyTargetSafely(user, localDate, now);
  const stillEligible = existing.streakEligible !== false && isStreakEligible(localDate, user.timezone, now);
  return {
    outcome: 'replaced',
    foodLog: serializeFoodLog(updated),
    previous: serializeFoodLog(existing),
    localDate,
    eligibleLocalDate: stillEligible ? localDate : null,
  };
}

/** POST /diet-plan/meals/:mealId/log (regras no cabeçalho). */
export async function markDietMeal(
  user: TargetUser,
  mealId: string,
  input: MarkDietMealData,
  now: Date
): Promise<MarkDietMealResult> {
  const userId = user._id;

  const seen = await findByRequestId(userId, input.clientRequestId);
  if (seen) return unchanged(seen, mealId);

  assertWithinWindow(input.localDate, user.timezone, now);

  // Toque mais velho que a marcação gravada (fila fora de ordem): 200
  // 'unchanged' ANTES de versão/opção/Pro — um toque antigo não recebe 403/404
  // porque a assinatura venceu ou a opção sumiu depois.
  const markedAt = resolveClientMarkedAt(input.clientMarkedAt, now);
  const existing = await findMark(userId, mealId, input.localDate);
  if (existing && isNewerThan(existing, markedAt)) return unchanged(existing, mealId);

  const plan = await findDietPlanVersionFor(userId, input.localDate);
  if (!plan) throw await dietPlanNotFound(userId);
  const meal = (plan.meals ?? []).find(item => item.id === mealId);
  if (!meal) throw mealNotFound();

  const fields = await buildMarkFields(user, meal, input, markedAt);
  return writeMark({ user, plan, mealId, input, fields, markedAt, now, existing });
}

// ─── GET /diet-plan/day ───────────────────────────────────────────────────────

function toDayMark(log: StoredFoodLog): DietDayMark {
  return {
    foodLogId: String(log._id),
    status: log.status,
    optionId: log.dietOptionId ?? null,
    portionFraction: log.portionFraction ?? null,
    totals: {
      calories: log.totals.calories,
      protein: log.totals.protein,
      carbs: log.totals.carbs,
      fat: log.totals.fat,
    },
    mealSlot: log.mealSlot,
    clientRequestId: log.clientRequestId,
    updatedAt: new Date(log.updatedAt).toISOString(),
  };
}

/**
 * GET /diet-plan/day?date= — a dieta do dia para o card e o Diário: a versão
 * do dia, o tipo de dia (targetDayTypeFor: grátis = all_days), as refeições desse tipo por
 * horário (sem horário no fim) mais as marcadas de outro tipo (S14), a
 * opção que o toque marca, os cadeados do grátis e a marcação de cada uma
 * (só o campo do registro — S7). Marcações de refeição que não existe mais
 * na versão vão em unmatchedMarks.
 */
export async function getDietDay(user: TargetUser, date: LocalDate | undefined, now: Date): Promise<DietDayResponse> {
  const userId = user._id;
  const localDate = date ?? (todayLocalDateKey(user.timezone, now) as LocalDate);
  assertDietDateNotTooFar(localDate, user.timezone, now);

  const plan = await findDietPlanVersionFor(userId, localDate);
  if (!plan) throw await dietPlanNotFound(userId);

  const [isPro, marks, foods] = await Promise.all([
    loadIsPro(userId),
    FoodLogModel.find({ userId, localDate, ...DIET_MARK, dietMealId: { $type: 'string' } }).lean<StoredFoodLog[]>(),
    loadDietPlanFoods(userId, plan),
  ]);
  const response = buildDietPlanResponse(plan, foods, declaredFallbackProtein(user));
  // Refeição sem horário e sem mealSlot ainda não marcada: a hora local de
  // agora se o dia é hoje (onde um toque agora cairia); outro dia → 'other'.
  const isToday = localDate === todayLocalDateKey(user.timezone, now);
  const pendingFallbackHour = isToday ? localHour(now, user.timezone) : null;
  // CP-N4.2 (decisão do Gabriel, "alinhar o card"): o mesmo tipo de dia das
  // metas e do Progresso — Pro pelo calendário; grátis, sempre all_days. A
  // configuração por tipo fica guardada para quando a pessoa voltar ao Pro.
  const dayTypeId = targetDayTypeFor({ dayTypes: response.dayTypes }, localDate, isPro);
  const markByMeal = new Map(marks.map(mark => [mark.dietMealId as string, mark]));

  const included = orderDietMealsByTime(
    response.meals.filter(meal => mealAppliesToDayType(meal, dayTypeId) || markByMeal.has(meal.id))
  );
  // CP-N4.5 — uma consulta para todas as refeições (antes, uma por refeição).
  const lastEaten = await findLastEatenOptionIds(
    userId,
    included.map(meal => meal.id),
    localDate
  );

  const meals = included.map(meal => {
    const options = meal.options.map(option => ({ id: option.id, label: option.label }));
    const last = lastEaten.get(meal.id) ?? null;
    const lastEatenOptionId = options.some(option => option.id === last) ? last : null;
    const tap = resolveTapOption({ referenceOptionId: meal.referenceOptionId, options }, lastEatenOptionId, isPro);
    const mark = markByMeal.get(meal.id);
    return {
      id: meal.id,
      name: meal.name,
      time: meal.time,
      mealSlot: mark?.mealSlot ?? resolveDietMealSlot({ mealSlot: meal.mealSlot, time: meal.time }, pendingFallbackHour),
      inDayType: mealAppliesToDayType(meal, dayTypeId),
      referenceOptionId: meal.referenceOptionId,
      lastEatenOptionId,
      tapOptionId: tap?.id ?? meal.referenceOptionId,
      options: meal.options.map(option => ({
        id: option.id,
        label: option.label,
        totals: option.totals,
        totalsSource: option.totalsSource,
        markable: isOptionMarkable({ options }, option.id, isPro),
      })),
      mark: mark ? toDayMark(mark) : null,
    };
  });

  const mealIds = new Set(response.meals.map(meal => meal.id));
  return {
    localDate,
    dietPlan: {
      id: response.id,
      version: response.version,
      revision: response.revision,
      activeFrom: response.activeFrom,
      activeTo: response.activeTo,
      status: response.status,
    },
    dayTypeId,
    isPro,
    meals,
    unmatchedMarks: marks
      .filter(mark => !mealIds.has(mark.dietMealId as string))
      .map(mark => ({ ...toDayMark(mark), mealId: mark.dietMealId as string })),
  };
}
