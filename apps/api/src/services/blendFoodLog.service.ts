// apps/api/src/services/blendFoodLog.service.ts
// CP-N1.2 — Blend no diário: o BlendLog e o seu FoodLog (source 'blend').
//
// • Criação ATÔMICA (createBlendWithFoodLog): os dois na mesma transação. Se
//   o FoodLog falha, o blend não fica.
// • Idempotência pelo clientRequestId (índice único parcial do BlendLog): o
//   reenvio devolve o blend já gravado (created: false) e quem chama NÃO roda
//   blendCount, streak, XP nem missões. Corrida (dois envios ao mesmo tempo):
//   a chave duplicada cai no mesmo caminho.
// • O BlendLog guarda os macros CHEIOS da receita; o FoodLog, a parte bebida
//   (valor × portionFraction, com roundNutrient). O FoodLog leva o MESMO
//   clientRequestId do blend.
// • Conciliação (ensureFoodLogForBlend + reconcileRecentBlendFoodLogs): cria
//   o FoodLog que faltar para um BlendLog sem nunca duplicar (índice único
//   parcial userId+blendLogId do FoodLog). CP-N1.5: só blend com localDate
//   (sem migração dos blends antigos — eram dados de teste).
// • Apagar (deleteBlendLogForUser): o BlendLog e o FoodLog ligado, na mesma
//   transação, sem mexer em blendCount/missões. CP-N1.4b: quem chama tira o
//   XP do blend (dayGoals.revokeBlendXPSafely) e o ponto único reconfere as
//   metas.
// • CP-N1.4a: o FoodLog do blend leva streakEligible (decidido por quem
//   chama, no instante da gravação). Na conciliação, o instante é o createdAt
//   do BLEND (quando a pessoa registrou), não a hora em que o job rodou — um
//   blend de ontem conciliado hoje à tarde continua contando. Apagar devolve
//   os dias que mudaram, e a conciliação chama o ponto único de efeitos
//   (dayEffects.onDayChanged) quando cria o FoodLog.
//
// • CP-N2.1 — Editar (updateBlendFoodLog, PATCH /food-logs/:id de um blend):
//   SÓ refeição e porção. A porção refaz os macros do FoodLog pelos macros
//   CHEIOS do BlendLog × fração (nunca pelo corpo) e grava a fração no
//   BlendLog, na mesma transação. O dia não muda por PATCH: o blend é
//   registrado no dia em que terminou, o XP do blend tem a chave desse dia e
//   o BlendLog.localDate também é lido pelo histórico de blends e pelo
//   relatório — mudar só o FoodLog deixaria os dois em dias diferentes.
//
// Logs: só contagens e códigos — nunca nome da receita, macros, data ou id.

import {
  BLEND_FOOD_LOG_EDITABLE_FIELDS,
  NUTRIENT_LIMITS,
  isBlendPortionFraction,
  isLocalDate,
  isStreakEligible,
  localHour,
  mealSlotForLocalHour,
  roundNutrient,
  sanitizeSingleLineText,
  type BlendPortionFraction,
  type LocalDate,
  type MealSlot,
  type UpdateFoodLogInput,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { BlendLogModel, type IBlendLog } from '../models/BlendLog';
import { FoodLogModel, type IFoodLog } from '../models/FoodLog';
import { UserModel } from '../models/User';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { toLocalDateKey, todayLocalDateKey } from '../utils/timezone.utils';
import { runInTransaction } from '../utils/transaction.utils';
import { TARGET_USER_FIELDS, ensureDailyTargetSafely, type TargetUser } from './dailyTarget.service';
import { onDayChangedSafely } from './dayEffects.service';
import {
  assertWithinWindow,
  buildItemsAndTotals,
  clientRequestIdConflict,
  foodLogNotFound,
  isDuplicateKeyError,
  notEditable,
  serializeFoodLog,
  type StoredFoodLog,
  type UpdateFoodLogResult,
} from './foodLog.service';

/** Nome do item quando o blend não tem receita (ou o nome some no saneamento). */
export const BLEND_FOOD_LOG_FALLBACK_NAME = 'Blend';

/** Janela da conciliação diária: blends criados nas últimas 48 h. */
export const BLEND_RECONCILE_WINDOW_HOURS = 48;

export type StoredBlendLog = IBlendLog & { _id: mongoose.Types.ObjectId };

/** O que a conciliação lê de um BlendLog. */
export type BlendForFoodLog = Pick<
  StoredBlendLog,
  '_id' | 'userId' | 'recipeName' | 'protein' | 'carbs' | 'fat' | 'calories' | 'createdAt'
> &
  Partial<Pick<StoredBlendLog, 'clientRequestId' | 'localDate' | 'portionFraction'>>;

const BLEND_FOR_FOOD_LOG_FIELDS = {
  userId: 1,
  recipeName: 1,
  protein: 1,
  carbs: 1,
  fat: 1,
  calories: 1,
  createdAt: 1,
  clientRequestId: 1,
  localDate: 1,
  portionFraction: 1,
} as const;

function toObjectId(id: unknown): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/**
 * Nome do item no diário: o nome da receita com o saneamento de texto de uma
 * linha e cortado no limite do item (o blend aceita até 100 caracteres; o
 * item do FoodLog, NUTRIENT_LIMITS.itemNameMaxLength). Sem nome → 'Blend'.
 */
export function blendFoodLogItemName(recipeName: string | null | undefined): string {
  const clean = sanitizeSingleLineText(recipeName ?? '');
  if (!clean) return BLEND_FOOD_LOG_FALLBACK_NAME;
  let cut = clean.slice(0, NUTRIENT_LIMITS.itemNameMaxLength);
  // Não deixa meio emoji (surrogate alto solto) no fim do corte.
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return cut.trim() || BLEND_FOOD_LOG_FALLBACK_NAME;
}

/**
 * Refeição do blend (decisão do Gabriel, 08/12): pela hora local de `now` no
 * fuso da conta; blend de outro dia (retroativo, ou "amanhã" pela folga de
 * fuso) → 'other'.
 */
export function resolveBlendMealSlot(localDate: LocalDate, timezone: string, now: Date): MealSlot {
  const today = todayLocalDateKey(timezone, now);
  return localDate === today ? mealSlotForLocalHour(localHour(now, timezone)) : 'other';
}

function portionOf(blend: { portionFraction?: unknown }): BlendPortionFraction {
  return isBlendPortionFraction(blend.portionFraction) ? blend.portionFraction : 1;
}

/** Campos do FoodLog de um blend (um item 'serving' com a parte bebida). */
export function buildBlendFoodLogFields(
  blend: BlendForFoodLog,
  placement: {
    localDate: string;
    mealSlot: MealSlot;
    clientRequestId: string;
    streakEligible: boolean;
    /** CP-N4.5 — hora em que o blend terminou, já validada (resolveLoggedAt). */
    loggedAt?: Date | null;
  }
): Omit<IFoodLog, 'createdAt' | 'updatedAt'> {
  const fraction = portionOf(blend);
  const { items, totals } = buildItemsAndTotals([
    {
      name: blendFoodLogItemName(blend.recipeName),
      quantity: fraction,
      unit: 'serving',
      calories: roundNutrient(blend.calories * fraction),
      protein: roundNutrient(blend.protein * fraction),
      carbs: roundNutrient(blend.carbs * fraction),
      fat: roundNutrient(blend.fat * fraction),
    },
  ]);
  return {
    userId: toObjectId(blend.userId),
    localDate: placement.localDate,
    mealSlot: placement.mealSlot,
    source: 'blend',
    status: 'eaten',
    // quantity = a fração EXATA: normalizeItem arredonda a 1 casa (0,25 → 0,3)
    // e o app lê daqui a porção atual.
    items: items.map(item => ({ ...item, quantity: fraction })) as IFoodLog['items'],
    totals,
    clientRequestId: placement.clientRequestId,
    blendLogId: toObjectId(blend._id),
    streakEligible: placement.streakEligible,
    ...(placement.loggedAt && { loggedAt: placement.loggedAt }),
  };
}

export async function findBlendByClientRequestId(
  userId: unknown,
  clientRequestId: string
): Promise<StoredBlendLog | null> {
  return BlendLogModel.findOne({ userId, clientRequestId }).lean<StoredBlendLog>();
}

export interface CreateBlendWithFoodLogInput {
  userId: string;
  clientRequestId: string;
  localDate: LocalDate;
  mealSlot: MealSlot;
  portionFraction: BlendPortionFraction;
  /** CP-N1.4a — isStreakEligible(localDate, fuso da conta, agora). */
  streakEligible: boolean;
  /** CP-N4.5 — completedAt aceito por resolveLoggedAt (mesmo dia, sem futuro além da folga). */
  loggedAt?: Date | null;
  blend: Pick<
    IBlendLog,
    'recipeName' | 'protein' | 'carbs' | 'fat' | 'calories' | 'blendiModel' | 'durationSeconds' | 'rating'
  >;
}

export type CreateBlendWithFoodLogResult = { created: boolean; blendLog: StoredBlendLog };

/**
 * Grava o BlendLog e o FoodLog numa transação. `created: false` = já existia
 * um blend com esse clientRequestId (reenvio ou corrida): nada foi gravado.
 */
export async function createBlendWithFoodLog(
  input: CreateBlendWithFoodLogInput
): Promise<CreateBlendWithFoodLogResult> {
  const { userId, clientRequestId } = input;
  try {
    return await runInTransaction(async session => {
      // Dentro da transação também: numa repetição por WriteConflict o outro
      // envio pode já ter confirmado.
      const existing = await BlendLogModel.findOne({ userId, clientRequestId })
        .session(session)
        .lean<StoredBlendLog>();
      if (existing) return { created: false, blendLog: existing };

      const [blendDoc] = await BlendLogModel.create(
        [
          {
            userId,
            ...input.blend,
            clientRequestId,
            localDate: input.localDate,
            portionFraction: input.portionFraction,
          },
        ],
        { session }
      );
      if (!blendDoc) throw new Error('createBlendWithFoodLog: BlendLog was not created');
      const blendLog = blendDoc.toObject() as StoredBlendLog;

      await FoodLogModel.create(
        [
          buildBlendFoodLogFields(blendLog, {
            localDate: input.localDate,
            mealSlot: input.mealSlot,
            clientRequestId,
            streakEligible: input.streakEligible,
            loggedAt: input.loggedAt ?? null,
          }),
        ],
        { session }
      );
      return { created: true, blendLog };
    });
  } catch (error) {
    // Dois envios iguais ao mesmo tempo: o outro confirmou primeiro.
    if (!isDuplicateKeyError(error)) throw error;
    const winner = await findBlendByClientRequestId(userId, clientRequestId);
    // CP-N2.3: E11000 sem blend com o id = o id já é de um registro manual
    // (ou cópia) no diário → 409 claro, nunca 500.
    if (!winner) throw clientRequestIdConflict();
    return { created: false, blendLog: winner };
  }
}

export interface DeletedBlend {
  /** Dias que mudaram (CP-N1.4a). Vazio no blend sem localDate e sem FoodLog. */
  localDates: LocalDate[];
  /** CP-N1.4b — dia gravado no blend (chave do XP dele); null se não tem. */
  blendLocalDate: LocalDate | null;
}

/**
 * DELETE /blend-logs/:id: apaga o blend do próprio usuário e o FoodLog dele,
 * na mesma transação. null = não existe (ou é de outra pessoa). CP-N1.4a:
 * devolve os dias que mudaram — o localDate do FoodLog e o do blend — para o
 * ponto único de efeitos.
 *
 * CP-N1.5: blend sem localDate (dado de teste anterior ao CP-N1.2) não tem
 * FoodLog e não conta para dia nenhum (dayEffects o ignora): apagar remove só
 * o BlendLog e devolve `localDates` vazio — nenhum dia muda, então quem chama
 * não roda o ponto único.
 */
export async function deleteBlendLogForUser(
  userId: string,
  blendLogId: string,
  window: { timezone: string; now: Date }
): Promise<DeletedBlend | null> {
  if (!mongoose.isValidObjectId(blendLogId)) return null;
  const _id = toObjectId(blendLogId);
  return runInTransaction(async session => {
    const blend = await BlendLogModel.findOne({ _id, userId })
      .select({ localDate: 1 })
      .session(session)
      .lean<{ localDate?: string }>();
    if (!blend) return null;
    // CP-N4.1 — fora da janela de escrita, a mesma recusa do POST (nada é
    // apagado). Blend sem localDate (dado de teste antigo) pode sair.
    if (isLocalDate(blend.localDate)) assertWithinWindow(blend.localDate, window.timezone, window.now);
    const linked = await FoodLogModel.find({ userId, blendLogId: _id })
      .select({ localDate: 1 })
      .session(session)
      .lean<Array<{ localDate: string }>>();
    const result = await BlendLogModel.deleteOne({ _id, userId }, { session });
    if (result.deletedCount === 0) return null;
    await FoodLogModel.deleteMany({ userId, blendLogId: _id }, { session });

    const dates = new Set<string>(linked.map(row => row.localDate));
    if (isLocalDate(blend.localDate)) dates.add(blend.localDate);
    return {
      localDates: [...dates].filter(isLocalDate),
      blendLocalDate: isLocalDate(blend.localDate) ? blend.localDate : null,
    };
  });
}

/**
 * Cria o FoodLog que falta para um BlendLog (nunca duplica: confere antes e o
 * índice único userId+blendLogId segura a corrida), no localDate gravado e
 * com a refeição pela hora do createdAt, como na criação. `created: false` =
 * já existia ou não se aplica: CP-N1.5 — blend sem localDate (dado de teste
 * anterior ao CP-N1.2) é ignorado.
 */
export async function ensureFoodLogForBlend(
  blendLog: BlendForFoodLog,
  user: TargetUser,
  now: Date = new Date()
): Promise<{ created: boolean }> {
  const localDate = blendLog.localDate;
  if (!isLocalDate(localDate)) return { created: false };
  const userId = toObjectId(blendLog.userId);
  const blendLogId = toObjectId(blendLog._id);
  if (await FoodLogModel.exists({ userId, blendLogId })) return { created: false };

  const createdAt = new Date(blendLog.createdAt);
  const mealSlot: MealSlot =
    toLocalDateKey(createdAt, user.timezone) === localDate
      ? mealSlotForLocalHour(localHour(createdAt, user.timezone))
      : 'other';
  // Todo blend com localDate (CP-N1.2+) tem clientRequestId; o id fixo por
  // blend só protege um documento fora do padrão (estável entre execuções).
  const clientRequestId = blendLog.clientRequestId ?? `blend-${String(blendLogId)}`;

  // CP-N1.4a: elegível pelo instante em que o BLEND foi registrado.
  const streakEligible = isStreakEligible(localDate, user.timezone, createdAt);

  try {
    await FoodLogModel.create(
      buildBlendFoodLogFields(blendLog, { localDate, mealSlot, clientRequestId, streakEligible })
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) return { created: false };
    throw error;
  }
  await ensureDailyTargetSafely(user, localDate, now);
  // CP-N1.4b: as metas do dia podem dar XP se o blend conciliado é elegível
  // (o XP do blend em si já foi dado na criação).
  await onDayChangedSafely({
    userId,
    timeZone: user.timezone,
    localDates: [localDate],
    now,
    eligibleLocalDate: streakEligible ? localDate : null,
  });
  return { created: true };
}

export interface BlendReconcileSummary {
  checked: number;
  missing: number;
  created: number;
  failed: number;
}

/**
 * Job diário 'blend-foodlog-reconcile': BlendLogs das últimas
 * BLEND_RECONCILE_WINDOW_HOURS horas sem FoodLog → ensureFoodLogForBlend.
 * A busca é pelo _id (o ObjectId leva a hora de criação), que tem índice —
 * createdAt sozinho não tem. Uma falha não para as outras.
 */
export async function reconcileRecentBlendFoodLogs(now: Date = new Date()): Promise<BlendReconcileSummary> {
  const since = new Date(now.getTime() - BLEND_RECONCILE_WINDOW_HOURS * 60 * 60 * 1000);
  const blends = await BlendLogModel.find({ _id: { $gte: mongoose.Types.ObjectId.createFromTime(Math.floor(since.getTime() / 1000)) } })
    .select(BLEND_FOR_FOOD_LOG_FIELDS)
    .lean<BlendForFoodLog[]>();

  const summary: BlendReconcileSummary = { checked: blends.length, missing: 0, created: 0, failed: 0 };
  if (blends.length === 0) return summary;

  const userIds = [...new Set(blends.map(blend => String(blend.userId)))].map(toObjectId);
  // userId no filtro: usa o índice (userId, blendLogId) do FoodLog.
  const linked = await FoodLogModel.find({
    userId: { $in: userIds },
    blendLogId: { $in: blends.map(blend => toObjectId(blend._id)) },
  })
    .select({ blendLogId: 1 })
    .lean<Array<{ blendLogId?: mongoose.Types.ObjectId }>>();
  const linkedIds = new Set(linked.map(row => String(row.blendLogId)));
  const missing = blends.filter(blend => !linkedIds.has(String(blend._id)));
  summary.missing = missing.length;
  if (missing.length === 0) return summary;

  const users = await UserModel.find({ _id: { $in: [...new Set(missing.map(blend => String(blend.userId)))].map(toObjectId) } })
    .select(TARGET_USER_FIELDS)
    .lean<TargetUser[]>();
  const usersById = new Map(users.map(owner => [String(owner._id), owner]));

  for (const blend of missing) {
    const owner = usersById.get(String(blend.userId));
    if (!owner) {
      // Conta apagada fora da transação de exclusão: nada a conciliar.
      summary.failed += 1;
      continue;
    }
    try {
      const outcome = await ensureFoodLogForBlend(blend, owner, now);
      if (outcome.created) summary.created += 1;
    } catch (error) {
      summary.failed += 1;
      logger.error('job/item-failed', '[blendFoodLog.service] reconcile failed for one blend', describeErrorForLog(error));
    }
  }
  return summary;
}

// ─── CP-N2.1 — Editar o registro de um blend (refeição e porção) ────────────

/**
 * PATCH /food-logs/:id de um registro de blend (`current` já lido e do
 * próprio usuário). Só mealSlot e portionFraction; localDate ou items → 409
 * 'foodLog/not-editable'. Apagado no meio (o FoodLog ou o BlendLog) → 404.
 * Devolve o mesmo formato do PATCH manual; o dia não muda.
 */
export async function updateBlendFoodLog(
  userId: unknown,
  current: StoredFoodLog,
  input: UpdateFoodLogInput
): Promise<UpdateFoodLogResult> {
  const sent = Object.entries(input)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
  if (current.source !== 'blend' || sent.some(key => !(BLEND_FOOD_LOG_EDITABLE_FIELDS as readonly string[]).includes(key))) {
    throw notEditable();
  }

  const owner = toObjectId(userId);
  const filter = { _id: current._id, userId: owner, source: 'blend' as const };
  const mealSlot = input.mealSlot ?? current.mealSlot;
  let updated: StoredFoodLog | null;

  if (input.portionFraction === undefined) {
    updated = await FoodLogModel.findOneAndUpdate(filter, { $set: { mealSlot } }, { new: true, runValidators: true })
      .lean<StoredFoodLog>();
  } else {
    // Sem BlendLog ligado não há macros cheios para refazer a porção.
    if (!current.blendLogId) throw notEditable();
    const fraction = input.portionFraction;
    const blendLogId = toObjectId(current.blendLogId);
    updated = await runInTransaction(async session => {
      const blend = await BlendLogModel.findOne({ _id: blendLogId, userId: owner })
        .select(BLEND_FOR_FOOD_LOG_FIELDS)
        .session(session)
        .lean<BlendForFoodLog>();
      if (!blend) return null;
      const fields = buildBlendFoodLogFields(
        { ...blend, portionFraction: fraction },
        {
          localDate: current.localDate,
          mealSlot,
          clientRequestId: current.clientRequestId,
          streakEligible: current.streakEligible !== false,
        }
      );
      const foodLog = await FoodLogModel.findOneAndUpdate(
        filter,
        { $set: { mealSlot, items: fields.items, totals: fields.totals } },
        { new: true, runValidators: true, session }
      ).lean<StoredFoodLog>();
      if (!foodLog) return null;
      await BlendLogModel.updateOne({ _id: blendLogId, userId: owner }, { $set: { portionFraction: fraction } }, { session });
      return foodLog;
    });
  }

  if (!updated) throw foodLogNotFound();
  return {
    foodLog: serializeFoodLog(updated),
    previousLocalDate: current.localDate as LocalDate,
    streakEligible: updated.streakEligible !== false,
  };
}
