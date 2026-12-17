// apps/api/src/services/foodLogCopy.service.ts
// CP-N2.3 — Copiar registros de um dia para outro (POST /food-logs/copy).
//
// Regras (decisões do Gabriel, 15/12):
// • Copia só registros do PRÓPRIO usuário com status eaten ou deviated
//   ("Pulei" não é copiado), de qualquer origem, como FoodLog novo:
//   source 'copy', copiedFromId, retrato dos itens e totais refeitos pelo
//   servidor (sumNutrients), mesma refeição do registro de origem, dia =
//   toDate, streakEligible pela regra normal no instante da cópia.
// • Blend copiado vira 'copy' com os macros da parte bebida (os itens do
//   FoodLog do blend). NUNCA leva blendLogId: sem BlendLog, sem blendCount,
//   sem XP nem missão de blend (achado da auditoria: com blendLogId a cópia
//   bateria no índice único userId+blendLogId, e apagar o original levaria
//   as cópias junto).
// • Tudo ou nada: o teto de DAILY_FOOD_LOG_MAX por dia é conferido com a
//   cópia inteira; passou → 409 foodLog/daily-limit sem gravar nada. A
//   gravação é uma transação só.
// • Idempotência pelo clientRequestId do LOTE (copyBatchId gravado em cada
//   cópia): o reenvio devolve as cópias já gravadas, sem copiar de novo. Os
//   clientRequestId das cópias são DERIVADOS (UUID com o formato v5:
//   sha-1 de "lote:origem"), então dois envios iguais ao mesmo tempo batem no
//   índice único userId+clientRequestId e um deles perde — nunca duplica.
// • O teto é "macio" como no resto do FoodLog (contagem, não trava): duas
//   ações diferentes no mesmo instante podem passar de 100 por pouco.
//
// CP-N3.3 (G1/S6) — Vínculo com a dieta. Uma cópia só conta como refeição
// MARCADA no dia de destino quando:
//   • o registro de origem é uma marcação (source 'diet_plan' com dietMealId);
//   • a refeição EXISTE na versão da dieta do dia de DESTINO
//     (findDietPlanVersionFor) e ainda não está marcada nesse dia;
//   • a opção de origem (se tinha) existe nessa refeição da versão de destino;
//   • é a 1ª do lote para aquela refeição.
// Aí a cópia grava source 'diet_plan' com dietPlanId/Version/Revision do
// DESTINO, dietMealId/dietOptionId no registro e nos itens, mesmo status e
// porção do original (os valores são o retrato do original, como toda cópia).
// Em TODOS os outros casos é a cópia de sempre (source 'copy') SEM
// dietMealId/dietOptionId nos itens nem no registro: um registro sem vínculo
// nunca conta como refeição feita (antes o vínculo era copiado e a refeição
// parecia marcada num dia em que nem existia). As marcações do destino e a
// versão são lidas ANTES da transação; se mesmo assim o índice da marcação
// (userId, dietMealId, localDate) colidir numa corrida, o lote é refeito
// UMA vez todo sem vínculo — o lote nunca cai por isso (S3: o E11000 é
// separado pelo keyPattern).
//
// Logs: nada de nome, quantidade, valor, dia ou id.

import { createHash } from 'node:crypto';

import {
  DAILY_FOOD_LOG_MAX,
  isStreakEligible,
  roundNutrient,
  sumNutrients,
  type CopyFoodLogsData,
  type FoodLogResponse,
  type LocalDate,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { FoodLogModel, type IFoodLog, type IFoodLogItem } from '../models/FoodLog';
import type { ApiError } from '../utils/error.utils';
import { runInTransaction } from '../utils/transaction.utils';
import { findDietPlanVersionFor, type StoredDietPlan } from './dietPlan.service';
import {
  FOOD_LOG_ERROR_CODES,
  assertWithinWindow,
  clientRequestIdConflict,
  isDietMarkKeyError,
  isDuplicateKeyError,
  serializeFoodLog,
  type StoredFoodLog,
} from './foodLog.service';
import { ensureDailyTargetSafely, type TargetUser } from './dailyTarget.service';

/** Status que a cópia leva (decisão 6: "Pulei" fica de fora). */
export const COPYABLE_STATUSES: ReadonlyArray<IFoodLog['status']> = ['eaten', 'deviated'];

export interface CopyFoodLogsResult {
  /** false = reenvio do mesmo lote (nada novo gravado). */
  created: boolean;
  foodLogs: FoodLogResponse[];
  /** Elegível para streak/XP no dia de destino (para o ponto único de efeitos). */
  streakEligible: boolean;
}

function dailyLimitReached(): ApiError {
  return Object.assign(new Error('This day already has the maximum number of food logs.'), {
    statusCode: 409,
    code: FOOD_LOG_ERROR_CODES.dailyLimit,
  }) as ApiError;
}

/** clientRequestId de uma cópia: UUID (formato v5) de sha-1("lote:origem"), estável entre reenvios. */
export function deriveCopyClientRequestId(batchId: string, sourceId: string): string {
  const hash = createHash('sha1').update(`${batchId.toLowerCase()}:${sourceId.toLowerCase()}`).digest();
  const bytes = Uint8Array.from(hash.subarray(0, 16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Cópias já gravadas deste lote (reenvio), na ordem em que foram gravadas. */
export async function findCopyBatch(userId: unknown, batchId: string): Promise<StoredFoodLog[]> {
  return FoodLogModel.find({ userId, copyBatchId: batchId })
    .sort({ createdAt: 1, _id: 1 })
    .lean<StoredFoodLog[]>();
}

/** Item copiado: os mesmos campos do retrato, com _id novo (o Mongoose gera). Sem vínculo: sem ids da dieta. */
function copyItem(item: IFoodLogItem, link: DietCopyLink | null): Omit<IFoodLogItem, '_id'> {
  return {
    name: item.name,
    ...(item.quantity != null && { quantity: item.quantity }),
    ...(item.unit != null && { unit: item.unit }),
    ...(item.resolvedGrams != null && { resolvedGrams: item.resolvedGrams }),
    ...(item.resolvedMl != null && { resolvedMl: item.resolvedMl }),
    calories: roundNutrient(item.calories),
    protein: roundNutrient(item.protein),
    carbs: roundNutrient(item.carbs),
    fat: roundNutrient(item.fat),
    ...(item.userFoodId != null && { userFoodId: item.userFoodId }),
    ...(item.servingId != null && { servingId: item.servingId }),
    ...(link && { dietMealId: link.mealId }),
    ...(link?.optionId !== undefined && { dietOptionId: link.optionId }),
  };
}

/** Vínculo de uma cópia com a refeição da dieta do dia de destino (G1). */
interface DietCopyLink {
  plan: StoredDietPlan;
  mealId: string;
  optionId?: string;
}

/**
 * Cópias que ficam vinculadas à dieta do destino (por id do registro de
 * origem). Regras no cabeçalho (G1). Leitura antes da transação.
 */
async function resolveDietCopyLinks(
  userId: unknown,
  toDate: LocalDate,
  sources: readonly StoredFoodLog[]
): Promise<Map<string, DietCopyLink>> {
  const links = new Map<string, DietCopyLink>();
  const candidates = sources.filter(source => source.source === 'diet_plan' && typeof source.dietMealId === 'string');
  if (candidates.length === 0) return links;
  const plan = await findDietPlanVersionFor(userId, toDate);
  if (!plan) return links;
  const markedOnDestination = await FoodLogModel.find({
    userId,
    localDate: toDate,
    source: 'diet_plan',
    dietMealId: { $type: 'string' },
  })
    .select({ dietMealId: 1 })
    .lean<Array<Pick<IFoodLog, 'dietMealId'>>>();
  const taken = new Set(markedOnDestination.map(log => log.dietMealId));
  for (const source of candidates) {
    const mealId = source.dietMealId as string;
    const meal = (plan.meals ?? []).find(item => item.id === mealId);
    if (!meal || taken.has(mealId)) continue;
    const optionId = source.dietOptionId ?? undefined;
    if (optionId !== undefined && !(meal.options ?? []).some(option => option.id === optionId)) continue;
    taken.add(mealId);
    links.set(String(source._id), { plan, mealId, ...(optionId !== undefined && { optionId }) });
  }
  return links;
}

/** Registros de origem: do usuário, do dia, com status copiável e o filtro pedido. */
async function findSources(userId: unknown, input: CopyFoodLogsData): Promise<StoredFoodLog[]> {
  const filter: Record<string, unknown> = {
    userId,
    localDate: input.fromDate,
    status: { $in: [...COPYABLE_STATUSES] },
  };
  if (input.mealSlot) filter.mealSlot = input.mealSlot;
  if (input.logIds) filter._id = { $in: input.logIds.map(id => new mongoose.Types.ObjectId(id)) };
  return FoodLogModel.find(filter).sort({ createdAt: 1, _id: 1 }).lean<StoredFoodLog[]>();
}

/**
 * Copia (tudo ou nada). Quem chama confere o Pro ANTES — mas depois de
 * conferir o reenvio (findCopyBatch), para uma assinatura que venceu entre o
 * envio e o reenvio não transformar um sucesso em 403.
 */
export async function copyFoodLogs(user: TargetUser, input: CopyFoodLogsData, now: Date): Promise<CopyFoodLogsResult> {
  const userId = user._id;
  const batchId = input.clientRequestId;
  const toDate = input.toDate as LocalDate;
  const streakEligible = isStreakEligible(toDate, user.timezone, now);

  assertWithinWindow(input.fromDate as LocalDate, user.timezone, now);
  assertWithinWindow(toDate, user.timezone, now);

  const sources = await findSources(userId, input);
  if (sources.length === 0) return { created: true, foodLogs: [], streakEligible };

  const buildDocs = (links: ReadonlyMap<string, DietCopyLink>) =>
    sources.map(source => {
      const link = links.get(String(source._id)) ?? null;
      const items = source.items.map(item => copyItem(item, link));
      return {
        userId,
        localDate: toDate,
        mealSlot: source.mealSlot,
        source: link ? ('diet_plan' as const) : ('copy' as const),
        status: source.status,
        items,
        totals: sumNutrients(items),
        clientRequestId: deriveCopyClientRequestId(batchId, String(source._id)),
        copiedFromId: source._id,
        copyBatchId: batchId,
        streakEligible,
        ...(link && {
          dietPlanId: link.plan._id,
          dietPlanVersion: link.plan.version,
          dietPlanRevision: link.plan.revision,
          dietMealId: link.mealId,
          ...(link.optionId !== undefined && { dietOptionId: link.optionId }),
          ...(source.portionFraction != null && { portionFraction: source.portionFraction }),
        }),
      };
    });

  const insertBatch = (docs: ReturnType<typeof buildDocs>) =>
    runInTransaction(async session => {
      // Recomeça do zero a cada tentativa do withTransaction.
      const count = await FoodLogModel.countDocuments({ userId, localDate: toDate }).session(session);
      if (count + docs.length > DAILY_FOOD_LOG_MAX) throw dailyLimitReached();
      const created = await FoodLogModel.insertMany(docs, { session, ordered: true });
      return created.map(doc => (typeof doc.toObject === 'function' ? doc.toObject() : doc) as StoredFoodLog);
    });

  const links = await resolveDietCopyLinks(userId, toDate, sources);
  let inserted: StoredFoodLog[];
  try {
    try {
      inserted = await insertBatch(buildDocs(links));
    } catch (error) {
      // Corrida com uma marcação do destino (índice da dieta): o lote todo sem
      // vínculo, uma vez. Rede extra: com vínculo, QUALQUER E11000 sem o lote
      // vencedor (outro envio do mesmo clientRequestId) também refaz sem
      // vínculo — se o índice não der para reconhecer, a cópia não cai.
      if (!(links.size > 0 && isDuplicateKeyError(error))) throw error;
      if (!isDietMarkKeyError(error) && (await findCopyBatch(userId, batchId)).length > 0) throw error;
      inserted = await insertBatch(buildDocs(new Map()));
    }
  } catch (error) {
    // Outro envio do MESMO lote gravou primeiro: devolve o dele (confere que
    // o lote existe de verdade antes de responder como reenvio).
    if (!isDuplicateKeyError(error)) throw error;
    const winner = await findCopyBatch(userId, batchId);
    // E11000 sem o lote: um id derivado bateu num registro de outro tipo → 409, nunca 500.
    if (winner.length === 0) throw clientRequestIdConflict();
    return { created: false, foodLogs: winner.map(serializeFoodLog), streakEligible };
  }

  await ensureDailyTargetSafely(user, toDate, now);
  return { created: true, foodLogs: inserted.map(serializeFoodLog), streakEligible };
}
