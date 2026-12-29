// apps/api/src/services/weeklyReportStore.service.ts
// CP-N4.4 — Gravar e refazer o relatório semanal, num lugar só. Saiu de
// jobs/notifications.jobs.ts para a ROTA também poder refazer (decisão 3:
// relatório recente de versão anterior é refeito na leitura) sem importar o
// job inteiro (cron, push). O job e o seed continuam chamando daqui (o job
// reexporta storeWeeklyReport e buildPreviousWeekComparison).
//
// Nada aqui notifica: a notificação é só do job, na geração.
// Logs: nenhum dado (nem dia, nem total).

import {
  DAYS_PER_WEEK,
  PERCENT_SCALE,
  WEEKLY_REPORT_ACTIVE_WITHIN_DAYS,
  WEEKLY_REPORT_REGENERATE_ON_READ_WEEKS,
  addDays,
  weekStartLocalDate,
  type LocalDate,
  type WeeklyReportComparison,
  type WeeklyReportData,
  weeklyCoverComparison,
} from '@blendi/shared';

import { ActivityDayModel } from '../models/ActivityDay';
import { BlendLogModel } from '../models/BlendLog';
import { FoodLogModel } from '../models/FoodLog';
import { HydrationLogModel } from '../models/HydrationLog';
import { SupplementLogModel } from '../models/SupplementLog';
import { WeeklyReportModel } from '../models/WeeklyReport';
import { UserModel } from '../models/User';
import { ENTITLEMENT_PROJECTION, getEntitlement, type EntitlementSource } from '../utils/entitlement.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import {
  WEEKLY_REPORT_GENERATOR_VERSION,
  generateWeeklyReport,
  mergeRegeneratedReportData,
} from './weeklyReportGenerator.service';


function percentDelta(current: number, previous: number): number {
  if (previous === 0) {
    return current === 0 ? 0 : PERCENT_SCALE;
  }

  return Number((((current - previous) / previous) * PERCENT_SCALE).toFixed(2));
}

/**
 * Comparação com a semana anterior. CP-N1.4c: só entre relatórios da MESMA
 * versão da regra (comparar regras diferentes mostraria um salto falso).
 * CP-N4.4: a versão 3 só ACRESCENTA campos (as médias que a comparação usa são
 * as mesmas da 2); a regra continua "mesma versão", e a regeneração na
 * leitura leva as semanas recentes para a 3.
 */
export async function buildPreviousWeekComparison(
  userId: unknown,
  currentWeekStartDate: string,
  data: WeeklyReportData
): Promise<WeeklyReportComparison | undefined> {
  const previousWeekStartDate = addDays(currentWeekStartDate as LocalDate, -DAYS_PER_WEEK);

  const previousReport = await WeeklyReportModel.findOne({
    userId,
    weekStartDate: previousWeekStartDate,
  })
    .select({ data: 1, generatorVersion: 1 })
    .lean<{ data: WeeklyReportData; generatorVersion?: number }>();

  if (!previousReport || previousReport.generatorVersion !== WEEKLY_REPORT_GENERATOR_VERSION) {
    return undefined;
  }

  const currentCover = data.cover;
  const previousCover = previousReport.data.cover;
  return {
    avgProteinPerDayDeltaPercent: percentDelta(data.nutrition.avgProteinPerDay, previousReport.data.nutrition.avgProteinPerDay),
    avgDailyMlDeltaPercent: percentDelta(data.hydration.avgDailyMl, previousReport.data.hydration.avgDailyMl),
    adherenceRateDeltaPercent: percentDelta(data.supplements.adherenceRate, previousReport.data.supplements.adherenceRate),
    // CP-N4.5 — os 4 números da capa (regra no shared). Só com a capa nas duas semanas.
    ...(currentCover && previousCover && { cover: weeklyCoverComparison(currentCover, previousCover) }),
  };
}

/**
 * CP-N4.5 — Comparação gravada antes do CP-N4.5 (sem os números da capa), ou
 * relatório gravado quando a semana anterior ainda não existia/era de outra
 * versão: a rota recalcula na leitura (uma consulta à semana anterior, sem
 * refazer o relatório e sem subir a versão do gerador) e grava se mudou.
 */
export function needsComparisonRefresh(report: { data: WeeklyReportData; previousWeekComparison?: WeeklyReportComparison }): boolean {
  return Boolean(report.data.cover) && !report.previousWeekComparison?.cover;
}

/**
 * CP-N4.0 — Gera e GRAVA o relatório de uma semana (o mesmo documento que o
 * job cria: plano na geração, versão do gerador e a comparação). Quem chama
 * já decidiu a elegibilidade e confere se a semana já tem relatório; E11000
 * sobe. CP-N4.4: o plano gravado é o da conta (o job gera para grátis e Pro).
 */
export async function storeWeeklyReport(
  userId: unknown,
  weekStartDate: string,
  weekEndDate: string,
  nowUtc: Date
): Promise<WeeklyReportData> {
  const [data, owner] = await Promise.all([
    generateWeeklyReport(String(userId), weekStartDate, weekEndDate, nowUtc),
    UserModel.findById(userId).select(ENTITLEMENT_PROJECTION).lean<EntitlementSource>(),
  ]);
  const previousWeekComparison = await buildPreviousWeekComparison(userId, weekStartDate, data);

  await WeeklyReportModel.create({
    userId,
    weekStartDate,
    weekEndDate,
    isProAtGeneration: getEntitlement(owner).isPro,
    data,
    generatorVersion: WEEKLY_REPORT_GENERATOR_VERSION,
    ...(previousWeekComparison && { previousWeekComparison }),
  });
  return data;
}

/** O que basta de um relatório guardado para refazê-lo. */
export interface RegenerableWeeklyReport {
  _id: unknown;
  userId: unknown;
  weekStartDate: string;
  weekEndDate: string;
  data: WeeklyReportData;
}

/**
 * Refaz um relatório no MESMO documento (_id, weekStartDate, plano na geração
 * e createdAt ficam), preservando a foto da geração (nível, streak, subida de
 * nível) e o que já expirou na origem (mergeRegeneratedReportData). A
 * gravação só acontece se o documento ainda casa com `match` (corrida: outro
 * registro, ou outra leitura, chegou antes). Devolve os dados gravados, ou
 * null se não gravou. A semana SEGUINTE compara com esta: a comparação dela é
 * recalculada. Nunca notifica. Erros sobem (quem chama decide).
 */
export async function regenerateWeeklyReport(
  report: RegenerableWeeklyReport,
  nowUtc: Date,
  match: Record<string, unknown>,
  { clearStale }: { clearStale: boolean }
): Promise<WeeklyReportData | null> {
  const fresh = await generateWeeklyReport(String(report.userId), report.weekStartDate, report.weekEndDate, nowUtc);
  const data = mergeRegeneratedReportData(report.data, fresh, report.weekStartDate, nowUtc);
  const previousWeekComparison = await buildPreviousWeekComparison(report.userId, report.weekStartDate, data);

  const unset: Record<string, 1> = {};
  if (clearStale) unset.staleAt = 1;
  if (!previousWeekComparison) unset.previousWeekComparison = 1;
  const written = await WeeklyReportModel.updateOne(
    { ...match, _id: report._id },
    {
      $set: {
        data,
        generatorVersion: WEEKLY_REPORT_GENERATOR_VERSION,
        regeneratedAt: nowUtc,
        ...(previousWeekComparison && { previousWeekComparison }),
      },
      ...(Object.keys(unset).length > 0 && { $unset: unset }),
    },
    { runValidators: true }
  );
  if (written.matchedCount === 0) return null;

  await refreshNextWeekComparison(report.userId, report.weekStartDate);
  return data;
}

/**
 * CP-N4.5 — Recalcula e grava a comparação de UM relatório (o da leitura).
 * Devolve a comparação (ou undefined: semana anterior ausente ou de outra
 * versão). Não grava nada quando não há comparação.
 */
export async function refreshReportComparison(report: {
  _id: unknown;
  userId: unknown;
  weekStartDate: string;
  data: WeeklyReportData;
}): Promise<WeeklyReportComparison | undefined> {
  const comparison = await buildPreviousWeekComparison(report.userId, report.weekStartDate, report.data);
  if (comparison) await WeeklyReportModel.updateOne({ _id: report._id }, { $set: { previousWeekComparison: comparison } });
  return comparison;
}

/** Recalcula a comparação do relatório da semana seguinte (se existe). */
export async function refreshNextWeekComparison(userId: unknown, weekStartDate: string): Promise<void> {
  const nextWeekStartDate = addDays(weekStartDate as LocalDate, DAYS_PER_WEEK);
  const next = await WeeklyReportModel.findOne({ userId, weekStartDate: nextWeekStartDate })
    .select({ data: 1 })
    .lean<{ _id: unknown; data: WeeklyReportData }>();
  if (!next) return;
  const comparison = await buildPreviousWeekComparison(userId, nextWeekStartDate, next.data);
  await WeeklyReportModel.updateOne(
    { _id: next._id },
    comparison ? { $set: { previousWeekComparison: comparison } } : { $unset: { previousWeekComparison: 1 } }
  );
}

/**
 * CP-N4.4 (decisão 3) — A segunda-feira mais antiga que ainda se refaz na
 * leitura: as WEEKLY_REPORT_REGENERATE_ON_READ_WEEKS semanas até a atual, no
 * fuso da conta.
 */
export function oldestRegenerableWeekStart(timezone: string, nowUtc: Date): LocalDate {
  const currentWeek = weekStartLocalDate(todayLocalDateKey(timezone, nowUtc));
  return addDays(currentWeek, -(WEEKLY_REPORT_REGENERATE_ON_READ_WEEKS - 1) * DAYS_PER_WEEK);
}

/** O relatório precisa ser refeito na leitura? (versão anterior e semana recente) */
export function needsRegenerationOnRead(
  report: { weekStartDate: string; generatorVersion?: number },
  timezone: string,
  nowUtc: Date
): boolean {
  return (
    (report.generatorVersion ?? 0) < WEEKLY_REPORT_GENERATOR_VERSION &&
    report.weekStartDate >= oldestRegenerableWeekStart(timezone, nowUtc)
  );
}

/**
 * CP-N4.5 — Relatório recente marcado para refazer (staleAt: um registro de
 * uma semana já fechada mudou)? A leitura refaz na hora, em vez de mostrar os
 * números antigos até o job da hora seguinte (o Progresso já mostra os novos).
 * Mesma janela da regeneração por versão.
 */
export function isStaleOnRead(report: { weekStartDate: string; staleAt?: Date | null }, timezone: string, nowUtc: Date): boolean {
  return report.staleAt instanceof Date && report.weekStartDate >= oldestRegenerableWeekStart(timezone, nowUtc);
}

/**
 * CP-N4.4 — A conta teve atividade (dia de atividade ou qualquer registro:
 * comida, blend, água, suplemento) nos últimos WEEKLY_REPORT_ACTIVE_WITHIN_DAYS
 * dias locais? Sem isso, o job não gera relatório nem notifica. Pelo DIA LOCAL
 * do registro (o mesmo campo de toda leitura por dia), uma consulta por
 * coleção que para na primeira que achar.
 */
export async function hasRecentActivity(userId: unknown, timezone: string, nowUtc: Date): Promise<boolean> {
  const since = addDays(todayLocalDateKey(timezone, nowUtc), -WEEKLY_REPORT_ACTIVE_WITHIN_DAYS);
  const checks: Array<() => Promise<unknown>> = [
    () => ActivityDayModel.exists({ userId, localDate: { $gte: since } }).exec(),
    () => FoodLogModel.exists({ userId, localDate: { $gte: since } }).exec(),
    () => BlendLogModel.exists({ userId, localDate: { $gte: since } }).exec(),
    () => HydrationLogModel.exists({ userId, localDate: { $gte: since } }).exec(),
    () => SupplementLogModel.exists({ userId, logDate: { $gte: since } }).exec(),
  ];
  for (const check of checks) {
    if (await check()) return true;
  }
  return false;
}
