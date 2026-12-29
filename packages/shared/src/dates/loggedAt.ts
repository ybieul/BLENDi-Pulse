// CP-N4.5 — Hora do toque (loggedAt) de um registro, e a hora que vale para
// ordenar e mostrar um registro.
//
// O app manda a hora em que a pessoa TOCOU (registro rápido, Meus alimentos,
// refeição salva, água; o blend manda completedAt, a marcação da dieta,
// clientMarkedAt). Sem internet, o envio pode sair horas depois: sem isso, o
// servidor gravaria a hora do envio (createdAt) e o Ritmo das refeições e a
// ordem do Diário ficariam errados.
//
// Regra (decisão 2 do Gabriel, 28/12): o servidor só aceita a hora do toque se
// ela cair no MESMO dia local do registro (fuso da conta) e não estiver no
// futuro além de LOGGED_AT_CLOCK_SLACK_MINUTES (relógio do aparelho
// adiantado). Fora disso, ignora (sem erro) e vale a hora do envio. Build
// antigo, sem o campo: nada muda.

import { BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES } from '../planLimits';
import { MS_PER_MINUTE, toLocalDate, type LocalDate } from './localDate';

/**
 * Folga do relógio do aparelho para a hora do toque: a MESMA do completedAt
 * do blend e do clientMarkedAt da dieta (5 min).
 */
export const LOGGED_AT_CLOCK_SLACK_MINUTES = BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES;

/**
 * A hora do toque que o servidor grava, ou null (ausente, ilegível, de outro
 * dia local ou no futuro além da folga). Nunca lança: fuso inválido → null.
 */
export function resolveLoggedAt(
  loggedAt: string | Date | null | undefined,
  localDate: LocalDate | string,
  timeZone: string,
  now: Date
): Date | null {
  if (loggedAt === null || loggedAt === undefined) return null;
  const instant = loggedAt instanceof Date ? loggedAt : new Date(loggedAt);
  const time = instant.getTime();
  if (!Number.isFinite(time)) return null;
  if (time > now.getTime() + LOGGED_AT_CLOCK_SLACK_MINUTES * MS_PER_MINUTE) return null;
  try {
    return toLocalDate(instant, timeZone) === localDate ? instant : null;
  } catch {
    return null;
  }
}

/** As horas que um registro pode ter (todas opcionais menos createdAt). */
export interface LoggedTimes {
  /** CP-N4.5 — hora do toque já validada (resolveLoggedAt). */
  loggedAt?: Date | string | null;
  /** Marcação da dieta: instante do toque. */
  clientMarkedAt?: Date | string | null;
  /** Blend: hora em que terminou. */
  completedAt?: Date | string | null;
  /** Hora em que o servidor gravou. */
  createdAt: Date | string;
}

function asDate(value: Date | string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

/**
 * A hora que VALE para um registro (Ritmo das refeições, ordem do Diário,
 * hora mostrada): loggedAt ?? clientMarkedAt ?? completedAt ?? createdAt.
 * Função única — quem lê a hora de um registro passa por aqui.
 */
export function effectiveLoggedAt(entry: LoggedTimes): Date {
  return (
    asDate(entry.loggedAt) ??
    asDate(entry.clientMarkedAt) ??
    asDate(entry.completedAt) ??
    asDate(entry.createdAt) ??
    new Date(Number.NaN)
  );
}
