// CP-N1.4a — Streak pelos dias com registro: regras PURAS (sem banco, sem
// relógio). A API grava e lê o streak com elas; o app pode reusá-las.
//
// ── Regras (decisões do Gabriel, 04/12, 07/12 e 08/12) ──────────────────────
// • Um dia é ativo se tem pelo menos um registro ELEGÍVEL (comida em qualquer
//   status, inclusive "Pulei", blend, água ou suplemento).
// • Elegível = gravado no próprio dia, ou no dia seguinte antes das
//   STREAK_GRACE_HOUR (12:00, hora local da conta). Depois disso o registro
//   entra no diário, histórico e relatório, mas não mexe em streak (nem, no
//   CP-N1.4b, em XP e missão). A elegibilidade é decidida UMA vez, quando o
//   registro é gravado (isStreakEligible) — nunca recalculada na leitura.
// • O streak vivo é a sequência de dias ativos seguidos que termina hoje ou
//   ontem (computeStreak). Se o dia ativo mais recente é anteontem ou antes,
//   o streak é 0.
// • Leitura: o valor gravado só vale enquanto o último dia ativo
//   (lastStreakDate) é hoje ou ontem (effectiveStreak). Assim o streak zera
//   de verdade mesmo sem nenhum registro novo.
// • Só calendário (diffDays/addDays): imune a dias de 23 h/25 h.
// • A proteção semanal do streak é do CP-N6.1 (não está aqui).

import {
  BLEND_COMPLETED_AT_MAX_AGE_HOURS,
  BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES,
  STREAK_GRACE_HOUR,
} from '../planLimits';
import { addDays, diffDays, isLocalDate, localHour, todayLocalDate, weekStartLocalDate, type LocalDate } from './localDate';

/**
 * true se um registro do dia `localDate`, gravado no instante `now`, conta
 * para o streak no fuso `timeZone` (o da conta): é de hoje, ou é de ontem e
 * ainda não deu STREAK_GRACE_HOUR. Dia mais antigo, ontem depois das 12:00 ou
 * amanhã (folga de fuso) → false. Texto que não é LocalDate → false. Fuso
 * inválido lança InvalidTimeZoneError.
 */
export function isStreakEligible(localDate: string, timeZone: string, now: Date): boolean {
  const today = todayLocalDate(timeZone, now);
  if (!isLocalDate(localDate)) return false;
  const daysAgo = diffDays(localDate, today);
  if (daysAgo === 0) return true;
  return daysAgo === 1 && localHour(now, timeZone) < STREAK_GRACE_HOUR;
}

/**
 * CP-N1.4b — Instante que decide a elegibilidade de um blend: `completedAt`
 * (hora em que o blend terminou, ISO 8601 com fuso, mandada pelo app) se ela
 * estiver entre `now` − 36 h e `now` + 5 min; senão (ausente, inválida, velha
 * demais ou no futuro), `now`. Assim um blend feito ontem às 23:00 e enviado
 * pela fila hoje às 13:00 ainda conta, sem aceitar data arbitrária.
 */
export function resolveBlendEligibilityInstant(completedAt: string | null | undefined, now: Date): Date {
  if (typeof completedAt !== 'string') return now;
  const instant = new Date(completedAt);
  const time = instant.getTime();
  if (!Number.isFinite(time)) return now;
  const oldest = now.getTime() - BLEND_COMPLETED_AT_MAX_AGE_HOURS * 60 * 60 * 1000;
  const newest = now.getTime() + BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES * 60 * 1000;
  return time >= oldest && time <= newest ? instant : now;
}

export interface StreakComputation {
  /** Dias ativos seguidos terminando no dia ativo mais recente (0 se ele não é hoje nem ontem). */
  current: number;
  /** Dia ativo mais recente até hoje (null se nenhum). */
  lastActiveDate: LocalDate | null;
}

/** Dias válidos, sem repetição, até `today`, do mais recente para o mais antigo. */
function normalizeDates(activeDates: readonly string[], today: LocalDate): LocalDate[] {
  const unique = new Set<string>();
  for (const date of activeDates) {
    // Dia depois de hoje (fuso da conta mudou para oeste) não conta.
    if (isLocalDate(date) && diffDays(date, today) >= 0) unique.add(date);
  }
  // 'YYYY-MM-DD' ordena como texto.
  return [...unique].sort().reverse() as LocalDate[];
}

/**
 * Streak a partir dos dias ativos (ordem decrescente esperada; a função
 * reordena e tira repetidos por segurança) e de `today` (fuso da conta):
 * • nenhum dia, ou o mais recente não é hoje nem ontem → current 0;
 * • senão, conta os dias seguidos para trás a partir do mais recente.
 */
export function computeStreak(activeDates: readonly string[], today: LocalDate): StreakComputation {
  const dates = normalizeDates(activeDates, today);
  const latest = dates[0];
  if (latest === undefined) return { current: 0, lastActiveDate: null };
  if (diffDays(latest, today) > 1) return { current: 0, lastActiveDate: latest };

  let current = 1;
  for (let index = 1; index < dates.length; index += 1) {
    const newer = dates[index - 1] as LocalDate;
    const older = dates[index] as LocalDate;
    if (diffDays(older, newer) !== 1) break;
    current += 1;
  }
  return { current, lastActiveDate: latest };
}

/** Maior sequência de dias seguidos em qualquer ponto do histórico (para o script de dados). */
export function longestStreakRun(activeDates: readonly string[]): number {
  const dates = [...new Set(activeDates.filter(isLocalDate))].sort() as LocalDate[];
  let best = 0;
  let run = 0;
  for (let index = 0; index < dates.length; index += 1) {
    const previous = dates[index - 1];
    run = previous !== undefined && diffDays(previous, dates[index] as LocalDate) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

export interface StoredStreak {
  currentStreak?: number | null;
  /** Último dia ativo quando o streak foi gravado (CP-N1.4a). */
  lastStreakDate?: string | null;
}

/**
 * Streak efetivo para mostrar: o gravado, se o último dia ativo é hoje ou
 * ontem (ou "amanhã", quando o fuso da conta mudou para oeste depois da
 * gravação); senão 0.
 *
 * Conta sem lastStreakDate (gravada antes do CP-N1.4a e ainda não passada
 * pelo script backfill-activity-days): devolve o valor gravado, como antes,
 * até o script rodar — sem isso, todo streak sumiria entre o deploy e o
 * script. lastStreakDate inválido → 0.
 */
export function effectiveStreak(stored: StoredStreak, today: LocalDate): number {
  const current =
    typeof stored.currentStreak === 'number' && Number.isInteger(stored.currentStreak) && stored.currentStreak > 0
      ? stored.currentStreak
      : 0;
  if (current === 0) return 0;
  if (stored.lastStreakDate === undefined || stored.lastStreakDate === null) return current;
  if (!isLocalDate(stored.lastStreakDate)) return 0;
  return diffDays(stored.lastStreakDate, today) <= 1 ? current : 0;
}

// ─── CP-N2.3 — Registro ainda na fila do app: vai contar quando chegar? ─────

/**
 * Tipos de item da fila do app. CP-N3.3: marcação da dieta ('diet_meal'),
 * registro de Meus alimentos ('user_food_log') e de refeição salva
 * ('saved_meal_log') seguem a regra do registro rápido (a hora do envio).
 */
// CP-N4.2: + 'supplement_check' (check/uncheck de suplemento) — pelo dia gravado, como a água.
export type PendingLogEligibilityKind =
  | 'blend'
  | 'food'
  | 'hydration'
  | 'diet_meal'
  | 'user_food_log'
  | 'saved_meal_log'
  | 'supplement_check';

export interface PendingLogEligibilityInput {
  kind: PendingLogEligibilityKind;
  /** Dia gravado no item (o do momento do registro). */
  localDate: string;
  /** Só blend: hora em que terminou (ISO 8601). */
  completedAt?: string | null;
}

/**
 * true se o registro, chegando ao servidor AGORA (`now`), ainda conta para
 * streak/XP/missão no fuso `timeZone` da conta — a MESMA conta que a API faz
 * na gravação (sem regra nova):
 * • blend: isStreakEligible(dia, fuso, resolveBlendEligibilityInstant(completedAt, now))
 *   — a hora do fim vale por até 36 h;
 * • registro rápido, água, (CP-N3.3) marcação da dieta, alimento e refeição
 *   salva e (CP-N4.2) check de suplemento: isStreakEligible(dia, fuso, now) — hoje, ou
 *   ontem antes das 12:00.
 * Fuso inválido lança InvalidTimeZoneError (quem chama decide o que mostrar).
 */
export function isPendingLogStreakEligible(item: PendingLogEligibilityInput, timeZone: string, now: Date): boolean {
  const instant = item.kind === 'blend' ? resolveBlendEligibilityInstant(item.completedAt, now) : now;
  return isStreakEligible(item.localDate, timeZone, instant);
}

// ── CP-R1 — Pontos da semana no card de streak da Home ────────────────────────

export type StreakWeekDayState = 'done' | 'today' | 'todayDone' | 'missed' | 'future';

export interface StreakWeekDay {
  localDate: LocalDate;
  state: StreakWeekDayState;
}

/**
 * Os 7 dias da semana de `today` (segunda a domingo, como weekStartLocalDate)
 * marcados a partir do streak que o app já tem — sem dado novo do servidor:
 * • com registro hoje, o streak são os `streakDays` dias que terminam hoje;
 * • sem registro hoje, são os que terminam ontem (o streak vivo vale até ontem).
 * Dia passado dentro dessa janela → 'done'; fora → 'missed'; depois de hoje →
 * 'future'; hoje → 'todayDone' (com registro) ou 'today'. É um retrato do
 * streak, não um histórico: um dia ativo antes de uma quebra aparece 'missed'.
 */
export function streakWeekDays(streakDays: number, todayActive: boolean, today: LocalDate): StreakWeekDay[] {
  const days = Math.max(0, Math.floor(Number.isFinite(streakDays) ? streakDays : 0));
  const lastActive = todayActive ? today : addDays(today, -1);
  const firstActive = addDays(lastActive, -(days - 1));
  const monday = weekStartLocalDate(today);
  return Array.from({ length: 7 }, (_, index) => {
    const localDate = addDays(monday, index);
    const offset = diffDays(today, localDate);
    if (offset > 0) return { localDate, state: 'future' };
    if (offset === 0) return { localDate, state: todayActive ? 'todayDone' : 'today' };
    const inStreak = days > 0 && diffDays(firstActive, localDate) >= 0 && diffDays(localDate, lastActive) >= 0;
    return { localDate, state: inStreak ? 'done' : 'missed' };
  });
}
