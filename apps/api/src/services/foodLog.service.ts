// apps/api/src/services/foodLog.service.ts
// CP-N1.1 — Registro manual (registro rápido) de refeições no FoodLog.
//
// • Totais SEMPRE do servidor: cada valor do item com roundNutrient e os
//   totais = soma dos itens (sumNutrients). O que o app mandar de totais,
//   source ou status é descartado pelo Zod.
// • Idempotência pelo clientRequestId (índice único userId+clientRequestId):
//   o reenvio devolve o registro já gravado, mesmo que a janela de datas já
//   tenha fechado (resposta perdida e reenvio depois da meia-noite).
// • Neste CP só source 'manual' é editável/apagável; sem XP, missões nem
//   relatório (CP-N1.4b/c). Streak: ver CP-N1.4a abaixo.
// • CP-N1.2: DELETE também aceita source 'blend' (apaga o FoodLog e o
//   BlendLog ligado, na mesma transação, sem mexer em XP/blendCount);
//   PATCH de 'blend' continua 409 (CP-N2.1: só para localDate e items —
//   refeição e porção do blend passam, em blendFoodLog.service). Teto de DAILY_FOOD_LOG_MAX registros por
//   dia (blends e manuais juntos) no POST e no PATCH que muda a data.
// • CP-N3.3: DELETE também apaga a marcação da dieta, o registro de Meus
//   alimentos e o de refeição salva (T1); o POST/PATCH manual descarta
//   dietMealId/dietOptionId vindos do app (T3); createIdempotentFoodLog é o
//   caminho comum dos registros com clientRequestId (manual, alimento,
//   refeição salva).
// • CP-N1.4a: streakEligible decidido aqui, na gravação (isStreakEligible no
//   fuso da conta); o PATCH que muda o dia decide de novo com o instante da
//   edição; o reenvio não recalcula. Quem chama (controller) passa os dias
//   que mudaram ao ponto único de efeitos (dayEffects.onDayChanged).

import {
  DAILY_FOOD_LOG_MAX,
  effectiveLoggedAt,
  hasMacroCalorieMismatch,
  isStreakEligible,
  isWithinBackdateWindow,
  resolveLoggedAt,
  roundNutrient,
  sumNutrients,
  type CreateFoodLogInput,
  type DietMealLogItem,
  type FoodLogItemInput,
  type FoodLogResponse,
  type LocalDate,
  type UpdateFoodLogInput,
} from '@blendi/shared';
import mongoose, { type ClientSession } from 'mongoose';

import { BlendLogModel } from '../models/BlendLog';
import { DIET_MARK_UNIQUE_INDEX_NAME, FoodLogModel, type IFoodLog, type IFoodLogItem } from '../models/FoodLog';
import type { ApiError } from '../utils/error.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { runInTransaction } from '../utils/transaction.utils';
import { ensureDailyTargetSafely, type TargetUser } from './dailyTarget.service';

export const FOOD_LOG_ERROR_CODES = {
  dateOutOfWindow: 'foodLog/date-out-of-window',
  notFound: 'foodLog/not-found',
  notEditable: 'foodLog/not-editable',
  /** CP-N1.2 — o dia já tem DAILY_FOOD_LOG_MAX registros. */
  dailyLimit: 'foodLog/daily-limit',
  /**
   * CP-N2.3 — o clientRequestId já é de OUTRO tipo de registro (ex.: o id de
   * um blend mandado como registro manual, ou o contrário). Antes: 500 (E11000)
   * ou, pior, o blend devolvido como "reenvio" do manual.
   */
  clientRequestIdConflict: 'foodLog/client-request-id-conflict',
} as const;

// CP-N2.3: a cópia (source 'copy') é um retrato dos itens, sem BlendLog —
// edita e apaga como o manual (sem isso ficaria presa no diário).
const EDITABLE_SOURCES: ReadonlySet<IFoodLog['source']> = new Set(['manual', 'copy']);
/** CP-N2.1 — PATCH: manual e cópia (tudo) e blend (só refeição e porção, em blendFoodLog.service). */
const PATCHABLE_SOURCES: ReadonlySet<IFoodLog['source']> = new Set(['manual', 'copy', 'blend']);
/**
 * CP-N1.2 — apagar: manual, cópia (CP-N2.3) e blend (o blend vai junto).
 * CP-N3.3 (T1) — também a marcação da dieta (Desmarcar/Desfazer), o registro
 * de Meus alimentos e o de refeição salva. O PATCH continua recusando essas
 * origens (409): mudar uma marcação é marcar de novo pela rota da dieta.
 */
const DELETABLE_SOURCES: ReadonlySet<IFoodLog['source']> = new Set([
  'manual',
  'copy',
  'blend',
  'diet_plan',
  'user_food',
  'saved_meal',
]);
const DUPLICATE_KEY_ERROR = 11000;

function foodLogError(statusCode: number, code: string, message: string): ApiError {
  return Object.assign(new Error(message), { statusCode, code }) as ApiError;
}

const notFound = () => foodLogError(404, FOOD_LOG_ERROR_CODES.notFound, 'Food log not found.');
export const notEditable = () =>
  foodLogError(409, FOOD_LOG_ERROR_CODES.notEditable, 'This food log cannot be changed here.');
const outOfWindow = () =>
  foodLogError(400, FOOD_LOG_ERROR_CODES.dateOutOfWindow, 'The date is outside the allowed logging window.');
export const clientRequestIdConflict = () =>
  foodLogError(
    409,
    FOOD_LOG_ERROR_CODES.clientRequestIdConflict,
    'This clientRequestId is already used by another kind of log.'
  );
const dailyLimitReached = () =>
  foodLogError(409, FOOD_LOG_ERROR_CODES.dailyLimit, 'This day already has the maximum number of food logs.');

/**
 * E11000? Também o MongoBulkWriteError do insertMany (código no topo ou só em
 * writeErrors[i].code, conforme a versão do driver).
 */
export function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ((error as { code?: unknown }).code === DUPLICATE_KEY_ERROR) return true;
  return writeErrorsOf(error).some(item => item.code === DUPLICATE_KEY_ERROR);
}

/** writeErrors do MongoBulkWriteError (lista, ou um só objeto nas versões antigas). */
function writeErrorsOf(error: object): Array<{ code?: unknown; errmsg?: unknown }> {
  const { writeErrors } = error as { writeErrors?: unknown };
  if (Array.isArray(writeErrors)) return writeErrors.filter(item => typeof item === 'object' && item !== null);
  return typeof writeErrors === 'object' && writeErrors !== null ? [writeErrors as { code?: unknown; errmsg?: unknown }] : [];
}

/**
 * CP-N3.3 (S3) — Campos do índice que colidiu num E11000 (keyPattern; o
 * driver antigo só manda keyValue). Lista vazia = não dá para saber (o
 * MongoBulkWriteError do insertMany não traz nenhum dos dois). Só os NOMES
 * dos campos: o valor da chave nunca sai daqui.
 */
export function duplicateKeyFields(error: unknown): string[] {
  if (!isDuplicateKeyError(error)) return [];
  const { keyPattern, keyValue } = error as { keyPattern?: unknown; keyValue?: unknown };
  const source = keyPattern ?? keyValue;
  return source && typeof source === 'object' ? Object.keys(source) : [];
}

/** O errmsg do servidor cita o índice: "... index: <nome> dup key: ...". */
const DIET_MARK_INDEX_IN_MESSAGE = new RegExp(`\\bindex:\\s*${DIET_MARK_UNIQUE_INDEX_NAME}\\b`);

/**
 * E11000 do índice da marcação da dieta (userId, dietMealId, localDate)?
 * Pelo keyPattern quando vem (create/findOneAndUpdate); senão pelo NOME do
 * índice no errmsg (insertMany → MongoBulkWriteError, só errmsg).
 */
export function isDietMarkKeyError(error: unknown): boolean {
  if (!isDuplicateKeyError(error)) return false;
  if (duplicateKeyFields(error).includes('dietMealId')) return true;
  const messages = [
    (error as { errmsg?: unknown }).errmsg,
    (error as { message?: unknown }).message,
    ...writeErrorsOf(error as object).map(item => item.errmsg),
  ];
  return messages.some(message => typeof message === 'string' && DIET_MARK_INDEX_IN_MESSAGE.test(message));
}

/** Valida o fuso da conta com o erro da API (400) e confere a janela de datas. */
export function assertWithinWindow(localDate: LocalDate, timezone: string, now: Date): void {
  todayLocalDateKey(timezone, now);
  if (!isWithinBackdateWindow(localDate, timezone, now)) throw outOfWindow();
}

/**
 * CP-N1.2 — 409 'foodLog/daily-limit' se o dia já tem DAILY_FOOD_LOG_MAX
 * registros (blends e manuais juntos). Teto "macio": dois envios ao mesmo
 * tempo no 100º registro podem passar os dois (a contagem não trava a
 * coleção). Serve para segurar volume, não como cota exata.
 */
export async function assertDailyCapacity(
  userId: unknown,
  localDate: string,
  session?: ClientSession
): Promise<void> {
  const count = await FoodLogModel.countDocuments({ userId, localDate }).session(session ?? null);
  if (count >= DAILY_FOOD_LOG_MAX) throw dailyLimitReached();
}

/** Item como vai para o banco: valores nutricionais com 1 casa decimal. */
export function normalizeItem(item: FoodLogItemInput): Omit<IFoodLogItem, '_id'> {
  return {
    name: item.name,
    ...(item.quantity !== undefined && { quantity: roundNutrient(item.quantity) }),
    ...(item.unit !== undefined && { unit: item.unit }),
    ...(item.resolvedGrams !== undefined && { resolvedGrams: roundNutrient(item.resolvedGrams) }),
    ...(item.resolvedMl !== undefined && { resolvedMl: roundNutrient(item.resolvedMl) }),
    calories: roundNutrient(item.calories),
    protein: roundNutrient(item.protein),
    carbs: roundNutrient(item.carbs),
    fat: roundNutrient(item.fat),
    ...(item.userFoodId !== undefined && { userFoodId: new mongoose.Types.ObjectId(item.userFoodId) }),
    // CP-N3.3 (T3): dietMealId/dietOptionId mandados pelo app são DESCARTADOS —
    // o vínculo com a dieta só nasce no servidor (marcação e cópia), senão um
    // registro manual contaria como refeição marcada.
  };
}

/** CP-N3.3 — Item calculado pelo servidor (snapshot do shared) → subdocumento. */
export function toStoredLogItem(item: DietMealLogItem): Omit<IFoodLogItem, '_id'> {
  return {
    name: item.name,
    ...(item.quantity !== undefined && { quantity: item.quantity }),
    ...(item.unit !== undefined && { unit: item.unit }),
    ...(item.resolvedGrams !== undefined && { resolvedGrams: item.resolvedGrams }),
    ...(item.resolvedMl !== undefined && { resolvedMl: item.resolvedMl }),
    calories: item.calories,
    protein: item.protein,
    carbs: item.carbs,
    fat: item.fat,
    ...(item.userFoodId !== undefined && { userFoodId: new mongoose.Types.ObjectId(item.userFoodId) }),
    ...(item.servingId !== undefined && { servingId: item.servingId }),
    ...(item.dietMealId !== undefined && { dietMealId: item.dietMealId }),
    ...(item.dietOptionId !== undefined && { dietOptionId: item.dietOptionId }),
  };
}

/** Itens normalizados e os totais do servidor. */
export function buildItemsAndTotals(items: readonly FoodLogItemInput[]) {
  const normalized = items.map(normalizeItem);
  return { items: normalized, totals: sumNutrients(normalized) };
}

export type StoredFoodLog = IFoodLog & { _id: mongoose.Types.ObjectId };

/** Formato de resposta (foodLogSchema do shared). */
export function serializeFoodLog(log: StoredFoodLog): FoodLogResponse {
  return {
    id: String(log._id),
    localDate: log.localDate as LocalDate,
    mealSlot: log.mealSlot,
    source: log.source,
    status: log.status,
    items: log.items.map(item => ({
      id: String(item._id),
      name: item.name,
      ...(item.quantity != null && { quantity: item.quantity }),
      ...(item.unit != null && { unit: item.unit }),
      ...(item.resolvedGrams != null && { resolvedGrams: item.resolvedGrams }),
      ...(item.resolvedMl != null && { resolvedMl: item.resolvedMl }),
      calories: item.calories,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      ...(item.userFoodId != null && { userFoodId: String(item.userFoodId) }),
      ...(item.dietMealId != null && { dietMealId: item.dietMealId }),
      ...(item.dietOptionId != null && { dietOptionId: item.dietOptionId }),
      ...(item.servingId != null && { servingId: item.servingId }),
    })),
    totals: {
      calories: log.totals.calories,
      protein: log.totals.protein,
      carbs: log.totals.carbs,
      fat: log.totals.fat,
    },
    clientRequestId: log.clientRequestId,
    blendLogId: log.blendLogId ? String(log.blendLogId) : null,
    ...(log.copiedFromId != null && { copiedFromId: String(log.copiedFromId) }),
    ...(log.dietPlanId != null && { dietPlanId: String(log.dietPlanId) }),
    ...(log.dietPlanVersion != null && { dietPlanVersion: log.dietPlanVersion }),
    ...(log.dietPlanRevision != null && { dietPlanRevision: log.dietPlanRevision }),
    ...(log.dietMealId != null && { dietMealId: log.dietMealId }),
    ...(log.dietOptionId != null && { dietOptionId: log.dietOptionId }),
    ...(log.portionFraction != null && { portionFraction: log.portionFraction }),
    macroMismatch: log.items.some(item => hasMacroCalorieMismatch(item)),
    createdAt: new Date(log.createdAt).toISOString(),
    updatedAt: new Date(log.updatedAt).toISOString(),
    // CP-N4.5 — a hora que vale (toque, marcação ou fim do blend; senão createdAt).
    loggedAt: effectiveLoggedAt(log).toISOString(),
  };
}

function isObjectId(value: string): boolean {
  return /^[a-f0-9]{24}$/i.test(value);
}

export interface CreateFoodLogResult {
  created: boolean;
  foodLog: FoodLogResponse;
  /** CP-N2.3 — elegibilidade GRAVADA (no reenvio, a da primeira gravação). */
  streakEligible: boolean;
}

/** Reenvio só vale para um registro da MESMA origem; outro tipo com o mesmo id → 409. */
function replayOf(existing: StoredFoodLog, source: IFoodLog['source']): CreateFoodLogResult {
  if (existing.source !== source) throw clientRequestIdConflict();
  return { created: false, foodLog: serializeFoodLog(existing), streakEligible: existing.streakEligible !== false };
}

/** CP-N3.3 — O que um registro novo grava (o resto vem da conta e do relógio). */
export interface IdempotentFoodLogInput {
  localDate: LocalDate;
  mealSlot: IFoodLog['mealSlot'];
  source: IFoodLog['source'];
  clientRequestId: string;
  /**
   * CP-N4.5 — hora do toque mandada pelo app (texto ISO, ou o completedAt do
   * blend). Gravada só se resolveLoggedAt aceitar (mesmo dia local, sem
   * futuro além da folga); senão vale a hora do envio, sem erro.
   */
  loggedAt?: string | Date;
  /**
   * Monta itens e totais. Chamado só DEPOIS do reenvio, da janela e do teto
   * do dia: um reenvio devolve o já gravado mesmo que o alimento tenha sido
   * mudado/arquivado depois. Pode lançar (400/404 de quem chama).
   */
  build: () => Promise<{ items: Array<Omit<IFoodLogItem, '_id'>>; totals: IFoodLog['totals'] }>;
}

/**
 * POST de um registro com clientRequestId (manual; CP-N3.3: alimento e
 * refeição salva): 201 quando grava, 200 com o já gravado no reenvio (só da
 * mesma origem — outra origem com o mesmo id → 409).
 */
export async function createIdempotentFoodLog(
  user: TargetUser,
  input: IdempotentFoodLogInput,
  now: Date
): Promise<CreateFoodLogResult> {
  const userId = user._id;
  const findExisting = () =>
    FoodLogModel.findOne({ userId, clientRequestId: input.clientRequestId }).lean<StoredFoodLog>();

  // Reenvio ANTES da janela: a resposta do primeiro POST pode ter se perdido
  // e o reenvio chegar depois da meia-noite, com o dia já fora da janela.
  const existing = await findExisting();
  if (existing) return replayOf(existing, input.source);

  assertWithinWindow(input.localDate, user.timezone, now);
  await assertDailyCapacity(userId, input.localDate);

  const { items, totals } = await input.build();
  const streakEligible = isStreakEligible(input.localDate, user.timezone, now);
  const loggedAt = resolveLoggedAt(input.loggedAt, input.localDate, user.timezone, now);
  let created: StoredFoodLog;
  try {
    const doc = await FoodLogModel.create({
      userId,
      localDate: input.localDate,
      mealSlot: input.mealSlot,
      source: input.source,
      status: 'eaten',
      items,
      totals,
      clientRequestId: input.clientRequestId,
      streakEligible,
      ...(loggedAt && { loggedAt }),
    });
    created = doc.toObject() as StoredFoodLog;
  } catch (error) {
    // Dois envios iguais ao mesmo tempo: o outro gravou primeiro.
    if (!isDuplicateKeyError(error)) throw error;
    const winner = await findExisting();
    // E11000 sem registro com o id: colidiu com outro índice único → nunca 500.
    if (!winner) throw clientRequestIdConflict();
    return replayOf(winner, input.source);
  }

  await ensureDailyTargetSafely(user, input.localDate, now);
  return { created: true, foodLog: serializeFoodLog(created), streakEligible };
}

/** POST /food-logs: 201 quando grava, 200 com o registro existente no reenvio. */
export async function createManualFoodLog(
  user: TargetUser,
  input: CreateFoodLogInput,
  now: Date
): Promise<CreateFoodLogResult> {
  return createIdempotentFoodLog(
    user,
    {
      localDate: input.localDate,
      mealSlot: input.mealSlot,
      source: 'manual',
      clientRequestId: input.clientRequestId,
      ...(input.loggedAt !== undefined && { loggedAt: input.loggedAt }),
      build: async () => buildItemsAndTotals(input.items),
    },
    now
  );
}

async function findOwn(user: TargetUser, id: string, allowed: ReadonlySet<IFoodLog['source']>): Promise<StoredFoodLog> {
  if (!isObjectId(id)) throw notFound();
  const log = await FoodLogModel.findOne({ _id: id, userId: user._id }).lean<StoredFoodLog>();
  if (!log) throw notFound();
  if (!allowed.has(log.source)) throw notEditable();
  return log;
}

const findOwnEditable = (user: TargetUser, id: string) => findOwn(user, id, EDITABLE_SOURCES);

/**
 * CP-N2.1 — O registro do próprio usuário que o PATCH pode mexer (manual ou
 * blend); quem chama decide pela origem. Outras origens → 409; de outra
 * pessoa, inexistente ou id inválido → 404.
 */
export const findOwnFoodLogForUpdate = (user: TargetUser, id: string) => findOwn(user, id, PATCHABLE_SOURCES);

/** CP-N2.1 — 404 'foodLog/not-found' (apagado entre a leitura e a escrita). */
export const foodLogNotFound = notFound;

export interface UpdateFoodLogResult {
  foodLog: FoodLogResponse;
  /** Dia antes da edição (igual ao de agora se a data não mudou). */
  previousLocalDate: LocalDate;
  /** CP-N1.4b — streakEligible gravado depois da edição (sem o campo = elegível). */
  streakEligible: boolean;
}

/**
 * PATCH /food-logs/:id (só do próprio usuário e só 'manual'). items substitui a lista.
 * CP-N2.1: `loaded` = o registro já lido por quem chama (sem ler de novo);
 * portionFraction num manual → 409 'foodLog/not-editable' (porção é de blend).
 */
export async function updateManualFoodLog(
  user: TargetUser,
  id: string,
  input: UpdateFoodLogInput,
  now: Date,
  loaded?: StoredFoodLog
): Promise<UpdateFoodLogResult> {
  const current = loaded ?? (await findOwnEditable(user, id));
  if (!EDITABLE_SOURCES.has(current.source) || input.portionFraction !== undefined) throw notEditable();

  const set: Partial<IFoodLog> = {};
  // CP-N4.5 — mudar o dia tira a hora do toque: ela era do dia antigo (e a
  // hora que vale nunca fica fora do dia do registro).
  const unset: Record<string, 1> = {};
  if (input.localDate !== undefined && input.localDate !== current.localDate) {
    assertWithinWindow(input.localDate, user.timezone, now);
    // O registro sai de um dia e entra noutro: conta o teto do dia novo.
    await assertDailyCapacity(user._id, input.localDate);
    set.localDate = input.localDate;
    // CP-N1.4a: o registro "foi feito" de novo para o dia novo, agora.
    set.streakEligible = isStreakEligible(input.localDate, user.timezone, now);
    if (current.loggedAt) unset.loggedAt = 1;
  }
  if (input.mealSlot !== undefined) set.mealSlot = input.mealSlot;
  if (input.items !== undefined) {
    const { items, totals } = buildItemsAndTotals(input.items);
    set.items = items as IFoodLogItem[];
    set.totals = totals;
  }

  const updated = await FoodLogModel.findOneAndUpdate(
    { _id: current._id, userId: user._id, source: { $in: [...EDITABLE_SOURCES] } },
    { $set: set, ...(Object.keys(unset).length > 0 && { $unset: unset }) },
    { new: true, runValidators: true }
  ).lean<StoredFoodLog>();
  // Apagado (ou trocado de origem) entre a leitura e a escrita.
  if (!updated) throw notFound();

  await ensureDailyTargetSafely(user, updated.localDate as LocalDate, now);
  return {
    foodLog: serializeFoodLog(updated),
    previousLocalDate: current.localDate as LocalDate,
    streakEligible: updated.streakEligible !== false,
  };
}

export interface DeletedFoodLog {
  localDate: LocalDate;
  /** CP-N1.4b — o BlendLog que foi junto (só no registro de blend). */
  blendLogId: string | null;
}

/**
 * DELETE /food-logs/:id (só do próprio usuário; 'manual' ou 'blend'): apaga
 * de verdade. Registro de blend leva junto o BlendLog ligado, na mesma
 * transação — sem mexer em blendCount nem missões (decisão do Gabriel);
 * o streak é recalculado por quem chama (CP-N1.4a). Outras origens: 409 'foodLog/not-editable'.
 * Devolve o dia do registro apagado (CP-N1.4a: para o ponto único de efeitos)
 * e, no blend, o id do BlendLog ligado (CP-N1.4b: para tirar o XP dele).
 */
export async function deleteFoodLog(user: TargetUser, id: string, now: Date): Promise<DeletedFoodLog> {
  const current = await findOwn(user, id, DELETABLE_SOURCES);
  const localDate = current.localDate as LocalDate;
  // CP-N4.1 — apagar também é escrever: fora da janela, a mesma recusa do POST.
  assertWithinWindow(localDate, user.timezone, now);

  if (current.source !== 'blend') {
    const result = await FoodLogModel.deleteOne({ _id: current._id, userId: user._id, source: current.source });
    if (result.deletedCount === 0) throw notFound();
    return { localDate, blendLogId: null };
  }

  const deleted = await runInTransaction(async session => {
    const result = await FoodLogModel.deleteOne({ _id: current._id, userId: user._id, source: 'blend' }, { session });
    if (result.deletedCount === 0) return false;
    if (current.blendLogId) {
      await BlendLogModel.deleteOne({ _id: current.blendLogId, userId: user._id }, { session });
    }
    return true;
  });
  if (!deleted) throw notFound();
  return { localDate, blendLogId: current.blendLogId ? String(current.blendLogId) : null };
}
