// CP-N4.4 — Chaves do relatório: uma por semana E por plano (o grátis recebe
// o relatório cortado; ao virar Pro, busca de novo em vez de mostrar o corte).
// Ficam sob as raízes de sempre, então quem já invalida ['weeklyReport']
// (Diário, metas) continua invalidando.
import { DAYS_PER_WEEK, addDays, type LocalDate } from '@blendi/shared';

import { CACHE_CONFIG } from '../../config/cache.config';

export type WeeklyReportPlan = 'pro' | 'free';

export type WeeklyReportKey = readonly ['weeklyReport', WeeklyReportPlan, string];
export type WeeklyReportDatesKey = readonly ['weeklyReportDates', WeeklyReportPlan];

export function weeklyReportKey(plan: WeeklyReportPlan, weekStart: string): WeeklyReportKey {
  return ['weeklyReport', plan, weekStart];
}

export function weeklyReportDatesKey(plan: WeeklyReportPlan): WeeklyReportDatesKey {
  return ['weeklyReportDates', plan];
}

/** Só as semanas recentes vão para o aparelho (abrir sem internet). */
export function isRecentWeeklyReportKey(queryKey: readonly unknown[], today: LocalDate): boolean {
  const [root, plan, weekStart] = queryKey;
  if (root === 'weeklyReportDates') return plan === 'pro' || plan === 'free';
  return (
    root === 'weeklyReport' &&
    (plan === 'pro' || plan === 'free') &&
    typeof weekStart === 'string' &&
    weekStart <= today &&
    weekStart > addDays(today, -CACHE_CONFIG.WEEKLY_REPORT_PERSISTED_WEEKS * DAYS_PER_WEEK)
  );
}
