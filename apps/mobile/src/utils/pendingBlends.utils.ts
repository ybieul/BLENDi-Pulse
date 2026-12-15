import {
  MEAL_SLOTS,
  isLocalDate,
  localHour,
  mealSlotForLocalHour,
  todayLocalDate,
  type CreateBlendLogInput,
  type LocalDate,
  type MealSlot,
} from '@blendi/shared';

import { createAppStorage } from '../config/storage';
import { generateClientRequestId, isClientRequestId } from './clientRequestId.utils';

const PENDING_BLEND_STORAGE_ID = 'blendi-pulse';
const PENDING_BLEND_STORAGE_KEY = 'pending_blend_logs';

const pendingBlendStorage = createAppStorage(PENDING_BLEND_STORAGE_ID);

export interface PendingBlendLog extends CreateBlendLogInput {
  localId: string;
  queuedAt: string;
  attemptCount: number;
  /**
   * CP-N1.2 — id do envio (UUID v4): o mesmo em todo reenvio, para o servidor
   * não duplicar o blend nem repetir XP/streak/missões.
   */
  clientRequestId: string;
  /** CP-N1.2 — dia do blend no fuso do aparelho, quando ele terminou. */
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

/** CP-N1.2a — o que o fim do blend fixa: id do envio, dia, refeição e (CP-N1.4b) a hora. */
export interface BlendSubmissionIds {
  clientRequestId: string;
  localDate: LocalDate;
  mealSlot: MealSlot;
  completedAt: string;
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
 * Item gravado por um build anterior (sem id do envio, dia, refeição e/ou
 * hora do fim): ganha o que falta — dia, refeição e hora (CP-N1.4b) a partir
 * de queuedAt no fuso do aparelho. Devolve o mesmo objeto se não faltava
 * nada. fromFavoriteId não tem de onde ser recuperado: item antigo segue sem.
 */
function withSubmissionFields(item: PendingBlendLog): PendingBlendLog {
  const hasId = isClientRequestId(item.clientRequestId);
  const hasDate = isLocalDate(item.localDate);
  const hasMealSlot = isMealSlot(item.mealSlot);
  const hasCompletedAt = isIsoInstant(item.completedAt);
  if (hasId && hasDate && hasMealSlot && hasCompletedAt) return item;
  const queuedMoment = deviceLocalMoment(new Date(item.queuedAt));
  return {
    ...item,
    clientRequestId: hasId ? item.clientRequestId.toLowerCase() : generateClientRequestId(),
    localDate: hasDate ? item.localDate : queuedMoment.localDate,
    mealSlot: hasMealSlot ? item.mealSlot : queuedMoment.mealSlot,
    completedAt: hasCompletedAt ? item.completedAt : queuedMoment.completedAt,
  };
}

/** Completa os itens antigos; `changed` diz se algum precisou (para regravar uma vez). */
function upgradeLegacyItems(items: PendingBlendLog[]): { items: PendingBlendLog[]; changed: boolean } {
  let changed = false;
  const upgraded = items.map(item => {
    const next = withSubmissionFields(item);
    if (next !== item) changed = true;
    return next;
  });
  return { items: upgraded, changed };
}

function isPendingBlendLog(value: unknown): value is PendingBlendLog {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<PendingBlendLog>;

  return (
    typeof candidate.localId === 'string' &&
    typeof candidate.queuedAt === 'string' &&
    typeof candidate.attemptCount === 'number'
  );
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

function notifyPendingBlendListeners(): void {
  pendingBlendListeners.forEach(listener => {
    try {
      listener();
    } catch {
      // Um ouvinte com erro não impede os outros nem a gravação.
    }
  });
}

function persistPendingBlends(blends: PendingBlendLog[]): void {
  if (blends.length === 0) {
    pendingBlendStorage.delete(PENDING_BLEND_STORAGE_KEY);
  } else {
    pendingBlendStorage.set(PENDING_BLEND_STORAGE_KEY, JSON.stringify(blends));
  }
  notifyPendingBlendListeners();
}

function createPendingBlendLog(input: CreateBlendLogInput | PendingBlendLog): PendingBlendLog {
  if (isPendingBlendLog(input)) {
    return withSubmissionFields({ ...input });
  }

  const now = new Date();
  // O id, o dia, a refeição e a hora vêm do fim do blend
  // (createBlendSubmissionIds); só um chamador antigo sem eles cai no "agora".
  const ids = createBlendSubmissionIds(now);
  return {
    ...input,
    clientRequestId: input.clientRequestId ? input.clientRequestId.toLowerCase() : ids.clientRequestId,
    localDate: input.localDate ?? ids.localDate,
    mealSlot: input.mealSlot ?? ids.mealSlot,
    completedAt: isIsoInstant(input.completedAt) ? input.completedAt : ids.completedAt,
    localId: `${now.getTime()}-${ids.clientRequestId.slice(0, 8)}`,
    queuedAt: now.toISOString(),
    attemptCount: 0,
  };
}

// ─── CP-N2.2 — "Este blend já foi entregue?" ────────────────────────────────
// O botão "+ Registrar" leva ao Blend enquanto houver blend por avaliar. Até o
// CP-N2.2a, uma gravação online que falhava punha o blend na fila mas deixava
// o timer da store ligado (tela sem botões); hoje a tela encerra o blend, e a
// marca segue para o estado gravado por builds anteriores e para a tela do
// Blend não pedir de novo a avaliação de um blend já entregue (o que
// duplicaria o registro). A marca é a hora do fim (completedAt) do último
// blend entregue:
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

export function getPendingBlends(): PendingBlendLog[] {
  const serializedPendingBlends = pendingBlendStorage.getString(PENDING_BLEND_STORAGE_KEY);

  if (!serializedPendingBlends) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(serializedPendingBlends);

    if (!Array.isArray(parsed)) {
      return [];
    }

    // CP-N1.2: itens de antes ganham id do envio e dia uma vez, e são
    // regravados — o próximo reenvio usa o MESMO id.
    const { items, changed } = upgradeLegacyItems(parsed.filter(isPendingBlendLog));
    if (changed) persistPendingBlends(items);
    return items;
  } catch {
    return [];
  }
}

export function addPendingBlend(input: CreateBlendLogInput): PendingBlendLog;
export function addPendingBlend(input: PendingBlendLog): PendingBlendLog;
export function addPendingBlend(
  input: CreateBlendLogInput | PendingBlendLog
): PendingBlendLog {
  const pendingBlend = createPendingBlendLog(input);
  const currentPendingBlends = getPendingBlends();

  persistPendingBlends([...currentPendingBlends, pendingBlend]);
  markBlendQueued(pendingBlend.completedAt);

  return pendingBlend;
}

export function removePendingBlend(localId: string): void {
  const nextPendingBlends = getPendingBlends().filter((item) => item.localId !== localId);

  persistPendingBlends(nextPendingBlends);
}

export function clearAllPendingBlends(): void {
  pendingBlendStorage.delete(PENDING_BLEND_STORAGE_KEY);
  notifyPendingBlendListeners();
}

// ─── CP-N2.1 — Apagar um blend que ainda está na fila ────────────────────────
// Achado: o envio da fila (reconnectSync) percorre uma CÓPIA lida no início;
// um item apagado no meio do envio seria mandado mesmo assim, e uma falha
// devolvia o item à fila — o blend "voltava" depois de apagado.
//
// Três peças:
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

/** Tira o blend da fila pelo id do envio e grava a lápide. true = estava na fila. */
export function removePendingBlendByClientRequestId(clientRequestId: string): boolean {
  const id = clientRequestId.toLowerCase();
  const current = getPendingBlends();
  const next = current.filter(item => item.clientRequestId !== id);
  writeTombstones([...readTombstones().filter(item => item.clientRequestId !== id), { clientRequestId: id, at: Date.now() }]);
  heldClientRequestIds.delete(id);
  if (next.length === current.length) return false;
  persistPendingBlends(next);
  return true;
}

const heldClientRequestIds = new Set<string>();

/** Segura o envio deste blend (janela do "Desfazer"). */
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
  return getPendingBlends().some(item => item.clientRequestId === id);
}

/** Só para testes. */
export function resetPendingBlendDeletionStateForTests(): void {
  heldClientRequestIds.clear();
  pendingBlendStorage.delete(PENDING_BLEND_TOMBSTONE_KEY);
}

// ─── CP-N0.3a — Fila por conta no logout ─────────────────────────────────────
// A fila não guarda de quem é cada blend: depois de um logout, a conta
// seguinte enviaria os blends offline da anterior em seu próprio nome. No
// logout a fila vai para uma chave da conta (sem perder nada num logout
// forçado com blends ainda não enviados) e só volta quando a MESMA conta
// entrar de novo.

const PENDING_BLEND_STASH_KEY_PREFIX = 'pending_blend_logs:';

function stashKey(userId: string): string {
  return `${PENDING_BLEND_STASH_KEY_PREFIX}${userId}`;
}

function readStash(userId: string): PendingBlendLog[] {
  const serialized = pendingBlendStorage.getString(stashKey(userId));
  if (!serialized) return [];
  try {
    const parsed: unknown = JSON.parse(serialized);
    return Array.isArray(parsed) ? parsed.filter(isPendingBlendLog) : [];
  } catch {
    return [];
  }
}

/** Logout: tira a fila atual do caminho da próxima conta e a guarda no nome de `userId`. */
export function stashPendingBlendsForUser(userId: string): void {
  const pending = getPendingBlends();
  clearAllPendingBlends();
  if (pending.length === 0) return;
  pendingBlendStorage.set(stashKey(userId), JSON.stringify([...readStash(userId), ...pending]));
}

/**
 * Login da conta `userId`: devolve à fila o que ficou guardado no logout dela.
 * CP-N1.2: devolve quantos itens voltaram (o envio sai logo depois do login —
 * useNetworkStatus). Itens antigos ganham id do envio e dia aqui também.
 */
export function restorePendingBlendsForUser(userId: string): number {
  const stashed = upgradeLegacyItems(readStash(userId)).items;
  pendingBlendStorage.delete(stashKey(userId));
  if (stashed.length === 0) return 0;
  const current = getPendingBlends();
  const currentIds = new Set(current.map(item => item.localId));
  const currentRequestIds = new Set(current.map(item => item.clientRequestId));
  const restored = stashed.filter(
    item => !currentIds.has(item.localId) && !currentRequestIds.has(item.clientRequestId)
  );
  persistPendingBlends([...current, ...restored]);
  return restored.length;
}

/** Exclusão da conta: descarta a fila e o que estava guardado no nome dela. */
export function discardPendingBlendsForUser(userId: string): void {
  clearAllPendingBlends();
  pendingBlendStorage.delete(stashKey(userId));
}
