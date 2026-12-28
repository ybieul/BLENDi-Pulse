// CP-N2.3 — FILA ÚNICA de registros feitos sem internet: blend, registro
// rápido ('food', POST /food-logs) e água ('hydration', POST /hydration-logs).
//
// O arquivo mantém o nome e as funções da fila de blends (CP-N0.3a…CP-N2.2a)
// — quem só mexe com blend segue igual — e ganha as funções genéricas.
//
// Formato (chave 'pending_blend_logs', a mesma de sempre; um array JSON):
//   • todo item: type, localId, queuedAt (entrou na fila), attemptCount,
//     clientRequestId, localDate (do MOMENTO do registro), loggedAt (hora do
//     registro) e ownerId (conta que registrou);
//   • blend: os campos de CreateBlendLogInput "achatados" (como antes) +
//     mealSlot + completedAt;
//   • food: mealSlot + body (o corpo do POST /food-logs);
//   • hydration: body ({ amountMl, clientRequestId, localDate }).
// Migração: item gravado antes do CP-N2.3 (sem `type`) é blend — ganha
// type 'blend', loggedAt (= completedAt) e o que mais faltar UMA vez, e é
// regravado. Item com `type` desconhecido (build mais novo, depois de um
// downgrade) fica guardado como veio e nunca é enviado.
//
// Dono (achado da auditoria do CP-N2.3): a fila ativa não tinha dono — um
// logout que não chegou a guardar a fila (app morto no meio, boot sem
// refresh token) deixava a conta seguinte enviar os itens da anterior. Cada
// item novo leva ownerId; o envio pula item de outra conta, e o logout guarda
// cada item no nome do dono.
//
// CP-N3.3 — três tipos novos (mesmo ritmo, mesmas regras de recusa):
//   • diet_meal: marcação da dieta (POST /diet-plan/meals/:mealId/log) —
//     mealId + mealSlot + body (o corpo do POST, com optionId resolvido no
//     toque e clientMarkedAt) + preview;
//   • user_food_log: Meus alimentos (POST /food-logs com userFoodId) —
//     mealSlot + body + preview;
//   • saved_meal_log: refeição salva (POST /saved-meals/:id/log) —
//     savedMealId + mealSlot + body + preview.
// `preview` = o que o Diário mostra enquanto espera ("Aguardando envio"):
// nome e valores calculados NO APARELHO pela mesma conta do shared
// (buildDietMealLogSnapshot / computeItemNutrients) — nunca somam nos anéis.
// Marcação da dieta: UMA por refeição por dia também na fila (decisão 1):
// upsertPendingDietMeal tira a anterior da mesma (conta, dia, refeição).
//
// CP-N4.2 — supplement_check: check OU uncheck de um suplemento
// (POST/DELETE /supplement-stack/:id/check) — supplementId + body
// ({ action, localDate, clientRequestId }). Cada toque é um item, na ordem:
// o uncheck feito sem internet entra na fila (não cancela o check que
// espera — ele pode já estar no ar; check + uncheck chegam e se anulam, e o
// clientRequestId de cada um impede contar duas vezes). Não é refeição nem
// água: não aparece nas listas do Diário, só no Meu stack (otimista).

import {
  MEAL_SLOTS,
  isLocalDate,
  localHour,
  mealSlotForLocalHour,
  todayLocalDate,
  type CreateBlendLogInput,
  type CreateFoodLogInput,
  type LocalDate,
  type LogSavedMealInput,
  type MarkDietMealInput,
  type MealSlot,
  type NutrientTotals,
  type UserFoodLogInput,
} from '@blendi/shared';

import { createAppStorage } from '../config/storage';
import { assertNever } from './assertNever';
import { generateClientRequestId, isClientRequestId } from './clientRequestId.utils';

const PENDING_BLEND_STORAGE_ID = 'blendi-pulse';
const PENDING_BLEND_STORAGE_KEY = 'pending_blend_logs';

const pendingBlendStorage = createAppStorage(PENDING_BLEND_STORAGE_ID);

export const PENDING_LOG_TYPES = [
  'blend',
  'food',
  'hydration',
  'diet_meal',
  'user_food_log',
  'saved_meal_log',
  'supplement_check',
] as const;
export type PendingLogType = (typeof PENDING_LOG_TYPES)[number];

interface PendingLogBase {
  localId: string;
  queuedAt: string;
  attemptCount: number;
  /**
   * CP-N1.2 — id do envio (UUID v4): o mesmo em todo reenvio, para o servidor
   * não duplicar o registro nem repetir XP/streak/missões.
   */
  clientRequestId: string;
  /** Dia do registro no fuso do aparelho, no momento em que foi feito. */
  localDate: LocalDate;
  /** CP-N2.3 — hora do registro (ISO 8601); no blend, = completedAt. */
  loggedAt?: string;
  /** CP-N2.3 — conta que registrou (ausente em item antigo: é da conta logada). */
  ownerId?: string;
}

export interface PendingBlendLog extends PendingLogBase, CreateBlendLogInput {
  /** CP-N2.3 — ausente só em item gravado antes (normalizado para 'blend' na leitura). */
  type?: 'blend';
  clientRequestId: string;
  localDate: LocalDate;
  /**
   * CP-N1.2a — refeição pela hora local do aparelho em que o blend terminou
   * (não a hora do envio). `fromFavoriteId` (de CreateBlendLogInput) também
   * fica guardado quando o blend veio de um favorito.
   */
  mealSlot: MealSlot;
  /**
   * CP-N1.4b — hora em que o blend terminou (ISO 8601). O servidor a usa
   * para o streak/XP de um blend enviado depois (até 36 h).
   */
  completedAt: string;
}

/** CP-N2.3 — registro rápido que espera internet. */
export interface PendingFoodLog extends PendingLogBase {
  type: 'food';
  mealSlot: MealSlot;
  body: CreateFoodLogInput;
}

export interface PendingHydrationBody {
  amountMl: number;
  clientRequestId: string;
  localDate: LocalDate;
}

/** CP-N2.3 — copo de água que espera internet. */
export interface PendingHydrationLog extends PendingLogBase {
  type: 'hydration';
  body: PendingHydrationBody;
}

// ─── CP-N3.3 — dieta, Meus alimentos e refeição salva ───────────────────────

/** O que a tela mostra de um registro que espera (calculado no aparelho; nunca soma nos anéis). */
export interface PendingLogPreview {
  /** Nome do alimento, da refeição salva ou da refeição da dieta. */
  name: string;
  totals: NutrientTotals;
}

/** Marcação da dieta que espera: estado da marcação para o card e o Diário. */
export interface PendingDietMealPreview extends PendingLogPreview {
  status: NonNullable<MarkDietMealInput['status']>;
  /** Opção marcada (ou a de base do "comi diferente"); null em "Pulei". */
  optionId: string | null;
  portionFraction: number | null;
}

export type PendingDietMealBody = MarkDietMealInput & { clientRequestId: string; localDate: LocalDate };

/** CP-N3.3 — marcação da dieta sem internet (decisão 6). */
export interface PendingDietMealLog extends PendingLogBase {
  type: 'diet_meal';
  /** Refeição da dieta (id estável entre versões). */
  mealId: string;
  /** Refeição do Diário onde a marcação vai aparecer. */
  mealSlot: MealSlot;
  body: PendingDietMealBody;
  preview: PendingDietMealPreview;
}

/** CP-N3.3 — alimento de Meus alimentos sem internet. */
export interface PendingUserFoodLog extends PendingLogBase {
  type: 'user_food_log';
  mealSlot: MealSlot;
  body: UserFoodLogInput;
  preview: PendingLogPreview;
}

/** CP-N3.3 — refeição salva sem internet. */
export interface PendingSavedMealLog extends PendingLogBase {
  type: 'saved_meal_log';
  savedMealId: string;
  mealSlot: MealSlot;
  body: LogSavedMealInput;
  preview: PendingLogPreview;
}

// ─── CP-N4.2 — check de suplemento ──────────────────────────────────────────

export const SUPPLEMENT_CHECK_ACTIONS = ['check', 'uncheck'] as const;
export type SupplementCheckAction = (typeof SUPPLEMENT_CHECK_ACTIONS)[number];

export interface PendingSupplementCheckBody {
  action: SupplementCheckAction;
  clientRequestId: string;
  localDate: LocalDate;
}

/** CP-N4.2 — toque no suplemento que espera internet. */
export interface PendingSupplementCheckLog extends PendingLogBase {
  type: 'supplement_check';
  supplementId: string;
  body: PendingSupplementCheckBody;
}

export type PendingLog =
  | PendingBlendLog
  | PendingFoodLog
  | PendingHydrationLog
  | PendingDietMealLog
  | PendingUserFoodLog
  | PendingSavedMealLog
  | PendingSupplementCheckLog;

export function pendingLogType(item: PendingLog): PendingLogType {
  return item.type ?? 'blend';
}

/** Registro de comida que espera (tudo menos água e suplemento): aparece nas refeições do Diário. */
export type PendingMealLog = Exclude<PendingLog, PendingHydrationLog | PendingSupplementCheckLog>;

/** Tipos que viram linha de refeição no Diário. */
export type PendingMealLogType = Exclude<PendingLogType, 'hydration' | 'supplement_check'>;

/** O item da fila é de refeição (aparece nas refeições do Diário)? */
export function isPendingMealLog(item: PendingLog): item is PendingMealLog {
  const type = pendingLogType(item);
  return type !== 'hydration' && type !== 'supplement_check';
}

/** CP-N1.2a — o que o fim do blend fixa: id do envio, dia, refeição e (CP-N1.4b) a hora. */
export interface BlendSubmissionIds {
  clientRequestId: string;
  localDate: LocalDate;
  mealSlot: MealSlot;
  completedAt: string;
}

// ─── Dono dos itens novos ────────────────────────────────────────────────────
// auth.store registra quem é a conta logada (importar a store daqui criaria
// o ciclo auth.store → fila → auth.store).

let ownerResolver: () => string | undefined = () => undefined;

export function setPendingLogOwnerResolver(resolver: () => string | undefined): void {
  ownerResolver = resolver;
}

function currentOwner(): string | undefined {
  try {
    return ownerResolver() ?? undefined;
  } catch {
    return undefined;
  }
}

/** O item pode ser enviado pela conta `userId`? (sem dono = item antigo: da conta logada). */
export function isPendingLogOwnedBy(item: PendingLog, userId: string): boolean {
  return item.ownerId === undefined || item.ownerId === userId;
}

// ─── CP-N1.2 — id do envio, dia e refeição do blend ─────────────────────────

/**
 * Dia e hora de `instant` no fuso do aparelho (fuso ilegível → UTC, nunca
 * lança). Mesmo cálculo de getDeviceTimezone (services/timezone.service),
 * lido aqui direto: importar o serviço criaria o ciclo auth.store → fila →
 * serviço → auth.store.
 */
function deviceLocalMoment(instant: Date): { localDate: LocalDate; mealSlot: MealSlot; completedAt: string } {
  const valid = Number.isFinite(instant.getTime()) ? instant : new Date();
  const read = (timeZone: string) => ({
    localDate: todayLocalDate(timeZone, valid),
    mealSlot: mealSlotForLocalHour(localHour(valid, timeZone)),
    completedAt: valid.toISOString(),
  });
  try {
    return read(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return read('UTC');
  }
}

function isMealSlot(value: unknown): value is MealSlot {
  return (MEAL_SLOTS as readonly unknown[]).includes(value);
}

/**
 * Id do envio, dia, refeição e hora (CP-N1.4b) de um blend que acabou de
 * terminar (`now`): gerados UMA vez, no fim do blend, e reaproveitados no
 * envio online, na fila e no "Tentar de novo".
 */
export function createBlendSubmissionIds(now: Date = new Date()): BlendSubmissionIds {
  return { clientRequestId: generateClientRequestId(), ...deviceLocalMoment(now) };
}

function isIsoInstant(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(new Date(value).getTime());
}

/**
 * Blend gravado por um build anterior (sem tipo, id do envio, dia, refeição
 * e/ou hora do fim): ganha o que falta — dia, refeição e hora (CP-N1.4b) a
 * partir de queuedAt no fuso do aparelho. Devolve o mesmo objeto se não
 * faltava nada. fromFavoriteId não tem de onde ser recuperado.
 */
function withBlendSubmissionFields(item: PendingBlendLog): PendingBlendLog {
  const hasType = item.type === 'blend';
  const hasId = isClientRequestId(item.clientRequestId);
  const hasDate = isLocalDate(item.localDate);
  const hasMealSlot = isMealSlot(item.mealSlot);
  const hasCompletedAt = isIsoInstant(item.completedAt);
  const hasLoggedAt = isIsoInstant(item.loggedAt);
  if (hasType && hasId && hasDate && hasMealSlot && hasCompletedAt && hasLoggedAt) return item;
  const queuedMoment = deviceLocalMoment(new Date(item.queuedAt));
  const completedAt = hasCompletedAt ? item.completedAt : queuedMoment.completedAt;
  return {
    ...item,
    type: 'blend',
    clientRequestId: hasId ? item.clientRequestId.toLowerCase() : generateClientRequestId(),
    localDate: hasDate ? item.localDate : queuedMoment.localDate,
    mealSlot: hasMealSlot ? item.mealSlot : queuedMoment.mealSlot,
    completedAt,
    loggedAt: hasLoggedAt ? item.loggedAt : completedAt,
  };
}

function hasBaseFields(value: unknown): value is PendingLogBase & { type?: unknown } {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PendingLogBase>;
  return (
    typeof candidate.localId === 'string' &&
    typeof candidate.queuedAt === 'string' &&
    typeof candidate.attemptCount === 'number'
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** CP-N3.3 — o preview gravado tem nome e os 4 valores. */
function isPreview(value: unknown): value is PendingLogPreview {
  if (!value || typeof value !== 'object') return false;
  const preview = value as Partial<PendingLogPreview>;
  const totals = preview.totals as Partial<NutrientTotals> | undefined;
  return (
    typeof preview.name === 'string'
    && !!totals
    && isFiniteNumber(totals.calories)
    && isFiniteNumber(totals.protein)
    && isFiniteNumber(totals.carbs)
    && isFiniteNumber(totals.fat)
  );
}

function isPendingLogType(value: unknown): value is PendingLogType {
  return (PENDING_LOG_TYPES as readonly unknown[]).includes(value);
}

/** Item legível de um tipo conhecido, já normalizado; null = desconhecido/ilegível. */
function normalizeItem(value: unknown): PendingLog | null {
  if (!hasBaseFields(value)) return null;
  const type = value.type ?? 'blend';
  // Tipo de um build mais novo (depois de um downgrade): guardado, nunca enviado.
  if (!isPendingLogType(type)) return null;
  if (type === 'blend') return withBlendSubmissionFields(value as PendingBlendLog);
  if (!isClientRequestId(value.clientRequestId) || !isLocalDate(value.localDate)) return null;
  const body = (value as { body?: unknown }).body;
  if (!body || typeof body !== 'object') return null;
  switch (type) {
    case 'food': {
      const food = value as PendingFoodLog;
      return isMealSlot(food.mealSlot) ? food : null;
    }
    case 'hydration':
      return typeof (body as PendingHydrationBody).amountMl === 'number' ? (value as PendingHydrationLog) : null;
    case 'diet_meal': {
      const item = value as PendingDietMealLog;
      return typeof item.mealId === 'string' && item.mealId.length > 0 && isMealSlot(item.mealSlot) && isPreview(item.preview)
        ? item
        : null;
    }
    case 'user_food_log': {
      const item = value as PendingUserFoodLog;
      return isMealSlot(item.mealSlot) && typeof item.body.userFoodId === 'string' && isPreview(item.preview) ? item : null;
    }
    case 'saved_meal_log': {
      const item = value as PendingSavedMealLog;
      return typeof item.savedMealId === 'string' && isMealSlot(item.mealSlot) && isPreview(item.preview) ? item : null;
    }
    case 'supplement_check': {
      const item = value as PendingSupplementCheckLog;
      return typeof item.supplementId === 'string'
        && item.supplementId.length > 0
        && (SUPPLEMENT_CHECK_ACTIONS as readonly unknown[]).includes(item.body.action)
        ? item
        : null;
    }
    default:
      return assertNever(type, 'tipo da fila');
  }
}

// CP-N2.1 — quem mostra a fila (Diário: "Aguardando envio") é avisado a cada
// mudança, sem ficar relendo o armazenamento.
const pendingBlendListeners = new Set<() => void>();

export function subscribePendingBlends(listener: () => void): () => void {
  pendingBlendListeners.add(listener);
  return () => {
    pendingBlendListeners.delete(listener);
  };
}

/** CP-N2.3 — nome genérico (a fila tem todos os tipos). */
export const subscribePendingLogs = subscribePendingBlends;

function notifyPendingBlendListeners(): void {
  pendingBlendListeners.forEach(listener => {
    try {
      listener();
    } catch {
      // Um ouvinte com erro não impede os outros nem a gravação.
    }
  });
}

interface StoredQueue {
  items: PendingLog[];
  /** Itens de tipo desconhecido: guardados como vieram, nunca enviados. */
  unknown: unknown[];
}

/**
 * CP-N2.3 (achado da auditoria): JSON ilegível NÃO vira fila vazia regravada
 * por cima. O texto vai para uma chave de quarentena (uma vez) antes de a
 * fila recomeçar — dá para recuperar à mão e nada some calado.
 */
const QUARANTINE_KEY = 'pending_blend_logs_unreadable';

function readQueue(): StoredQueue {
  const serialized = pendingBlendStorage.getString(PENDING_BLEND_STORAGE_KEY);
  if (!serialized) return { items: [], unknown: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    parsed = undefined;
  }
  if (!Array.isArray(parsed)) {
    if (!pendingBlendStorage.getString(QUARANTINE_KEY)) pendingBlendStorage.set(QUARANTINE_KEY, serialized);
    pendingBlendStorage.delete(PENDING_BLEND_STORAGE_KEY);
    return { items: [], unknown: [] };
  }
  const items: PendingLog[] = [];
  const unknown: unknown[] = [];
  let changed = false;
  for (const raw of parsed) {
    const item = normalizeItem(raw);
    if (item) {
      if (item !== raw) changed = true;
      items.push(item);
    } else if (hasBaseFields(raw)) {
      unknown.push(raw);
    } else {
      changed = true; // lixo sem os campos básicos: sai
    }
  }
  const queue = { items, unknown };
  // CP-N1.2/CP-N2.3: itens antigos ganham os campos novos uma vez e são
  // regravados — o próximo reenvio usa o MESMO id.
  if (changed) writeQueue(queue);
  return queue;
}

function writeQueue(queue: StoredQueue): void {
  const all = [...queue.items, ...queue.unknown];
  if (all.length === 0) pendingBlendStorage.delete(PENDING_BLEND_STORAGE_KEY);
  else pendingBlendStorage.set(PENDING_BLEND_STORAGE_KEY, JSON.stringify(all));
}

function persistItems(items: PendingLog[], unknown: unknown[] = readQueue().unknown): void {
  writeQueue({ items, unknown });
  notifyPendingBlendListeners();
}

function newLocalId(now: Date, clientRequestId: string): string {
  return `${now.getTime()}-${clientRequestId.slice(0, 8)}`;
}

function createPendingBlendLog(input: CreateBlendLogInput | PendingBlendLog): PendingBlendLog {
  if (hasBaseFields(input)) {
    return withBlendSubmissionFields({ ...input });
  }

  const now = new Date();
  // O id, o dia, a refeição e a hora vêm do fim do blend
  // (createBlendSubmissionIds); só um chamador antigo sem eles cai no "agora".
  const ids = createBlendSubmissionIds(now);
  const completedAt = isIsoInstant(input.completedAt) ? input.completedAt : ids.completedAt;
  const owner = currentOwner();
  return {
    ...input,
    type: 'blend',
    clientRequestId: input.clientRequestId ? input.clientRequestId.toLowerCase() : ids.clientRequestId,
    localDate: input.localDate ?? ids.localDate,
    mealSlot: input.mealSlot ?? ids.mealSlot,
    completedAt,
    loggedAt: completedAt,
    localId: newLocalId(now, ids.clientRequestId),
    queuedAt: now.toISOString(),
    attemptCount: 0,
    ...(owner ? { ownerId: owner } : {}),
  };
}

// ─── CP-N2.2 — "Este blend já foi entregue?" ────────────────────────────────
// O botão "+ Registrar" leva ao Blend enquanto houver blend por avaliar. A
// marca é a hora do fim (completedAt) do último blend entregue:
//   • na fila: gravada no aparelho (vale depois de reabrir e de a fila enviar);
//   • recusado de vez pelo servidor: só em memória. Reaberto o app, a tela do
//     Blend pede a avaliação de novo, e o "+" volta a levar até ela.

const LAST_QUEUED_BLEND_AT_KEY = 'last_queued_blend_completed_at';
let lastRefusedBlendAt = 0;

function readLastQueuedBlendAt(): number {
  const value = Number(pendingBlendStorage.getString(LAST_QUEUED_BLEND_AT_KEY) ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function markBlendQueued(completedAt: string): void {
  const at = new Date(completedAt).getTime();
  // Um reenvio antigo não apaga a marca de um blend mais novo.
  if (at > readLastQueuedBlendAt()) pendingBlendStorage.set(LAST_QUEUED_BLEND_AT_KEY, String(at));
}

/** O servidor recusou este blend de vez: não há mais o que gravar. */
export function markBlendRefused(completedAt: string | undefined): void {
  const at = completedAt === undefined ? NaN : new Date(completedAt).getTime();
  if (at > lastRefusedBlendAt) lastRefusedBlendAt = at;
}

/** O blend iniciado em `startedAtMs` já foi para a fila ou foi recusado? */
export function wasBlendHandedOff(startedAtMs: number): boolean {
  return Math.max(readLastQueuedBlendAt(), lastRefusedBlendAt) >= startedAtMs;
}

/** Só para testes: como se o app tivesse sido reaberto (`true` apaga também o gravado). */
export function resetBlendHandOffForTests(clearStored = true): void {
  lastRefusedBlendAt = 0;
  if (clearStored) pendingBlendStorage.delete(LAST_QUEUED_BLEND_AT_KEY);
}

// ─── Leitura e escrita ───────────────────────────────────────────────────────

/** CP-N2.3 — a fila inteira (todos os tipos conhecidos), na ordem gravada. */
export function getPendingLogs(): PendingLog[] {
  return readQueue().items;
}

/** Só os blends da fila (quem mostra/usa só blend). */
export function getPendingBlends(): PendingBlendLog[] {
  return getPendingLogs().filter((item): item is PendingBlendLog => pendingLogType(item) === 'blend');
}

/** Põe na fila; o MESMO clientRequestId já na fila é substituído (nunca dois). */
function enqueue(item: PendingLog): void {
  const { items, unknown } = readQueue();
  persistItems([...items.filter(current => current.clientRequestId !== item.clientRequestId), item], unknown);
}

export function addPendingBlend(input: CreateBlendLogInput): PendingBlendLog;
export function addPendingBlend(input: PendingBlendLog): PendingBlendLog;
export function addPendingBlend(input: CreateBlendLogInput | PendingBlendLog): PendingBlendLog {
  const pendingBlend = createPendingBlendLog(input);
  enqueue(pendingBlend);
  markBlendQueued(pendingBlend.completedAt);
  return pendingBlend;
}

/**
 * CP-N2.3 — registro rápido sem internet. `body` é o corpo do POST, com o
 * clientRequestId, o dia e a refeição do MOMENTO do registro.
 */
export function addPendingFoodLog(body: CreateFoodLogInput, loggedAt: Date = new Date()): PendingFoodLog {
  const now = new Date();
  const clientRequestId = body.clientRequestId.toLowerCase();
  const owner = currentOwner();
  const item: PendingFoodLog = {
    type: 'food',
    localId: newLocalId(now, clientRequestId),
    queuedAt: now.toISOString(),
    attemptCount: 0,
    clientRequestId,
    localDate: body.localDate,
    mealSlot: body.mealSlot,
    loggedAt: (Number.isFinite(loggedAt.getTime()) ? loggedAt : now).toISOString(),
    body: { ...body, clientRequestId },
    ...(owner ? { ownerId: owner } : {}),
  };
  enqueue(item);
  return item;
}

/** CP-N2.3 — copo de água sem internet (dia do registro, não do envio). */
export function addPendingHydrationLog(body: PendingHydrationBody, loggedAt: Date = new Date()): PendingHydrationLog {
  const now = new Date();
  const clientRequestId = body.clientRequestId.toLowerCase();
  const owner = currentOwner();
  const item: PendingHydrationLog = {
    type: 'hydration',
    localId: newLocalId(now, clientRequestId),
    queuedAt: now.toISOString(),
    attemptCount: 0,
    clientRequestId,
    localDate: body.localDate,
    loggedAt: (Number.isFinite(loggedAt.getTime()) ? loggedAt : now).toISOString(),
    body: { ...body, clientRequestId },
    ...(owner ? { ownerId: owner } : {}),
  };
  enqueue(item);
  return item;
}

// ─── CP-N3.3 — dieta, Meus alimentos e refeição salva ───────────────────────

function baseFields(clientRequestId: string, localDate: LocalDate, loggedAt: Date): PendingLogBase {
  const now = new Date();
  const id = clientRequestId.toLowerCase();
  const owner = currentOwner();
  return {
    localId: newLocalId(now, id),
    queuedAt: now.toISOString(),
    attemptCount: 0,
    clientRequestId: id,
    localDate,
    loggedAt: (Number.isFinite(loggedAt.getTime()) ? loggedAt : now).toISOString(),
    ...(owner ? { ownerId: owner } : {}),
  };
}

export interface PendingDietMealInput {
  mealId: string;
  mealSlot: MealSlot;
  body: PendingDietMealBody;
  preview: PendingDietMealPreview;
}

/**
 * CP-N3.3 (revisão) — o item é da conta logada? (sem conta resolvida: sim,
 * como em getPendingDietMeals). Marcação de outra conta no mesmo aparelho
 * nunca aparece nem substitui a da conta logada.
 */
export function isPendingLogOfCurrentAccount(item: PendingLog): boolean {
  const owner = currentOwner();
  return owner === undefined || isPendingLogOwnedBy(item, owner);
}

/** Itens da fila com a marcação da refeição `mealId` no dia `localDate` (da conta logada). */
export function getPendingDietMeals(localDate: LocalDate, mealId: string): PendingDietMealLog[] {
  const owner = currentOwner();
  return getPendingLogs().filter(
    (item): item is PendingDietMealLog =>
      item.type === 'diet_meal'
      && item.localDate === localDate
      && item.mealId === mealId
      && (owner === undefined || isPendingLogOwnedBy(item, owner)),
  );
}

/**
 * Decisão 1 na fila (M4): põe a marcação e TIRA da fila a anterior da mesma
 * (conta, dia, refeição) — só a última vai ao servidor. Sem lápide nas
 * anteriores: se uma já estiver no ar, chega antes e a nova (clientMarkedAt
 * mais novo) a substitui no servidor; com lápide o envio apagaria a marcação
 * do servidor e criaria de novo (XP/streak à toa). Devolve as que saíram
 * (o Desfazer as põe de volta — G3).
 */
export function upsertPendingDietMeal(
  input: PendingDietMealInput,
  loggedAt: Date = new Date(),
): { item: PendingDietMealLog; replaced: PendingDietMealLog[] } {
  const item: PendingDietMealLog = {
    type: 'diet_meal',
    ...baseFields(input.body.clientRequestId, input.body.localDate, loggedAt),
    mealId: input.mealId,
    mealSlot: input.mealSlot,
    body: { ...input.body, clientRequestId: input.body.clientRequestId.toLowerCase() },
    preview: input.preview,
  };
  const replaced = getPendingDietMeals(item.localDate, item.mealId);
  const replacedIds = new Set(replaced.map(entry => entry.localId));
  const { items, unknown } = readQueue();
  persistItems(
    [...items.filter(current => !replacedIds.has(current.localId) && current.clientRequestId !== item.clientRequestId), item],
    unknown,
  );
  return { item, replaced };
}

/** CP-N3.3 — alimento de Meus alimentos sem internet (corpo do POST com o dia e a refeição do registro). */
export function addPendingUserFoodLog(
  body: UserFoodLogInput,
  preview: PendingLogPreview,
  loggedAt: Date = new Date(),
): PendingUserFoodLog {
  const base = baseFields(body.clientRequestId, body.localDate as LocalDate, loggedAt);
  const item: PendingUserFoodLog = {
    type: 'user_food_log',
    ...base,
    mealSlot: body.mealSlot,
    body: { ...body, clientRequestId: base.clientRequestId },
    preview,
  };
  enqueue(item);
  return item;
}

/** CP-N3.3 — refeição salva sem internet. */
export function addPendingSavedMealLog(
  savedMealId: string,
  body: LogSavedMealInput,
  preview: PendingLogPreview,
  loggedAt: Date = new Date(),
): PendingSavedMealLog {
  const base = baseFields(body.clientRequestId, body.localDate as LocalDate, loggedAt);
  const item: PendingSavedMealLog = {
    type: 'saved_meal_log',
    ...base,
    savedMealId,
    mealSlot: body.mealSlot,
    body: { ...body, clientRequestId: base.clientRequestId },
    preview,
  };
  enqueue(item);
  return item;
}

// ─── CP-N4.2 — check de suplemento ──────────────────────────────────────────

/** Toque no suplemento sem internet (ou atrás de outro que espera — a ordem vale). */
export function addPendingSupplementCheck(
  supplementId: string,
  body: PendingSupplementCheckBody,
  loggedAt: Date = new Date(),
): PendingSupplementCheckLog {
  const base = baseFields(body.clientRequestId, body.localDate, loggedAt);
  const item: PendingSupplementCheckLog = {
    type: 'supplement_check',
    ...base,
    supplementId,
    body: { ...body, clientRequestId: base.clientRequestId },
  };
  enqueue(item);
  return item;
}

/** Toques que esperam do dia `localDate` (da conta logada), na ordem em que foram feitos. */
export function getPendingSupplementChecks(
  items: ReadonlyArray<PendingLog>,
  localDate: LocalDate,
): PendingSupplementCheckLog[] {
  const owner = currentOwner();
  return items
    .filter(
      (item): item is PendingSupplementCheckLog =>
        item.type === 'supplement_check'
        && item.localDate === localDate
        && (owner === undefined || isPendingLogOwnedBy(item, owner)),
    )
    .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
}

/** Re-enfileira um item que saiu (o "Tentar de novo"): tentativas zeradas, mesmo id e dia. */
export function requeuePendingLog(item: PendingLog): void {
  if (pendingLogType(item) === 'blend') {
    addPendingBlend({ ...(item as PendingBlendLog), attemptCount: 0 });
    return;
  }
  enqueue({ ...item, attemptCount: 0 });
}

export function removePendingBlend(localId: string): void {
  const { items, unknown } = readQueue();
  persistItems(items.filter(item => item.localId !== localId), unknown);
}

/** CP-N2.3 — nome genérico. */
export const removePendingLog = removePendingBlend;

/** CP-N2.3 — conta uma tentativa SEM mudar a posição do item na fila. */
export function setPendingLogAttemptCount(localId: string, attemptCount: number): void {
  const { items, unknown } = readQueue();
  persistItems(items.map(item => (item.localId === localId ? { ...item, attemptCount } : item)), unknown);
}

/** Limpa a fila ativa (os itens de tipo desconhecido também). */
export function clearAllPendingBlends(): void {
  pendingBlendStorage.delete(PENDING_BLEND_STORAGE_KEY);
  notifyPendingBlendListeners();
}

// ─── CP-N2.1 — Apagar um item que ainda está na fila ─────────────────────────
// Três peças (valem para os três tipos, pelo clientRequestId):
//   • retenção (hold, só em memória): enquanto o "Desfazer" está na tela, o
//     item fica na fila mas o envio o pula — desfazer não fala com o servidor;
//   • lápide (tombstone, gravada): o clientRequestId apagado. O envio confere
//     antes de mandar e depois de voltar: se a resposta chegou depois do
//     apagar, quem apagou o remove do servidor; nada volta à fila;
//   • remoção pelo clientRequestId.

const PENDING_BLEND_TOMBSTONE_KEY = 'pending_blend_tombstones';
/** Uma lápide só precisa durar enquanto um envio antigo ainda pode chegar. */
const TOMBSTONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface PendingBlendTombstone {
  clientRequestId: string;
  at: number;
}

function readTombstones(now = Date.now()): PendingBlendTombstone[] {
  const serialized = pendingBlendStorage.getString(PENDING_BLEND_TOMBSTONE_KEY);
  if (!serialized) return [];
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingBlendTombstone =>
        !!item
        && typeof item === 'object'
        && typeof (item as PendingBlendTombstone).clientRequestId === 'string'
        && typeof (item as PendingBlendTombstone).at === 'number'
        && now - (item as PendingBlendTombstone).at <= TOMBSTONE_TTL_MS,
    );
  } catch {
    return [];
  }
}

function writeTombstones(items: PendingBlendTombstone[]): void {
  if (items.length === 0) pendingBlendStorage.delete(PENDING_BLEND_TOMBSTONE_KEY);
  else pendingBlendStorage.set(PENDING_BLEND_TOMBSTONE_KEY, JSON.stringify(items));
}

export function isPendingBlendTombstoned(clientRequestId: string): boolean {
  const id = clientRequestId.toLowerCase();
  return readTombstones().some(item => item.clientRequestId === id);
}

/** Tira o item da fila pelo id do envio e grava a lápide. true = estava na fila. */
export function removePendingBlendByClientRequestId(clientRequestId: string): boolean {
  const id = clientRequestId.toLowerCase();
  const { items, unknown } = readQueue();
  const next = items.filter(item => item.clientRequestId !== id);
  writeTombstones([...readTombstones().filter(item => item.clientRequestId !== id), { clientRequestId: id, at: Date.now() }]);
  heldClientRequestIds.delete(id);
  if (next.length === items.length) return false;
  persistItems(next, unknown);
  return true;
}

const heldClientRequestIds = new Set<string>();

/** Segura o envio deste item (janela do "Desfazer"). */
export function holdPendingBlend(clientRequestId: string): void {
  heldClientRequestIds.add(clientRequestId.toLowerCase());
}

/** Solta (Desfazer): o próximo envio da fila manda normalmente. */
export function releasePendingBlend(clientRequestId: string): void {
  heldClientRequestIds.delete(clientRequestId.toLowerCase());
}

export function isPendingBlendHeld(clientRequestId: string): boolean {
  return heldClientRequestIds.has(clientRequestId.toLowerCase());
}

/** O item ainda está na fila agora (não só na cópia que o envio leu)? */
export function isPendingBlendQueued(clientRequestId: string): boolean {
  const id = clientRequestId.toLowerCase();
  return getPendingLogs().some(item => item.clientRequestId === id);
}

// CP-N2.3 — nomes genéricos.
export const isPendingLogTombstoned = isPendingBlendTombstoned;
export const removePendingLogByClientRequestId = removePendingBlendByClientRequestId;
export const holdPendingLog = holdPendingBlend;
export const releasePendingLog = releasePendingBlend;
export const isPendingLogHeld = isPendingBlendHeld;
export const isPendingLogQueued = isPendingBlendQueued;

/** Só para testes. */
export function resetPendingBlendDeletionStateForTests(): void {
  heldClientRequestIds.clear();
  pendingBlendStorage.delete(PENDING_BLEND_TOMBSTONE_KEY);
}

// ─── CP-N0.3a — Fila por conta no logout ─────────────────────────────────────
// No logout a fila vai para uma chave da conta (sem perder nada num logout
// forçado com registros ainda não enviados) e só volta quando a MESMA conta
// entrar de novo. CP-N2.3: cada item vai para a chave do SEU dono (item sem
// dono = da conta que está saindo).

const PENDING_BLEND_STASH_KEY_PREFIX = 'pending_blend_logs:';

function stashKey(userId: string): string {
  return `${PENDING_BLEND_STASH_KEY_PREFIX}${userId}`;
}

function readStashRaw(userId: string): unknown[] {
  const serialized = pendingBlendStorage.getString(stashKey(userId));
  if (!serialized) return [];
  try {
    const parsed: unknown = JSON.parse(serialized);
    return Array.isArray(parsed) ? parsed.filter(hasBaseFields) : [];
  } catch {
    return [];
  }
}

/** Logout: tira a fila atual do caminho da próxima conta e a guarda no nome de cada dono. */
export function stashPendingBlendsForUser(userId: string): void {
  const { items, unknown } = readQueue();
  if (items.length > 0 || unknown.length > 0) {
    const byOwner = new Map<string, unknown[]>();
    for (const item of items) {
      const owner = item.ownerId ?? userId;
      byOwner.set(owner, [...(byOwner.get(owner) ?? []), item]);
    }
    if (unknown.length > 0) byOwner.set(userId, [...(byOwner.get(userId) ?? []), ...unknown]);
    // Grava a cópia ANTES de limpar a fila (falhou a gravação: nada some).
    for (const [owner, ownerItems] of byOwner) {
      pendingBlendStorage.set(stashKey(owner), JSON.stringify([...readStashRaw(owner), ...ownerItems]));
    }
  }
  clearAllPendingBlends();
}

/**
 * Login da conta `userId`: devolve à fila o que ficou guardado no logout dela.
 * CP-N1.2: devolve quantos itens voltaram (o envio sai logo depois do login —
 * useNetworkStatus). Itens antigos ganham id do envio e dia aqui também.
 */
export function restorePendingBlendsForUser(userId: string): number {
  const stashedRaw = readStashRaw(userId);
  pendingBlendStorage.delete(stashKey(userId));
  if (stashedRaw.length === 0) return 0;
  const stashed: PendingLog[] = [];
  const stashedUnknown: unknown[] = [];
  for (const raw of stashedRaw) {
    const item = normalizeItem(raw);
    if (item) stashed.push(item.ownerId ? item : { ...item, ownerId: userId });
    else stashedUnknown.push(raw);
  }
  const { items: current, unknown } = readQueue();
  const currentIds = new Set(current.map(item => item.localId));
  const currentRequestIds = new Set(current.map(item => item.clientRequestId));
  const restored = stashed.filter(
    item => !currentIds.has(item.localId) && !currentRequestIds.has(item.clientRequestId)
  );
  persistItems([...current, ...restored], [...unknown, ...stashedUnknown]);
  return restored.length;
}

/** Exclusão da conta: descarta a fila e o que estava guardado no nome dela. */
export function discardPendingBlendsForUser(userId: string): void {
  // Itens de OUTRA conta (dono diferente) não são desta exclusão: vão para a chave deles.
  const others = getPendingLogs().filter(item => item.ownerId !== undefined && item.ownerId !== userId);
  for (const item of others) {
    const owner = item.ownerId as string;
    pendingBlendStorage.set(stashKey(owner), JSON.stringify([...readStashRaw(owner), item]));
  }
  clearAllPendingBlends();
  pendingBlendStorage.delete(stashKey(userId));
}
