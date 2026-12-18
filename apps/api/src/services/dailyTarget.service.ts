// apps/api/src/services/dailyTarget.service.ts
// CP-N1.1 — Meta de cada dia (DailyTarget). Decisão do Gabriel (08/12):
// • gravada no primeiro registro do dia (ensureDailyTarget) e sempre que a
//   pessoa muda as metas (recordTargetChange);
// • dia sem meta gravada usa a última anterior a ele; sem nenhuma, a meta
//   atual (getTargetsForDate).
//
// Dois cuidados além da regra (relatório do CP-N1.1):
// • Registro RETROATIVO num dia sem meta gravada congela a meta que valia
//   naquele dia (a última anterior), não a atual: lançar hoje a refeição de
//   anteontem não pode puxar a meta nova para anteontem.
// • Mudar a meta também atualiza dias FUTUROS já gravados (a folga de +1 dia
//   da janela): a meta de amanhã registrada antes da mudança não pode ficar
//   com o valor antigo.
//
// CP-N3.4 — a meta vem do MODO da conta (app / dieta / manual) pela função
// única targetResolution.service (resolveTargetsForDay do shared):
// • ensureDailyTarget (A1/D1): dia ≥ hoje grava a meta RESOLVIDA (antes era
//   sempre o perfil); dia passado continua congelando a anterior.
// • recordTargetChange (A7/A2b): RELÊ o User do banco (duas trocas seguidas
//   não gravam a configuração velha), grava HOJE com a meta resolvida e cada
//   dia FUTURO já gravado com a resolução DAQUELE dia (tipo de dia certo) —
//   não mais um updateMany com um valor só.
// • Linha nova grava dayTypeId, calorieFloor (B4: o piso do dia não muda se
//   o sexo mudar depois), warnings e dayTypeSchedule (A2a).
// • Leitura de dia ≥ hoje SEM linha: resolve na hora (sem gravar), não herda
//   a anterior (amanhã não recebe o tipo de dia de hoje). Dia passado sem
//   linha herda a anterior; se ela tem dayTypeSchedule, usa a entrada do dia
//   da semana do dia lido.
// • Âncora (A3, anchorPastTargets): antes de trocar modo/base/metas manuais
//   ou a dieta em modo dieta, uma conta SEM nenhuma linha antes de hoje
//   ganha a meta que valia (antes da troca) gravada em ontem.
// • Dia passado SEM nenhuma linha antes dele (revisão do CP-N3.4): herda a
//   linha MAIS ANTIGA antes de hoje (normalmente a âncora) — não só ontem,
//   mas D-2, D-3… também ficam com a meta de antes da troca. Só sem nenhuma
//   linha antes de hoje cai na meta atual, e aí com o tipo de dia DAQUELE
//   dia (schedule pelo dia da semana), nunca o de hoje. O registro
//   retroativo (ensureDailyTarget) congela exatamente o que a leitura mostra.
// • Nas rotas novas, recordTargetChangeOrThrow propaga o erro (com uma nova
//   tentativa): a troca não "dá certo" sem gravar o dia (A8). Os pontos
//   antigos continuam com o melhor esforço (recordTargetChangeSafely).
// • Resposta do dia: calorieFloor (o gravado; linha antiga = o piso atual),
//   warnings (os gravados + 'belowFloor' calculado + o aviso único pendente
//   'dietDeactivatedFallback' em hoje/futuro) e dayTypeId.
//
// "Hoje" é sempre no fuso da conta (todayLocalDateKey: fuso inválido → 400).
// Nenhum log com valor de meta, peso, idade ou sexo.

import {
  calorieFloorFor,
  isBelowFloorKcal,
  localDateWeekday,
  addDays,
  resolveDailyTargets,
  roundNutrient,
  sexForFloor,
  type DailyTargetSource,
  type DietTargetsBasis,
  type HealthDataConsentStatus,
  type LocalDate,
  type NutritionTargets,
  type TargetMode,
  type TargetNoticeCode,
  type TargetResolution,
  type UserGoal,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { DailyTargetModel, type IDailyTarget, type IDailyTargetScheduleEntry } from '../models/DailyTarget';
import { UserModel, type IUserManualTargets } from '../models/User';
import { ENTITLEMENT_PROJECTION } from '../utils/entitlement.utils';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { todayLocalDateKey } from '../utils/timezone.utils';
import {
  createTargetResolver,
  warningCodes,
  type PreviousTarget,
  type ResolvedForDay,
  type TargetResolver,
} from './targetResolution.service';

/**
 * Campos do User que a meta do dia lê (use em .select()). CP-N3.4 (B1): o
 * sexo e o corpo real (piso), o modo e as metas manuais, o corpo (manutenção
 * e menor), o plano (tipo de dia) e o consentimento.
 */
export const TARGET_USER_FIELDS = {
  timezone: 1,
  goal: 1,
  dailyCalorieTarget: 1,
  dailyProteinTarget: 1,
  dailyCarbTarget: 1,
  dailyFatTarget: 1,
  dailyHydrationTarget: 1,
  biologicalSex: 1,
  hasRealBodyProfile: 1,
  targetMode: 1,
  dietTargetsBasis: 1,
  manualTargets: 1,
  floorConfirmedFor: 1,
  weight: 1,
  height: 1,
  birthDate: 1,
  birthDateSetAt: 1,
  activityLevel: 1,
  weightGoal: 1,
  healthDataConsent: 1,
  targetNotice: 1,
  ...ENTITLEMENT_PROJECTION,
} as const;

export interface TargetUser {
  /** ObjectId ou o texto dele (documento do Mongoose, lean ou id do token). */
  _id: unknown;
  timezone: string;
  goal?: UserGoal | null;
  dailyCalorieTarget: number;
  dailyProteinTarget: number;
  dailyCarbTarget?: number | null;
  dailyFatTarget?: number | null;
  dailyHydrationTarget?: number | null;
  // CP-N3.4 — todos opcionais (quem monta o usuário à mão segue valendo).
  biologicalSex?: string | null;
  hasRealBodyProfile?: boolean | null;
  targetMode?: TargetMode | null;
  dietTargetsBasis?: DietTargetsBasis | null;
  manualTargets?: IUserManualTargets | null;
  floorConfirmedFor?: number | null;
  weight?: number | null;
  height?: number | null;
  birthDate?: Date | string | null;
  birthDateSetAt?: Date | string | null;
  activityLevel?: string | null;
  weightGoal?: string | null;
  isPro?: boolean | null;
  healthDataConsent?: { status: HealthDataConsentStatus; version: number } | null;
  targetNotice?: { code: TargetNoticeCode; at?: Date } | null;
}

export interface TargetSnapshot {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  hydrationMl: number;
  goal: UserGoal | null;
}

const DUPLICATE_KEY_ERROR = 11000;

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === DUPLICATE_KEY_ERROR;
}

function toObjectId(id: TargetUser['_id']): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/**
 * Metas atuais do PERFIL (modo app) pela função única (resolveDailyTargets,
 * CP-N1.3): carboidrato ausente = o que sobra das calorias; gordura ausente =
 * 30% das kcal ÷ 9; água ausente = padrão do shared.
 */
export function snapshotFromUser(user: TargetUser): TargetSnapshot {
  const targets = resolveDailyTargets(user);

  return {
    calories: roundNutrient(targets.calories),
    protein: roundNutrient(targets.protein),
    carbs: roundNutrient(targets.carbs),
    fat: roundNutrient(targets.fat),
    hydrationMl: roundNutrient(targets.hydrationMl),
    goal: user.goal ?? null,
  };
}

type StoredTarget = Pick<
  IDailyTarget,
  | 'localDate'
  | 'calories'
  | 'protein'
  | 'carbs'
  | 'fat'
  | 'hydrationMl'
  | 'goal'
  | 'source'
  | 'dayTypeId'
  | 'calorieFloor'
  | 'warnings'
  | 'dayTypeSchedule'
>;

/**
 * Meta gravada. Dia gravado antes do CP-N1.3 com carbo null (conta sem meta
 * de carbo) recebe, na leitura, o carbo derivado das metas DAQUELE dia (mesma
 * função) — o documento não é reescrito.
 */
function snapshotFromStored(doc: StoredTarget): TargetSnapshot {
  const carbs =
    typeof doc.carbs === 'number'
      ? doc.carbs
      : roundNutrient(
          resolveDailyTargets({
            dailyCalorieTarget: doc.calories,
            dailyProteinTarget: doc.protein,
            dailyFatTarget: doc.fat,
          }).carbs
        );
  return {
    calories: doc.calories,
    protein: doc.protein,
    carbs,
    fat: doc.fat,
    hydrationMl: doc.hydrationMl,
    goal: doc.goal ?? null,
  };
}

/** Extras do CP-N3.4 de uma meta (gravada ou resolvida). */
interface TargetExtras {
  dayTypeId: string | null;
  calorieFloor: number | null;
  warnings: string[];
}

/**
 * A linha que um dia sem linha herda (resolução 'previous'): com
 * dayTypeSchedule, a entrada do dia da semana do dia LIDO (A2a).
 */
function inheritFrom(doc: StoredTarget, day: LocalDate): { snapshot: TargetSnapshot; extras: TargetExtras } {
  const base = snapshotFromStored(doc);
  const extras: TargetExtras = { dayTypeId: doc.dayTypeId ?? null, calorieFloor: doc.calorieFloor ?? null, warnings: doc.warnings ?? [] };
  const schedule = doc.dayTypeSchedule ?? [];
  if (schedule.length === 0) return { snapshot: base, extras };
  const weekday = localDateWeekday(day);
  const entry = schedule.find(item => (item.weekdays ?? []).includes(weekday));
  if (!entry) return { snapshot: base, extras };
  return {
    snapshot: { ...base, calories: entry.calories, protein: entry.protein, carbs: entry.carbs, fat: entry.fat },
    extras: { ...extras, dayTypeId: entry.dayTypeId },
  };
}

function storedExtras(doc: StoredTarget): TargetExtras {
  return { dayTypeId: doc.dayTypeId ?? null, calorieFloor: doc.calorieFloor ?? null, warnings: doc.warnings ?? [] };
}

/**
 * A meta como a API responde: piso (o gravado; sem ele, o atual pelo sexo),
 * avisos gravados + 'belowFloor' calculado + o aviso único pendente em
 * hoje/futuro, e o tipo de dia.
 */
function toTargets(
  user: TargetUser,
  today: LocalDate,
  localDate: LocalDate,
  snapshot: TargetSnapshot,
  resolution: TargetResolution,
  source: DailyTargetSource,
  extras: TargetExtras
): NutritionTargets {
  const calorieFloor = extras.calorieFloor ?? calorieFloorFor(sexForFloor(user));
  const warnings = new Set(extras.warnings);
  if (isBelowFloorKcal(snapshot.calories, calorieFloor)) warnings.add('belowFloor');
  if (user.targetNotice?.code && localDate >= today) warnings.add(user.targetNotice.code);
  return {
    localDate,
    ...snapshot,
    source,
    resolution,
    dayTypeId: extras.dayTypeId,
    calorieFloor,
    warnings: [...warnings],
  };
}

/** Uma meta resolvida → snapshot e extras. */
function fromResolved(user: TargetUser, result: ResolvedForDay): { snapshot: TargetSnapshot; extras: TargetExtras; source: DailyTargetSource } {
  const { resolved } = result;
  return {
    snapshot: {
      calories: resolved.targets.calories,
      protein: resolved.targets.protein,
      carbs: resolved.targets.carbs,
      fat: resolved.targets.fat,
      hydrationMl: resolved.targets.hydrationMl,
      goal: user.goal ?? null,
    },
    extras: { dayTypeId: resolved.dayTypeId, calorieFloor: resolved.floorKcal, warnings: warningCodes(resolved) },
    source: resolved.source,
  };
}

/** O documento gravado de uma meta resolvida. */
function storedDocFrom(user: TargetUser, result: ResolvedForDay) {
  const { snapshot, extras, source } = fromResolved(user, result);
  return {
    ...snapshot,
    source,
    dayTypeId: extras.dayTypeId,
    calorieFloor: extras.calorieFloor,
    warnings: extras.warnings,
    dayTypeSchedule: result.schedule,
  };
}

function previousOf(doc: StoredTarget | null): PreviousTarget | null {
  if (!doc) return null;
  const snapshot = snapshotFromStored(doc);
  return {
    calories: snapshot.calories,
    protein: snapshot.protein,
    carbs: snapshot.carbs,
    fat: snapshot.fat,
    hydrationMl: snapshot.hydrationMl,
    source: doc.source,
  };
}

const STORED_FIELDS = {
  _id: 0,
  localDate: 1,
  calories: 1,
  protein: 1,
  carbs: 1,
  fat: 1,
  hydrationMl: 1,
  goal: 1,
  source: 1,
  dayTypeId: 1,
  calorieFloor: 1,
  warnings: 1,
  dayTypeSchedule: 1,
};

async function findStored(userId: mongoose.Types.ObjectId, localDate: LocalDate): Promise<StoredTarget | null> {
  return DailyTargetModel.findOne({ userId, localDate }).select(STORED_FIELDS).lean<StoredTarget>();
}

async function findLastBefore(userId: mongoose.Types.ObjectId, localDate: LocalDate): Promise<StoredTarget | null> {
  return DailyTargetModel.findOne({ userId, localDate: { $lt: localDate } })
    .sort({ localDate: -1 })
    .select(STORED_FIELDS)
    .lean<StoredTarget>();
}

/**
 * A linha MAIS ANTIGA antes de hoje (normalmente a âncora): a meta que valia
 * num dia passado que não tem nenhuma linha antes dele.
 */
async function findEarliestBefore(userId: mongoose.Types.ObjectId, today: LocalDate): Promise<StoredTarget | null> {
  return DailyTargetModel.findOne({ userId, localDate: { $lt: today } })
    .sort({ localDate: 1 })
    .select(STORED_FIELDS)
    .lean<StoredTarget>();
}

/** CP-N3.4 — A meta gravada mais recente ANTES de `localDate`, no formato da "meta anterior" (decisão 6). */
export async function previousTargetBefore(user: TargetUser, localDate: LocalDate): Promise<PreviousTarget | null> {
  return previousOf(await findLastBefore(toObjectId(user._id), localDate));
}

/** O modo que a conta usa hoje (só o modo dieta precisa da meta anterior). */
const usesDiet = (user: TargetUser) => user.targetMode === 'diet';

/**
 * Relê o User com os campos da meta (A7: a gravação usa o estado ATUAL do
 * banco, não o objeto de quem chamou). Usuário montado à mão (testes, ou
 * conta que sumiu no meio) → o que veio.
 */
export async function loadTargetUserById(user: TargetUser): Promise<TargetUser> {
  const fresh = await UserModel.findById(toObjectId(user._id)).select(TARGET_USER_FIELDS).lean<TargetUser>();
  return fresh ?? user;
}

/**
 * "Meta atual" para um dia passado de uma conta SEM nenhuma linha antes de
 * hoje: a resolvida para hoje, mas com o tipo de dia DAQUELE dia (entrada do
 * schedule pelo dia da semana) — nunca o tipo de dia de hoje (achado 7).
 */
async function currentForPastDay(
  user: TargetUser,
  resolver: TargetResolver,
  localDate: LocalDate
): Promise<{ snapshot: TargetSnapshot; extras: TargetExtras; source: DailyTargetSource }> {
  const result = await resolver.resolve(resolver.today);
  const current = fromResolved(user, result);
  const weekday = localDateWeekday(localDate);
  const entry = result.schedule.find(item => (item.weekdays ?? []).includes(weekday));
  if (!entry) return current;
  return {
    snapshot: { ...current.snapshot, calories: entry.calories, protein: entry.protein, carbs: entry.carbs, fat: entry.fat },
    extras: { ...current.extras, dayTypeId: entry.dayTypeId },
    source: current.source,
  };
}

async function currentTargets(user: TargetUser, resolver: TargetResolver, localDate: LocalDate): Promise<NutritionTargets> {
  const current = await currentForPastDay(user, resolver, localDate);
  return toTargets(user, resolver.today, localDate, current.snapshot, 'current', current.source, current.extras);
}

/**
 * Meta do dia: a gravada para ele; dia ≥ hoje sem linha → a resolvida na
 * hora (sem gravar); dia passado sem linha → a última anterior (com o
 * schedule do dia da semana); sem nenhuma, a mais antiga antes de hoje (a
 * âncora); sem nenhuma antes de hoje, a atual.
 */
export async function getTargetsForDate(user: TargetUser, localDate: LocalDate, now: Date = new Date()): Promise<NutritionTargets> {
  const userId = toObjectId(user._id);
  const resolver = createTargetResolver(user, now);
  const own = await findStored(userId, localDate);
  if (own) return toTargets(user, resolver.today, localDate, snapshotFromStored(own), 'day', own.source, storedExtras(own));

  if (localDate >= resolver.today) {
    const previous = usesDiet(user) ? previousOf(await findLastBefore(userId, localDate)) : null;
    const result = fromResolved(user, await resolver.resolve(localDate, { previous }));
    return toTargets(user, resolver.today, localDate, result.snapshot, 'current', result.source, result.extras);
  }

  const previous =
    (await findLastBefore(userId, localDate)) ?? (await findEarliestBefore(userId, resolver.today));
  if (previous) {
    const inherited = inheritFrom(previous, localDate);
    return toTargets(user, resolver.today, localDate, inherited.snapshot, 'previous', previous.source, inherited.extras);
  }

  return currentTargets(user, resolver, localDate);
}

/**
 * Metas de todos os dias de `days` (em ordem crescente) com DUAS consultas
 * ao DailyTarget: as gravadas no intervalo e a última antes dele (mais uma,
 * só quando há dia passado sem nenhuma linha antes: a mais antiga antes de
 * hoje). Mesma regra de getTargetsForDate, dia a dia (dia ≥ hoje sem linha
 * resolve na hora, sem consulta extra no modo app/manual).
 */
export async function getTargetsForDates(
  user: TargetUser,
  days: readonly LocalDate[],
  now: Date = new Date()
): Promise<Map<LocalDate, NutritionTargets>> {
  const result = new Map<LocalDate, NutritionTargets>();
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined || last === undefined) return result;

  const userId = toObjectId(user._id);
  const resolver = createTargetResolver(user, now);
  const [inRange, previous] = await Promise.all([
    DailyTargetModel.find({ userId, localDate: { $gte: first, $lte: last } })
      .sort({ localDate: 1 })
      .select(STORED_FIELDS)
      .lean<StoredTarget[]>(),
    findLastBefore(userId, first),
  ]);

  const byDate = new Map(inRange.map(doc => [doc.localDate, doc]));
  let carried: StoredTarget | null = previous;
  // undefined = ainda não consultada (só busca se algum dia precisar).
  let earliest: StoredTarget | null | undefined;

  for (const day of days) {
    const own = byDate.get(day);
    if (own) {
      result.set(day, toTargets(user, resolver.today, day, snapshotFromStored(own), 'day', own.source, storedExtras(own)));
      carried = own;
    } else if (day >= resolver.today) {
      const resolved = fromResolved(user, await resolver.resolve(day, { previous: usesDiet(user) ? previousOf(carried) : null }));
      result.set(day, toTargets(user, resolver.today, day, resolved.snapshot, 'current', resolved.source, resolved.extras));
    } else {
      if (!carried && earliest === undefined) earliest = await findEarliestBefore(userId, resolver.today);
      const source = carried ?? earliest ?? null;
      if (source) {
        const inherited = inheritFrom(source, day);
        result.set(day, toTargets(user, resolver.today, day, inherited.snapshot, 'previous', source.source, inherited.extras));
      } else {
        result.set(day, await currentTargets(user, resolver, day));
      }
    }
  }
  return result;
}

/**
 * Garante a meta gravada do dia (primeiro registro do dia). Nunca sobrescreve
 * um dia já gravado ($setOnInsert). Dia passado sem meta congela a que valia
 * nele — a mesma que a leitura mostra: a última anterior; sem nenhuma, a
 * mais antiga antes de hoje (a âncora); sem nenhuma antes de hoje, a atual
 * com o tipo de dia DAQUELE dia. Hoje e futuro, a meta RESOLVIDA pelo modo
 * da conta (CP-N3.4, A1/D1).
 */
export async function ensureDailyTarget(user: TargetUser, localDate: LocalDate, now: Date): Promise<void> {
  const userId = toObjectId(user._id);
  if (await findStored(userId, localDate)) return;

  const fresh = await loadTargetUserById(user);
  const resolver = createTargetResolver(fresh, now);
  const previous = await findLastBefore(userId, localDate);
  let doc: Record<string, unknown>;
  if (localDate < resolver.today) {
    const frozenFrom = previous ?? (await findEarliestBefore(userId, resolver.today));
    const frozen = frozenFrom
      ? { ...inheritFrom(frozenFrom, localDate), source: frozenFrom.source }
      : await currentForPastDay(fresh, resolver, localDate);
    doc = {
      ...frozen.snapshot,
      source: frozen.source,
      dayTypeId: frozen.extras.dayTypeId,
      ...(frozen.extras.calorieFloor !== null && { calorieFloor: frozen.extras.calorieFloor }),
      warnings: frozen.extras.warnings,
    };
  } else {
    doc = storedDocFrom(fresh, await resolver.resolve(localDate, { previous: previousOf(previous) }));
  }

  try {
    await DailyTargetModel.updateOne({ userId, localDate }, { $setOnInsert: doc }, { upsert: true });
  } catch (error) {
    // Dois registros do mesmo dia ao mesmo tempo: o outro já gravou.
    if (!isDuplicateKeyError(error)) throw error;
  }
}

async function upsertDay(userId: mongoose.Types.ObjectId, localDate: LocalDate, doc: Record<string, unknown>): Promise<void> {
  const write = () => DailyTargetModel.updateOne({ userId, localDate }, { $set: doc }, { upsert: true });
  try {
    await write();
  } catch (error) {
    // Corrida com outro upsert do mesmo dia: o documento já existe, o $set passa.
    if (!isDuplicateKeyError(error)) throw error;
    await write();
  }
}

/**
 * Metas mudaram: grava a meta de HOJE (fuso da conta) com a meta resolvida
 * e cada dia FUTURO já gravado com a resolução DAQUELE dia. Relê o User do
 * banco (A7); o objeto recebido só identifica a conta (ou vale se ela não
 * estiver no banco).
 */
export async function recordTargetChange(user: TargetUser, now: Date): Promise<void> {
  const userId = toObjectId(user._id);
  const fresh = await loadTargetUserById(user);
  const resolver = createTargetResolver(fresh, now);
  const today = resolver.today;

  const previousOfToday = usesDiet(fresh) ? previousOf(await findLastBefore(userId, today)) : null;
  const todayDoc = storedDocFrom(fresh, await resolver.resolve(today, { previous: previousOfToday }));
  await upsertDay(userId, today, todayDoc);

  const future = await DailyTargetModel.find({ userId, localDate: { $gt: today } })
    .sort({ localDate: 1 })
    .select(STORED_FIELDS)
    .lean<StoredTarget[]>();
  let carried: PreviousTarget = { ...(todayDoc as unknown as PreviousTarget) };
  for (const row of future) {
    const day = row.localDate as LocalDate;
    const doc = storedDocFrom(fresh, await resolver.resolve(day, { previous: carried }));
    await DailyTargetModel.updateOne({ userId, localDate: day }, { $set: doc });
    carried = doc as unknown as PreviousTarget;
  }
}

/**
 * CP-N3.4 (A8) — Para as rotas novas (PUT /users/me/targets, consentimento):
 * uma nova tentativa e, se ainda falhar, o erro SOBE (a troca não responde
 * 200 sem ter gravado o dia).
 */
export async function recordTargetChangeOrThrow(user: TargetUser, now: Date): Promise<void> {
  try {
    await recordTargetChange(user, now);
  } catch {
    await recordTargetChange(user, now);
  }
}

/**
 * Melhor esforço para os pontos que gravam metas (perfil, onboarding,
 * criação de conta, dieta): chamado DEPOIS da gravação dar certo; falha só
 * loga (sem id, sem valor) e nunca muda a resposta.
 */
export async function recordTargetChangeSafely(user: TargetUser | null | undefined, now: Date): Promise<void> {
  if (!user) return;
  try {
    await recordTargetChange(user, now);
  } catch (error) {
    logger.warn('nutrition/target-write-failed', 'Falha ao gravar a meta do dia (mudança de metas).', {
      operation: 'record',
      ...describeErrorForLog(error),
    });
  }
}

/** Melhor esforço para o registro de refeição: a refeição já foi gravada. */
export async function ensureDailyTargetSafely(user: TargetUser, localDate: LocalDate, now: Date): Promise<void> {
  try {
    await ensureDailyTarget(user, localDate, now);
  } catch (error) {
    logger.warn('nutrition/target-write-failed', 'Falha ao gravar a meta do dia (primeiro registro).', {
      operation: 'ensure',
      ...describeErrorForLog(error),
    });
  }
}

/**
 * CP-N3.4 (A3) — Âncora: antes de uma troca de modo/base/metas manuais (ou
 * da dieta em modo dieta), uma conta SEM nenhuma linha antes de hoje ganha,
 * em ONTEM, a meta que valia antes da troca ($setOnInsert): a leitura dos
 * dias passados herda dela em vez de cair na meta atual (que vai mudar).
 * Chame ANTES de gravar a mudança.
 */
export async function anchorPastTargets(user: TargetUser, now: Date): Promise<void> {
  const userId = toObjectId(user._id);
  const fresh = await loadTargetUserById(user);
  const today = todayLocalDateKey(fresh.timezone, now) as LocalDate;
  if (await findLastBefore(userId, today)) return;

  const current = await getTargetsForDate(fresh, today, now);
  const yesterday = addDays(today, -1);
  try {
    await DailyTargetModel.updateOne(
      { userId, localDate: yesterday },
      {
        $setOnInsert: {
          calories: current.calories,
          protein: current.protein,
          carbs: current.carbs,
          fat: current.fat,
          hydrationMl: current.hydrationMl,
          goal: current.goal,
          source: current.source,
          dayTypeId: current.dayTypeId ?? null,
          ...(typeof current.calorieFloor === 'number' && { calorieFloor: current.calorieFloor }),
          warnings: [],
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }
}

/**
 * true se o $set de um update de usuário mexe em meta ou goal (gatilho de
 * recordTargetChange). CP-N3.4 (B5): o sexo e o corpo real mudam o piso.
 */
export function touchesDailyTargets(updates: Record<string, unknown>): boolean {
  return [
    'goal',
    'dailyCalorieTarget',
    'dailyProteinTarget',
    'dailyCarbTarget',
    'dailyFatTarget',
    'dailyHydrationTarget',
    'biologicalSex',
    'hasRealBodyProfile',
  ].some(key => updates[key] !== undefined);
}

export type { IDailyTargetScheduleEntry };
