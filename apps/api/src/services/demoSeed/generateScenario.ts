// apps/api/src/services/demoSeed/generateScenario.ts
// CP-N4.0 — FUNÇÃO PURA do cenário de demonstração: (semente, hoje, fuso,
// agora) → os dias do período com as ações de cada um, em ordem de hora.
// Nada de banco, relógio ou Math.random: o mesmo pedido gera sempre a mesma
// lista (decisão 2). Quem grava é applyScenario.ts, pelos serviços reais.
//
// Regras:
// • Período: DEMO_PERIOD_DAYS dias até HOJE (inclusive), no fuso da conta.
// • Nenhuma ação fora do período nem no futuro: as de hoje só até `now`.
// • Aleatório só por um gerador com semente (mulberry32 sobre um hash da
//   semente + o dia relativo a hoje), um por dia — mudar um dia não mexe nos
//   outros.
// • clientRequestId de cada ação: UUID derivado da semente, do dia e da
//   posição (estável entre execuções; o reenvio cai na idempotência real).

import { createHash } from 'node:crypto';

import {
  addDays,
  diffDays,
  localDateWeekday,
  mealSlotForLocalHour,
  startOfLocalDayUtc,
  wallMinutesFromLocalDate,
  type LocalDate,
} from '@blendi/shared';

import { WEEKLY_REPORT_LOCAL_MONDAY_HOUR, WEEKLY_REPORT_LOCAL_MONDAY_WEEKDAY } from '../../jobs/weeklyReportSchedule';
import {
  DEMO_BELOW_FLOOR_MARKS,
  DEMO_BLENDS,
  DEMO_BLEND_PORTION_WEIGHTS,
  DEMO_BLEND_TIMES,
  DEMO_CONFIG_CHANGE_TIME,
  DEMO_DAY_CATEGORIES,
  DEMO_DEVIATIONS,
  DEMO_DIET_VERSIONS,
  DEMO_EXTRA_LOG_SHARES,
  DEMO_MARK_SHARES,
  DEMO_OPTION_B_SHARE,
  DEMO_OVER_TARGET_LOG,
  DEMO_PARTIAL_PORTION_WEIGHTS,
  DEMO_PERIOD_DAYS,
  DEMO_QUICK_LOGS,
  DEMO_SAVED_MEAL,
  DEMO_SCENARIO_SEED,
  DEMO_SUPPLEMENTS,
  DEMO_TIMING,
  DEMO_TRAINING_WEEKDAYS,
  DEMO_USER_FOOD_LOGS,
  DEMO_WATER,
  DEMO_WEEKEND_WEEKDAYS,
  type DemoDietMeal,
  type DemoFoodKey,
  type DemoItem,
  type DemoMealKey,
  type DemoOptionLabel,
  type DemoSupplementKey,
} from './scenario';

export type DemoDayCategory = 'normal' | 'empty' | 'weak' | 'belowFloor' | 'overTarget';
export type DemoPortion = 0.25 | 0.5 | 0.75 | 1;

interface EventBase {
  /** Instante da ação (o `now` dos serviços). */
  at: Date;
  localDate: LocalDate;
  clientRequestId: string;
}

export type DemoEvent = EventBase &
  (
    | { type: 'setup' }
    | { type: 'dietVersion'; versionIndex: number }
    | { type: 'stack'; supplements: DemoSupplementKey[] }
    | {
        type: 'mark';
        meal: DemoMealKey;
        status: 'eaten' | 'skipped' | 'deviated';
        option?: DemoOptionLabel;
        portionFraction?: DemoPortion;
        items?: readonly DemoItem[];
      }
    | { type: 'quickLog'; mealSlot: string; items: readonly DemoItem[] }
    | { type: 'savedMealLog'; mealSlot: string }
    | { type: 'userFoodLog'; food: DemoFoodKey; quantity: number; unit: string; mealSlot: string }
    | { type: 'blend'; blendIndex: number; portionFraction: DemoPortion; mealSlot: string }
    | { type: 'water'; amountMl: number }
    | { type: 'supplement'; supplement: DemoSupplementKey }
    | { type: 'weeklyReport'; weekStartDate: LocalDate; weekEndDate: LocalDate }
  );

export type DemoEventType = DemoEvent['type'];

export interface DemoDay {
  localDate: LocalDate;
  /** 0 = hoje. */
  daysAgo: number;
  category: DemoDayCategory;
  training: boolean;
  /** Índice em DEMO_DIET_VERSIONS da versão que vale no dia. */
  dietVersion: number;
  events: DemoEvent[];
}

export interface DemoScenario {
  from: LocalDate;
  to: LocalDate;
  days: DemoDay[];
}

export interface GenerateScenarioInput {
  today: LocalDate;
  timeZone: string;
  /** Agora: as ações de hoje depois dele ficam de fora. */
  now: Date;
  seed?: string;
  /**
   * CP-N4.5 — dias do período (padrão DEMO_PERIOD_DAYS, o do seed). Os testes
   * de ponta a ponta usam um período curto: a dieta do 1º dia é a versão que
   * vale nele (a configuração grava a 1ª versão e, se o período começa
   * depois da troca, já a versão seguinte, no mesmo minuto).
   */
  periodDays?: number;
}

// ─── Aleatório com semente ───────────────────────────────────────────────────

function hash32(text: string): number {
  return createHash('sha256').update(text).digest().readUInt32BE(0);
}

/** mulberry32: [0, 1) determinístico. */
export function seededRandom(seed: string): () => number {
  let state = hash32(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** UUID (v4 no formato) derivado de um texto: estável entre execuções. */
export function deterministicUuid(text: string): string {
  const hex = createHash('sha256').update(text).digest('hex');
  const variant = ((parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function pickWeighted<T>(random: () => number, options: ReadonlyArray<{ weight: number } & T>): T {
  const sum = options.reduce((acc, option) => acc + option.weight, 0);
  let roll = random() * sum;
  for (const option of options) {
    roll -= option.weight;
    if (roll < 0) return option;
  }
  return options[options.length - 1] as T;
}

function shuffled<T>(random: () => number, values: readonly T[]): T[] {
  const list = [...values];
  for (let index = list.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [list[index], list[swap]] = [list[swap] as T, list[index] as T];
  }
  return list;
}

// ─── Horários ────────────────────────────────────────────────────────────────

const MINUTES_PER_HOUR = 60;
const MS_PER_MINUTE = 60_000;

export function clockMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours ?? 0) * MINUTES_PER_HOUR + (minutes ?? 0);
}

/** Instante de `minutes` minutos de relógio de parede depois de 00:00 do dia, no fuso. */
export function localInstant(date: LocalDate, minutes: number, timeZone: string): Date {
  const start = startOfLocalDayUtc(date, timeZone).getTime();
  let candidate = start + minutes * MS_PER_MINUTE;
  // Dia com troca de horário: corrige pela hora escrita.
  const drift = minutes - wallMinutesFromLocalDate(date, new Date(candidate), timeZone);
  if (drift !== 0) candidate += drift * MS_PER_MINUTE;
  return new Date(candidate);
}

// ─── Geração ─────────────────────────────────────────────────────────────────

/** Categorias dos dias, sorteadas UMA vez para o período (dias fora dos vazios, do 1º e de hoje). */
function assignCategories(seed: string, periodDays: number): Map<number, DemoDayCategory> {
  const random = seededRandom(`${seed}|categories`);
  const categories = new Map<number, DemoDayCategory>();
  const empty = new Set(DEMO_DAY_CATEGORIES.emptyDaysAgo);
  for (const daysAgo of empty) categories.set(daysAgo, 'empty');
  const firstDay = periodDays - 1;
  // Hoje, o 1º dia e os vizinhos dos vazios ficam normais (o buraco é só o dos vazios).
  const reserved = new Set<number>([0, firstDay, ...[...empty].flatMap(day => [day - 1, day + 1])]);
  const candidates = shuffled(
    random,
    Array.from({ length: periodDays }, (_, daysAgo) => daysAgo).filter(day => !empty.has(day) && !reserved.has(day))
  );
  const take = (count: number, category: DemoDayCategory) => {
    for (const day of candidates.splice(0, count)) categories.set(day, category);
  };
  take(DEMO_DAY_CATEGORIES.weakDays, 'weak');
  take(DEMO_DAY_CATEGORIES.belowFloorDays, 'belowFloor');
  take(DEMO_DAY_CATEGORIES.overTargetDays, 'overTarget');
  return categories;
}

/** Dias com blend: todos os "acima de 110%" + sorteados entre os normais até a fração. */
function assignBlendDays(seed: string, periodDays: number, categories: ReadonlyMap<number, DemoDayCategory>): Set<number> {
  const random = seededRandom(`${seed}|blends`);
  const eligible = Array.from({ length: periodDays }, (_, daysAgo) => daysAgo).filter(day => {
    const category = categories.get(day) ?? 'normal';
    return category === 'normal' || category === 'overTarget';
  });
  const wanted = Math.round(eligible.length * DEMO_DAY_CATEGORIES.blendDayShare);
  const days = new Set(eligible.filter(day => categories.get(day) === 'overTarget'));
  for (const day of shuffled(random, eligible.filter(day => !days.has(day)))) {
    if (days.size >= wanted) break;
    days.add(day);
  }
  return days;
}

function versionIndexFor(daysAgo: number): number {
  let index = 0;
  DEMO_DIET_VERSIONS.forEach((version, versionIndex) => {
    if (daysAgo <= version.startsDaysAgo) index = versionIndex;
  });
  return index;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Draft = { minutes: number } & DistributiveOmit<DemoEvent, keyof EventBase>;

function markDrafts(random: () => number, meals: readonly DemoDietMeal[], category: DemoDayCategory, offset: (base: number) => number): Draft[] {
  return meals.map(meal => {
    const minutes = offset(clockMinutes(meal.time));
    const hasB = meal.options.some(option => option.label === 'b');
    if (category === 'belowFloor') {
      const fraction = DEMO_BELOW_FLOOR_MARKS[meal.key];
      return fraction === undefined
        ? { minutes, type: 'mark' as const, meal: meal.key, status: 'skipped' as const }
        : { minutes, type: 'mark' as const, meal: meal.key, status: 'eaten' as const, option: 'a' as const, portionFraction: fraction as DemoPortion };
    }
    if (category === 'overTarget') {
      return { minutes, type: 'mark' as const, meal: meal.key, status: 'eaten' as const, option: meal.referenceOption, portionFraction: 1 as const };
    }
    const roll = random();
    const option: DemoOptionLabel = hasB && random() < DEMO_OPTION_B_SHARE ? 'b' : meal.referenceOption;
    const { eatenFull, eatenPartial, deviated } = DEMO_MARK_SHARES;
    if (roll < eatenFull) return { minutes, type: 'mark' as const, meal: meal.key, status: 'eaten' as const, option, portionFraction: 1 as const };
    if (roll < eatenFull + eatenPartial) {
      const { fraction } = pickWeighted(random, DEMO_PARTIAL_PORTION_WEIGHTS);
      return { minutes, type: 'mark' as const, meal: meal.key, status: 'eaten' as const, option, portionFraction: fraction };
    }
    if (roll < eatenFull + eatenPartial + deviated) {
      return { minutes, type: 'mark' as const, meal: meal.key, status: 'deviated' as const, option: meal.referenceOption, items: DEMO_DEVIATIONS[meal.key] };
    }
    return { minutes, type: 'mark' as const, meal: meal.key, status: 'skipped' as const };
  });
}

function waterDrafts(random: () => number): Draft[] {
  const goal = DEMO_WATER.minDailyMl + Math.round(random() * (DEMO_WATER.maxDailyMl - DEMO_WATER.minDailyMl));
  const amounts: number[] = [];
  let sum = 0;
  while (sum < goal) {
    const size = DEMO_WATER.entrySizesMl[Math.floor(random() * DEMO_WATER.entrySizesMl.length)] as number;
    const amount = Math.min(size, DEMO_WATER.maxDailyMl - sum);
    if (amount <= 0) break;
    amounts.push(amount);
    sum += amount;
  }
  const first = clockMinutes(DEMO_WATER.firstTime);
  const last = clockMinutes(DEMO_WATER.lastTime);
  const step = amounts.length > 1 ? (last - first) / (amounts.length - 1) : 0;
  return amounts.map((amountMl, index) => ({ minutes: Math.round(first + step * index), type: 'water' as const, amountMl }));
}

/** Gera o cenário inteiro (regras no cabeçalho). */
export function generateScenario(input: GenerateScenarioInput): DemoScenario {
  const seed = input.seed ?? DEMO_SCENARIO_SEED;
  const periodDays = input.periodDays ?? DEMO_PERIOD_DAYS;
  const to = input.today;
  const from = addDays(to, -(periodDays - 1));
  const categories = assignCategories(seed, periodDays);
  const blendDays = assignBlendDays(seed, periodDays, categories);
  const latest = clockMinutes(DEMO_TIMING.latestTime);

  const days: DemoDay[] = [];
  for (let daysAgo = periodDays - 1; daysAgo >= 0; daysAgo -= 1) {
    const localDate = addDays(to, -daysAgo);
    const weekday = localDateWeekday(localDate);
    const training = DEMO_TRAINING_WEEKDAYS.includes(weekday);
    const weekend = DEMO_WEEKEND_WEEKDAYS.includes(weekday);
    const category = categories.get(daysAgo) ?? 'normal';
    const dietVersion = versionIndexFor(daysAgo);
    const random = seededRandom(`${seed}|day|${daysAgo}`);
    const delay = weekend ? DEMO_TIMING.weekendDelayMinutes : 0;
    const offset = (base: number) => {
      const jitter = Math.round((random() * 2 - 1) * DEMO_TIMING.jitterMinutes);
      return Math.min(latest, Math.max(0, base + delay + jitter));
    };
    const drafts: Draft[] = [];
    const configMinutes = clockMinutes(DEMO_CONFIG_CHANGE_TIME);

    // Configuração (antes de qualquer registro do dia).
    const isFirstDay = daysAgo === periodDays - 1;
    if (isFirstDay) drafts.push({ minutes: configMinutes, type: 'setup' });
    DEMO_DIET_VERSIONS.forEach((version, versionIndex) => {
      if (versionIndex > 0 && version.startsDaysAgo === daysAgo) drafts.push({ minutes: configMinutes, type: 'dietVersion', versionIndex });
    });
    // CP-N4.5 — período curto que começa depois da troca de versão: a do 1º dia logo após a configuração.
    if (isFirstDay && dietVersion > 0 && DEMO_DIET_VERSIONS[dietVersion]?.startsDaysAgo !== daysAgo) {
      drafts.push({ minutes: configMinutes, type: 'dietVersion', versionIndex: dietVersion });
    }
    const stackChanges = DEMO_SUPPLEMENTS.filter(item => item.addedDaysAgo === daysAgo);
    if (stackChanges.length > 0) {
      const supplements = DEMO_SUPPLEMENTS.filter(item => item.addedDaysAgo === null || item.addedDaysAgo >= daysAgo).map(item => item.key);
      drafts.push({ minutes: configMinutes, type: 'stack', supplements });
    }

    // Relatório da semana anterior: na segunda, na hora do job.
    if (weekday === WEEKLY_REPORT_LOCAL_MONDAY_WEEKDAY) {
      const weekStartDate = addDays(localDate, -7);
      const weekEndDate = addDays(localDate, -1);
      if (weekEndDate >= from) {
        drafts.push({ minutes: WEEKLY_REPORT_LOCAL_MONDAY_HOUR * MINUTES_PER_HOUR, type: 'weeklyReport', weekStartDate, weekEndDate });
      }
    }

    if (category !== 'empty') {
      drafts.push(...waterDrafts(random));
    }
    if (category !== 'empty' && category !== 'weak') {
      const version = DEMO_DIET_VERSIONS[dietVersion];
      drafts.push(...markDrafts(random, version?.meals ?? [], category, offset));

      for (const supplement of DEMO_SUPPLEMENTS) {
        if (supplement.addedDaysAgo !== null && daysAgo > supplement.addedDaysAgo) continue;
        if (supplement.trainingDaysOnly && !training) continue;
        if (random() >= supplement.adherence) continue;
        drafts.push({ minutes: offset(clockMinutes(supplement.time)), type: 'supplement', supplement: supplement.key });
      }

      if (blendDays.has(daysAgo)) {
        const blendIndex = Math.floor(random() * DEMO_BLENDS.length);
        const minutes = offset(clockMinutes(DEMO_BLEND_TIMES[Math.floor(random() * DEMO_BLEND_TIMES.length)] as string));
        const { fraction } = pickWeighted(random, DEMO_BLEND_PORTION_WEIGHTS);
        drafts.push({ minutes, type: 'blend', blendIndex, portionFraction: category === 'overTarget' ? 1 : fraction, mealSlot: mealSlotForLocalHour(Math.floor(minutes / MINUTES_PER_HOUR)) });
      }

      if (category === 'overTarget') {
        drafts.push({ minutes: offset(clockMinutes(DEMO_OVER_TARGET_LOG.time)), type: 'quickLog', mealSlot: DEMO_OVER_TARGET_LOG.mealSlot, items: [DEMO_OVER_TARGET_LOG.item] });
      }
      if (category === 'normal') {
        if (random() < DEMO_EXTRA_LOG_SHARES.quickLog) {
          const log = DEMO_QUICK_LOGS[Math.floor(random() * DEMO_QUICK_LOGS.length)];
          if (log) drafts.push({ minutes: offset(clockMinutes(log.time)), type: 'quickLog', mealSlot: log.mealSlot, items: [log.item] });
        }
        if (random() < DEMO_EXTRA_LOG_SHARES.savedMeal) {
          drafts.push({ minutes: offset(clockMinutes(DEMO_SAVED_MEAL.time)), type: 'savedMealLog', mealSlot: DEMO_SAVED_MEAL.mealSlot });
        }
        if (random() < DEMO_EXTRA_LOG_SHARES.userFood) {
          const log = DEMO_USER_FOOD_LOGS[Math.floor(random() * DEMO_USER_FOOD_LOGS.length)];
          if (log) {
            drafts.push({ minutes: offset(clockMinutes(log.time)), type: 'userFoodLog', food: log.food, quantity: log.quantity, unit: log.unit, mealSlot: log.mealSlot });
          }
        }
      }
    }

    const events = drafts
      .map((draft, index) => ({ draft, index }))
      // Configuração primeiro no mesmo minuto; depois a ordem de criação.
      .sort((a, b) => a.draft.minutes - b.draft.minutes || a.index - b.index)
      .map(({ draft, index }) => {
        const { minutes, ...rest } = draft;
        return {
          ...rest,
          at: localInstant(localDate, minutes, input.timeZone),
          localDate,
          clientRequestId: deterministicUuid(`${seed}|${localDate}|${index}|${rest.type}`),
        } as DemoEvent;
      })
      .filter(event => event.at.getTime() <= input.now.getTime());

    days.push({ localDate, daysAgo, category, training, dietVersion, events });
  }

  return { from, to, days };
}

/** Contagem de ações por tipo (dry-run e testes). */
export function countEvents(scenario: DemoScenario): Record<DemoEventType, number> {
  const counts: Record<DemoEventType, number> = {
    setup: 0,
    dietVersion: 0,
    stack: 0,
    mark: 0,
    quickLog: 0,
    savedMealLog: 0,
    userFoodLog: 0,
    blend: 0,
    water: 0,
    supplement: 0,
    weeklyReport: 0,
  };
  for (const day of scenario.days) for (const event of day.events) counts[event.type] += 1;
  return counts;
}

/** Dias entre duas datas (re-exportado para os testes do período). */
export const daysBetween = diffDays;
