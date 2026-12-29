// CP-N2.1 — Regras puras do Dia do Diário (sem React), testadas à parte.

import {
  DATE_RULES,
  MEAL_SLOTS,
  PROGRESS_PERIODS,
  addDays,
  constancySpan,
  diffDays,
  oldestFreeReadableDay,
  oldestWritableDate,
  progressPeriodSpan,
  roundNutrient,
  type FoodLogResponse,
  type HydrationLogEntry,
  type LocalDate,
  type MealSlot,
  type NutrientTotals,
  type NutritionDayResponse,
} from '@blendi/shared';

import { assertNever } from '../../utils/assertNever';
import {
  isPendingLogOfCurrentAccount,
  pendingLogType,
  type PendingBlendLog,
  type PendingHydrationLog,
  type PendingLog,
  type PendingMealLog,
  isPendingMealLog,
} from '../../utils/pendingBlends.utils';
import { diaryItemKey } from './diaryUndo';

// ─── Datas ───────────────────────────────────────────────────────────────────

/** O dia mais antigo em que se ESCREVE (copiar para, editar): hoje − janela de registro retroativo (DATE_RULES). */
export function oldestNavigableDate(today: LocalDate): LocalDate {
  return addDays(today, -DATE_RULES.backdateMaxDays);
}

/**
 * CP-N4.1 — O dia mais antigo que o Diário ABRE. Grátis: o limite do plano.
 * Pro: até onde o Progresso mostra um dia tocável (os mais antigos que a
 * janela de escrita abrem só para consulta).
 */
export function oldestReadableDate(today: LocalDate, isPro: boolean): LocalDate {
  if (!isPro) return oldestFreeReadableDay(today);
  return PROGRESS_PERIODS.map(period => progressPeriodSpan(period, today).from).reduce(
    (oldest, from) => (from < oldest ? from : oldest),
    constancySpan(today).from,
  );
}

/** CP-N4.1 — Fora da janela de escrita: o dia abre só para consulta. */
export function isReadOnlyDate(date: LocalDate, today: LocalDate): boolean {
  return date < oldestWritableDate(today);
}

/** Prende `date` entre `oldest` (padrão: a janela de escrita) e hoje (futuro não se navega). */
export function clampDiaryDate(date: LocalDate, today: LocalDate, oldest = oldestNavigableDate(today)): LocalDate {
  if (date > today) return today;
  return date < oldest ? oldest : date;
}

export type DiaryDateTitle = 'today' | 'yesterday' | 'date';

/** "Hoje", "Ontem" (dia de calendário anterior) ou a data por extenso. */
export function diaryDateTitle(date: LocalDate, today: LocalDate): DiaryDateTitle {
  if (date === today) return 'today';
  if (date === addDays(today, -1)) return 'yesterday';
  return 'date';
}

export function canGoToPreviousDay(date: LocalDate, today: LocalDate, oldest = oldestNavigableDate(today)): boolean {
  return diffDays(oldest, date) > 0;
}

export function canGoToNextDay(date: LocalDate, today: LocalDate): boolean {
  return date < today;
}

// ─── Linhas do dia ───────────────────────────────────────────────────────────

export interface DiaryFoodRow {
  kind: 'food';
  key: string;
  log: FoodLogResponse;
  /**
   * CP-N3.3 (revisão) — marcação do servidor que uma marcação da fila vai
   * substituir: aparece esmaecida, com selo (o resumo ainda a conta até o
   * envio — sem o selo pareceria incoerente).
   */
  superseded?: boolean;
}

export interface DiaryPendingRow {
  kind: 'pending';
  key: string;
  /**
   * CP-N2.3 — blend ou registro rápido da fila. CP-N3.3 — também marcação da
   * dieta, Meus alimentos e refeição salva (valores do preview, calculados no
   * aparelho pelo shared).
   */
  pending: PendingMealLog;
  /** Blend: parte bebida (receita cheia × porção); registro rápido: soma dos itens — como o servidor vai gravar. */
  totals: NutrientTotals;
}

export type DiaryRow = DiaryFoodRow | DiaryPendingRow;

export interface DiaryMealGroup {
  mealSlot: MealSlot;
  rows: DiaryRow[];
}

function blendTotals(pending: PendingBlendLog): NutrientTotals {
  const fraction = pending.portionFraction ?? 1;
  return {
    calories: roundNutrient(pending.calories * fraction),
    protein: roundNutrient(pending.protein * fraction),
    carbs: roundNutrient(pending.carbs * fraction),
    fat: roundNutrient(pending.fat * fraction),
  };
}

/** Valores de um item da fila como o servidor vai gravar (nunca somam nos anéis). */
export function pendingTotals(pending: PendingMealLog): NutrientTotals {
  const type = pendingLogType(pending);
  switch (type) {
    case 'food': {
      const food = pending as Extract<PendingMealLog, { type: 'food' }>;
      const sum = (field: keyof NutrientTotals) =>
        roundNutrient(food.body.items.reduce((total, item) => total + roundNutrient(item[field]), 0));
      return { calories: sum('calories'), protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat') };
    }
    case 'diet_meal':
    case 'user_food_log':
    case 'saved_meal_log':
      // CP-N3.3 — calculado no momento do registro pela conta do shared (preview).
      return (pending as Extract<PendingMealLog, { preview: unknown }>).preview.totals;
    case 'blend':
      return blendTotals(pending as PendingBlendLog);
    case 'hydration':
    case 'supplement_check':
      // Água e suplemento não são linha de refeição (o tipo PendingMealLog já os exclui).
      return { calories: 0, protein: 0, carbs: 0, fat: 0 };
    default:
      return assertNever(type, 'tipo da fila');
  }
}

/** Hora que ordena a linha do pendente na refeição (a do registro). */
function pendingSortKey(pending: PendingMealLog): string {
  return pending.type === undefined || pending.type === 'blend'
    ? pending.completedAt
    : (pending.loggedAt ?? pending.queuedAt);
}

/**
 * CP-N3.3 (M4) — uma marcação por refeição por dia: das marcações da fila do
 * mesmo (dia, refeição) só a ÚLTIMA aparece, e ela esconde a marcação do
 * servidor daquela refeição (é o que vai valer quando chegar).
 */
function latestPendingDietMeals(pending: ReadonlyArray<PendingLog>, localDate: LocalDate): Map<string, PendingLog> {
  const latest = new Map<string, PendingLog>();
  for (const item of pending) {
    if (item.type !== 'diet_meal' || item.localDate !== localDate || !isPendingLogOfCurrentAccount(item)) continue;
    const current = latest.get(item.mealId);
    if (!current || current.queuedAt.localeCompare(item.queuedAt) <= 0) latest.set(item.mealId, item);
  }
  return latest;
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
  const pendingMarks = latestPendingDietMeals(pendingBlends, localDate);

  for (const log of logs) {
    const key = diaryItemKey({ kind: 'food', id: log.id, localDate });
    if (hidden.has(key)) continue;
    // CP-N3.3 (M4): a marcação que espera na fila vai substituir esta.
    const superseded = log.source === 'diet_plan' && !!log.dietMealId && pendingMarks.has(log.dietMealId);
    // CP-N4.5 — pela hora que vale (o servidor manda loggedAt; resposta antiga: createdAt).
    rows.push({ kind: 'food', key, log, mealSlot: log.mealSlot, sortKey: log.loggedAt ?? log.createdAt, ...(superseded ? { superseded } : {}) });
  }

  const seenPending = new Set<string>();
  for (const pending of pendingBlends) {
    // CP-N2.3: água pendente aparece na lista de água (pendingWaterEntries).
    // CP-N4.2: o check de suplemento, no Meu stack.
    if (!isPendingMealLog(pending)) continue;
    if (pending.localDate !== localDate) continue;
    if (pending.type === 'diet_meal' && pendingMarks.get(pending.mealId) !== pending) continue;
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
      sortKey: pendingSortKey(pending),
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

/**
 * CP-N3.3 (T1, M14) — Registro que se apaga pelo deslizar do Diário: os
 * editáveis e os de Meus alimentos e refeição salva (o PATCH recusa esses,
 * o DELETE aceita). A marcação da dieta (diet_plan) NÃO: o toque abre a
 * folha da marcação, que tem "Desmarcar".
 */
export function isDeletableSource(source: FoodLogResponse['source']): boolean {
  return isEditableSource(source) || source === 'user_food' || source === 'saved_meal';
}

/** CP-N2.3 — o dia tem algum registro de comida (blend, manual, cópia…) do servidor ou da fila? */
export function dayHasFood(logs: ReadonlyArray<FoodLogResponse>, pending: ReadonlyArray<PendingLog>, localDate: LocalDate): boolean {
  return logs.length > 0 || pending.some(item => isPendingMealLog(item) && item.localDate === localDate);
}

/** CP-N2.3 — registros copiáveis de um dia (o servidor copia só eaten e deviated). */
export function copyableLogs(logs: ReadonlyArray<FoodLogResponse>): FoodLogResponse[] {
  return logs.filter(log => log.status === 'eaten' || log.status === 'deviated');
}
