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

import type { PendingBlendLog } from '../../utils/pendingBlends.utils';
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
  pending: PendingBlendLog;
  /** Parte bebida (receita cheia × porção), como o servidor vai gravar. */
  totals: NutrientTotals;
}

export type DiaryRow = DiaryFoodRow | DiaryPendingRow;

export interface DiaryMealGroup {
  mealSlot: MealSlot;
  rows: DiaryRow[];
}

function pendingTotals(pending: PendingBlendLog): NutrientTotals {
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
  pendingBlends: ReadonlyArray<PendingBlendLog>,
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
      sortKey: pending.completedAt,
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
  return source === 'manual' || source === 'blend';
}
