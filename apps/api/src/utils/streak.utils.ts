// apps/api/src/utils/streak.utils.ts
// CP-N1.4a — LEITURA ÚNICA do streak para qualquer resposta, lembrete ou
// relatório. O valor gravado em User.currentStreak só vale enquanto o último
// dia ativo (lastStreakDate) é hoje ou ontem no fuso da conta; senão é 0 —
// assim o streak zera mesmo sem nenhum registro novo (effectiveStreak do
// shared). Guarda: src/utils/streak.guard.test.ts (ninguém lê
// `.currentStreak` direto fora daqui, do dayEffects e do model).

import { effectiveStreak, isValidIanaTimezone, todayLocalDate } from '@blendi/shared';

export interface StreakFields {
  currentStreak?: number | null;
  lastStreakDate?: string | null;
  timezone?: string | null;
}

/**
 * Streak efetivo da conta no instante `now`. Fuso inválido no banco não
 * derruba a resposta: o dia é calculado em UTC.
 */
export function resolveEffectiveStreak(user: StreakFields, now: Date = new Date()): number {
  const timezone = typeof user.timezone === 'string' && isValidIanaTimezone(user.timezone) ? user.timezone : 'UTC';
  return effectiveStreak(
    { currentStreak: user.currentStreak, lastStreakDate: user.lastStreakDate },
    todayLocalDate(timezone, now)
  );
}

/** Campos que a leitura precisa (para os `.select` de quem chama). */
export const STREAK_READ_FIELDS = { currentStreak: 1, lastStreakDate: 1, timezone: 1 } as const;
