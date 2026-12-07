// apps/api/src/services/aiUsageReport.service.ts
// CP-N0.4 — Relatório de custo da IA (somente leitura) a partir do AiUsage:
// por dia UTC, por feature, por modelo e os 10 usuários mais caros. Usado por
// scripts/aiUsageReport.ts; aqui fica a parte testável (argumentos,
// consultas e formatação).
//
// Usuário só por userHash (SHA-256 com sal, o mesmo formato do log) — nunca
// e-mail, nome ou o id cru.

import { createHash } from 'node:crypto';

import { isLocalDate } from '@blendi/shared';
import type mongoose from 'mongoose';

import type { IAiUsage } from '../models/AiUsage';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const AI_USAGE_REPORT_MAX_DAYS = 400;

export interface AiUsageReportRange {
  /** Dia UTC inicial, inclusive. */
  from: string;
  /** Dia UTC final, inclusive. */
  to: string;
}

/** Lê --from/--to (dias UTC 'YYYY-MM-DD', inclusive). Sem argumentos: os últimos 7 dias até hoje. */
export function parseAiUsageReportArgs(argv: readonly string[], now: Date): AiUsageReportRange {
  const read = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : argv.find(arg => arg.startsWith(`${flag}=`))?.slice(flag.length + 1);
  };
  const today = now.toISOString().slice(0, 10);
  const to = read('--to') ?? today;
  const from = read('--from') ?? new Date(Date.parse(`${to}T00:00:00Z`) - 6 * MS_PER_DAY).toISOString().slice(0, 10);

  for (const [flag, value] of [['--from', from], ['--to', to]] as const) {
    if (!isLocalDate(value)) throw new RangeError(`${flag} deve ser uma data YYYY-MM-DD (recebido: ${value})`);
  }
  if (from > to) throw new RangeError('--from deve ser menor ou igual a --to');
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY + 1;
  if (days > AI_USAGE_REPORT_MAX_DAYS) throw new RangeError(`intervalo máximo: ${AI_USAGE_REPORT_MAX_DAYS} dias`);
  return { from, to };
}

/** Intervalo [início, fim) em instantes UTC. */
export function toUtcBounds(range: AiUsageReportRange): { start: Date; end: Date } {
  return {
    start: new Date(`${range.from}T00:00:00.000Z`),
    end: new Date(Date.parse(`${range.to}T00:00:00.000Z`) + MS_PER_DAY),
  };
}

/** Mesmo formato do hashUserIdForLog do logger (16 hex de SHA-256 de "sal:id"). */
export function hashUserForReport(userId: unknown, salt: string): string {
  return createHash('sha256').update(`${salt}:${String(userId)}`).digest('hex').slice(0, 16);
}

export interface AiUsageReportRow {
  key: string;
  calls: number;
  failed: number;
  blocked: number;
  unpriced: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  costUsd: number;
}

export interface AiUsageReport {
  range: AiUsageReportRange;
  total: AiUsageReportRow;
  byDay: AiUsageReportRow[];
  byFeature: AiUsageReportRow[];
  byModel: AiUsageReportRow[];
  topUsers: Array<{ userHash: string; calls: number; costUsd: number }>;
}

function sumGroup(id: unknown) {
  return {
    _id: id,
    calls: { $sum: 1 },
    failed: { $sum: { $cond: [{ $in: ['$outcome', ['error', 'timeout', 'provider_quota']] }, 1, 0] } },
    blocked: { $sum: { $cond: [{ $eq: ['$outcome', 'budget_blocked'] }, 1, 0] } },
    unpriced: {
      $sum: { $cond: [{ $and: [{ $eq: ['$costUsd', null] }, { $ne: ['$outcome', 'budget_blocked'] }] }, 1, 0] },
    },
    inputTokens: { $sum: { $ifNull: ['$inputTokens', 0] } },
    outputTokens: { $sum: { $ifNull: ['$outputTokens', 0] } },
    reasoningTokens: { $sum: { $ifNull: ['$reasoningTokens', 0] } },
    costUsd: { $sum: { $ifNull: ['$costUsd', 0] } },
  };
}

type GroupResult = Omit<AiUsageReportRow, 'key'> & { _id: unknown };

function toRow(result: GroupResult): AiUsageReportRow {
  const { _id, ...rest } = result;
  return { key: _id === null || _id === undefined ? '(nenhum)' : String(_id), ...rest };
}

const EMPTY_ROW: AiUsageReportRow = {
  key: 'total', calls: 0, failed: 0, blocked: 0, unpriced: 0, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, costUsd: 0,
};

/** Monta o relatório com agregações somente leitura no AiUsage. */
export async function buildAiUsageReport(
  model: mongoose.Model<IAiUsage>,
  range: AiUsageReportRange,
  userHashSalt: string
): Promise<AiUsageReport> {
  const { start, end } = toUtcBounds(range);
  const match = { $match: { createdAt: { $gte: start, $lt: end } } };

  const [result] = await model.aggregate<{
    total: GroupResult[];
    byDay: GroupResult[];
    byFeature: GroupResult[];
    byModel: GroupResult[];
    topUsers: Array<{ _id: unknown; calls: number; costUsd: number }>;
  }>([
    match,
    {
      $facet: {
        total: [{ $group: sumGroup(null) }],
        byDay: [
          { $group: sumGroup({ $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }) },
          { $sort: { _id: 1 } },
        ],
        byFeature: [{ $group: sumGroup('$feature') }, { $sort: { costUsd: -1 } }],
        byModel: [{ $group: sumGroup('$model') }, { $sort: { costUsd: -1 } }],
        topUsers: [
          { $match: { userId: { $exists: true } } },
          { $group: { _id: '$userId', calls: { $sum: 1 }, costUsd: { $sum: { $ifNull: ['$costUsd', 0] } } } },
          { $sort: { costUsd: -1, calls: -1 } },
          { $limit: 10 },
        ],
      },
    },
  ]).exec();

  return {
    range,
    total: result?.total[0] ? { ...toRow(result.total[0]), key: 'total' } : EMPTY_ROW,
    byDay: (result?.byDay ?? []).map(toRow),
    byFeature: (result?.byFeature ?? []).map(toRow),
    byModel: (result?.byModel ?? []).map(toRow),
    topUsers: (result?.topUsers ?? []).map(user => ({
      userHash: hashUserForReport(user._id, userHashSalt),
      calls: user.calls,
      costUsd: user.costUsd,
    })),
  };
}

function usd(value: number): string {
  return `US$ ${value.toFixed(value >= 1 ? 2 : 4)}`;
}

function formatTable(title: string, rows: AiUsageReportRow[]): string {
  if (rows.length === 0) return `${title}\n  (sem chamadas)`;
  const header = ['', 'chamadas', 'falhas', 'bloqueadas', 'sem preço', 'entrada', 'saída', 'raciocínio', 'custo'];
  const body = rows.map(row => [
    row.key,
    String(row.calls),
    String(row.failed),
    String(row.blocked),
    String(row.unpriced),
    String(row.inputTokens),
    String(row.outputTokens),
    String(row.reasoningTokens),
    usd(row.costUsd),
  ]);
  const widths = header.map((_, column) => Math.max(...[header, ...body].map(line => line[column].length)));
  const render = (line: string[]) => `  ${line.map((cell, column) => cell.padEnd(widths[column])).join('  ')}`;
  return [title, render(header), ...body.map(render)].join('\n');
}

/** Texto do relatório (sem nenhum dado pessoal: só contagens, modelos, features e userHash). */
export function formatAiUsageReport(report: AiUsageReport): string {
  const perCall = report.total.calls > 0 ? report.total.costUsd / report.total.calls : 0;
  const users = report.topUsers.length === 0
    ? '  (nenhum)'
    : report.topUsers.map((user, index) => `  ${String(index + 1).padStart(2)}. ${user.userHash}  ${user.calls} chamadas  ${usd(user.costUsd)}`).join('\n');

  return [
    `Custo da IA — ${report.range.from} a ${report.range.to} (dias UTC)`,
    `Total: ${report.total.calls} chamadas, ${usd(report.total.costUsd)} (média ${usd(perCall)} por chamada)`,
    '',
    formatTable('Por dia', report.byDay),
    '',
    formatTable('Por feature', report.byFeature),
    '',
    formatTable('Por modelo', report.byModel),
    '',
    'Usuários mais caros (userHash)',
    users,
  ].join('\n');
}
