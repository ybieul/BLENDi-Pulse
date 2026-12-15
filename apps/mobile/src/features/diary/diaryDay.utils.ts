// CP-N2.1 — Regras puras do Dia do Diário (sem React), testadas à parte.

import {
  DATE_RULES,
  MEAL_SLOTS,
  addDays,
  diffDays,
  roundNutrient,
  type FoodLogResponse,
  type HydrationLogEntry,
  type LocalDate,
  type MealSlot,
  type NutrientTotals,
  type NutritionDayResponse,
} from '@blendi/shared';

import {
  pendingLogType,
  type PendingBlendLog,
  type PendingFoodLog,
  type PendingHydrationLog,
  type PendingLog,
} from '../../utils/pendingBlends.utils';
import { diaryItemKey } from './diaryUndo';

// ─── Datas ───────────────────────────────────────────────────────────────────

/** O dia mais antigo navegável: hoje − janela de registro retroativo (DATE_RULES). */
export function oldestNavigableDate(today: LocalDate): LocalDate {
  return addDays(today, -DATE_RULES.backdateMaxDays);
}

/** Prende `date` entre hoje − janela e hoje (futuro não se navega). */
export function clampDiaryDate(date: LocalDate, today: LocalDate): LocalDate {
  if (date > today) return today;
  const oldest = oldestNavigableDate(today);
  return date < oldest ? oldest : date;
}

export type DiaryDateTitle = 'today' | 'yesterday' | 'date';

/** "Hoje", "Ontem" (dia de calendário anterior) ou a data por extenso. */
export function diaryDateTitle(date: LocalDate, today: LocalDate): DiaryDateTitle {
  if (date === today) return 'today';
  if (date === addDays(today, -1)) return 'yesterday';
  return 'date';
}

export function canGoToPreviousDay(date: LocalDate, today: LocalDate): boolean {
  return diffDays(oldestNavigableDate(today), date) > 0;
}

export function canGoToNextDay(date: LocalDate, today: LocalDate): boolean {
  return date < today;
}

// ─── Linhas do dia ───────────────────────────────────────────────────────────

export interface DiaryFoodRow {
  kind: 'food';
  key: string;
  log: FoodLogResponse;
}

export interface DiaryPendingRow {
  kind: 'pending';
  key: string;
  /** CP-N2.3 — blend ou registro rápido da fila. */
  pending: PendingBlendLog | PendingFoodLog;
  /** Blend: parte bebida (receita cheia × porção); registro rápido: soma dos itens — como o servidor vai gravar. */
  totals: NutrientTotals;
}

export type DiaryRow = DiaryFoodRow | DiaryPendingRow;

export interface DiaryMealGroup {
  mealSlot: MealSlot;
  rows: DiaryRow[];
}

function pendingTotals(pending: PendingBlendLog | PendingFoodLog): NutrientTotals {
  if (pending.type === 'food') {
    const sum = (field: keyof NutrientTotals) =>
      roundNutrient(pending.body.items.reduce((total, item) => total + roundNutrient(item[field]), 0));
    return { calories: sum('calories'), protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat') };
  }
  const fraction = pending.portionFraction ?? 1;
  return {
    calories: roundNutrient(pending.calories * fraction),
    protein: roundNutrient(pending.protein * fraction),
    carbs: roundNutrient(pending.carbs * fraction),
    fat: roundNutrient(pending.fat * fraction),
  };
}

/**
 * Refeições na ordem de MEAL_SLOTS (todas, mesmo vazias: o título aparece).
 * Blends da fila do MESMO dia entram com selo "Aguardando envio"; o que já
 * chegou ao servidor (mesmo clientRequestId) aparece uma vez só. Itens
 * escondidos (apagando, janela do Desfazer) saem.
 */
export function buildMealGroups(
  logs: ReadonlyArray<FoodLogResponse>,
  pendingBlends: ReadonlyArray<PendingLog>,
  localDate: LocalDate,
  hidden: ReadonlySet<string>,
): DiaryMealGroup[] {
  const serverRequestIds = new Set(logs.map(log => log.clientRequestId.toLowerCase()));
  const rows: Array<DiaryRow & { mealSlot: MealSlot; sortKey: string }> = [];

  for (const log of logs) {
    const key = diaryItemKey({ kind: 'food', id: log.id, localDate });
    if (hidden.has(key)) continue;
    rows.push({ kind: 'food', key, log, mealSlot: log.mealSlot, sortKey: log.createdAt });
  }

  const seenPending = new Set<string>();
  for (const pending of pendingBlends) {
    // CP-N2.3: água pendente aparece na lista de água (pendingWaterEntries).
    if (pending.type === 'hydration') continue;
    if (pending.localDate !== localDate) continue;
    const requestId = pending.clientRequestId.toLowerCase();
    if (serverRequestIds.has(requestId) || seenPending.has(requestId)) continue;
    seenPending.add(requestId);
    const key = diaryItemKey({ kind: 'queue', clientRequestId: requestId, localDate });
    if (hidden.has(key)) continue;
    rows.push({
      kind: 'pending',
      key,
      pending,
      totals: pendingTotals(pending),
      mealSlot: pending.mealSlot,
      sortKey: pending.type === 'food' ? pending.loggedAt ?? pending.queuedAt : pending.completedAt,
    });
  }

  return MEAL_SLOTS.map(mealSlot => ({
    mealSlot,
    rows: rows
      .filter(row => row.mealSlot === mealSlot)
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .map(({ mealSlot: _slot, sortKey: _sort, ...row }) => row),
  }));
}

// ─── CP-N2.3 — água da fila ──────────────────────────────────────────────────

/**
 * Copos da fila no dia `localDate` com "Aguardando envio", sem os que o
 * servidor já tem (mesmo clientRequestId em hydration.entries) e sem os
 * escondidos (Desfazer). NÃO entram no total (decisão 2).
 */
export function pendingWaterEntries(
  pending: ReadonlyArray<PendingLog>,
  serverEntries: ReadonlyArray<HydrationLogEntry> | undefined,
  localDate: LocalDate,
  hidden: ReadonlySet<string>,
): PendingHydrationLog[] {
  const serverIds = new Set((serverEntries ?? []).map(entry => entry.clientRequestId?.toLowerCase()).filter(Boolean));
  const seen = new Set<string>();
  const result: PendingHydrationLog[] = [];
  for (const item of pending) {
    if (pendingLogType(item) !== 'hydration' || item.localDate !== localDate) continue;
    const id = item.clientRequestId.toLowerCase();
    if (serverIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    if (hidden.has(diaryItemKey({ kind: 'queue', clientRequestId: id, localDate }))) continue;
    result.push(item as PendingHydrationLog);
  }
  return result.sort((a, b) => (a.loggedAt ?? a.queuedAt).localeCompare(b.loggedAt ?? b.queuedAt));
}

// ─── Somas (tirando o que está sendo apagado) ────────────────────────────────

/** Totais do servidor menos os registros escondidos (a soma acompanha o apagar). */
export function visibleTotals(day: NutritionDayResponse, hidden: ReadonlySet<string>): NutrientTotals {
  let { calories, protein, carbs, fat } = day.totals;
  for (const log of day.logs) {
    if (!hidden.has(diaryItemKey({ kind: 'food', id: log.id, localDate: day.localDate }))) continue;
    if (log.status === 'skipped') continue;
    calories -= log.totals.calories;
    protein -= log.totals.protein;
    carbs -= log.totals.carbs;
    fat -= log.totals.fat;
  }
  return {
    calories: Math.max(0, roundNutrient(calories)),
    protein: Math.max(0, roundNutrient(protein)),
    carbs: Math.max(0, roundNutrient(carbs)),
    fat: Math.max(0, roundNutrient(fat)),
  };
}

export function visibleWaterEntries(
  entries: ReadonlyArray<HydrationLogEntry> | undefined,
  localDate: LocalDate,
  hidden: ReadonlySet<string>,
): HydrationLogEntry[] {
  return (entries ?? []).filter(entry => !hidden.has(diaryItemKey({ kind: 'water', id: entry.id, localDate })));
}

/** Água do dia menos os copos escondidos. */
export function visibleWaterTotal(day: NutritionDayResponse, hidden: ReadonlySet<string>): number {
  const removed = (day.hydration.entries ?? [])
    .filter(entry => hidden.has(diaryItemKey({ kind: 'water', id: entry.id, localDate: day.localDate })))
    .reduce((sum, entry) => sum + entry.amountMl, 0);
  return Math.max(0, day.hydration.totalMl - removed);
}

/** Progresso 0..1 de uma meta; meta 0 (ou inválida) nunca conta como batida. */
export function targetProgress(value: number, target: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(target) || target <= 0) return 0;
  return Math.max(0, Math.min(1, value / target));
}

/** Registro que a tela deixa editar/apagar (o servidor só aceita estes). */
export function isEditableSource(source: FoodLogResponse['source']): boolean {
  // CP-N2.3: a cópia edita e apaga como o manual (a API aceita).
  return source === 'manual' || source === 'blend' || source === 'copy';
}

/** CP-N2.3 — o dia tem algum registro de comida (blend, manual, cópia…) do servidor ou da fila? */
export function dayHasFood(logs: ReadonlyArray<FoodLogResponse>, pending: ReadonlyArray<PendingLog>, localDate: LocalDate): boolean {
  return logs.length > 0 || pending.some(item => pendingLogType(item) !== 'hydration' && item.localDate === localDate);
}

/** CP-N2.3 — registros copiáveis de um dia (o servidor copia só eaten e deviated). */
export function copyableLogs(logs: ReadonlyArray<FoodLogResponse>): FoodLogResponse[] {
  return logs.filter(log => log.status === 'eaten' || log.status === 'deviated');
}
