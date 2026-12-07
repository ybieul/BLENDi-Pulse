// CP-N0.4 — Relatório de custo da IA (scripts/aiUsageReport.ts): argumentos,
// intervalo, hash do usuário e formatação. Sem banco: agregação simulada.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type mongoose from 'mongoose';

import type { IAiUsage } from '../models/AiUsage';
import {
  buildAiUsageReport,
  formatAiUsageReport,
  hashUserForReport,
  parseAiUsageReportArgs,
  toUtcBounds,
} from './aiUsageReport.service';

const NOW = new Date('2026-12-07T15:00:00Z');

describe('CP-N0.4 — relatório de custo: argumentos', () => {
  it('sem argumentos: últimos 7 dias até hoje (UTC)', () => {
    assert.deepEqual(parseAiUsageReportArgs([], NOW), { from: '2026-12-01', to: '2026-12-07' });
  });

  it('--from/--to com espaço ou "="', () => {
    assert.deepEqual(parseAiUsageReportArgs(['--from', '2026-11-01', '--to=2026-11-30'], NOW), {
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('recusa data inválida, intervalo invertido e intervalo grande demais', () => {
    assert.throws(() => parseAiUsageReportArgs(['--from', '2026-13-01'], NOW), RangeError);
    assert.throws(() => parseAiUsageReportArgs(['--from', '2026-12-08', '--to', '2026-12-07'], NOW), RangeError);
    assert.throws(() => parseAiUsageReportArgs(['--from', '2024-01-01', '--to', '2026-12-07'], NOW), RangeError);
  });

  it('intervalo [início, fim) em UTC, fim inclusive no dia', () => {
    const { start, end } = toUtcBounds({ from: '2026-12-01', to: '2026-12-07' });
    assert.equal(start.toISOString(), '2026-12-01T00:00:00.000Z');
    assert.equal(end.toISOString(), '2026-12-08T00:00:00.000Z');
  });
});

describe('CP-N0.4 — relatório de custo: montagem e texto', () => {
  const USER_A = '64b7f0c2a1b2c3d4e5f60718';
  const group = (id: unknown, calls: number, costUsd: number) => ({
    _id: id, calls, failed: 0, blocked: 0, unpriced: 0, inputTokens: calls * 2_400, outputTokens: calls * 600, reasoningTokens: 0, costUsd,
  });

  const fakeModel = {
    aggregate: (pipeline: unknown[]) => ({
      exec: async () => {
        assert.deepEqual(pipeline[0], {
          $match: { createdAt: { $gte: new Date('2026-12-01T00:00:00Z'), $lt: new Date('2026-12-08T00:00:00Z') } },
        });
        return [{
          total: [group(null, 30, 0.0666)],
          byDay: [group('2026-12-06', 12, 0.02664), group('2026-12-07', 18, 0.03996)],
          byFeature: [group('pantry_generate', 14, 0.03108), group('pulse_chat', 10, 0.0222), group('pantry_read', 6, 0.01332)],
          byModel: [group('gemini-3.5-flash-lite', 30, 0.0666)],
          topUsers: [{ _id: USER_A, calls: 9, costUsd: 0.01998 }],
        }];
      },
    }),
  } as unknown as mongoose.Model<IAiUsage>;

  it('usuário só por userHash (mesmo formato do log), nunca o id', async () => {
    const report = await buildAiUsageReport(fakeModel, { from: '2026-12-01', to: '2026-12-07' }, 'sal-de-teste');
    assert.equal(report.topUsers[0].userHash, hashUserForReport(USER_A, 'sal-de-teste'));
    assert.match(report.topUsers[0].userHash, /^[a-f0-9]{16}$/);

    const text = formatAiUsageReport(report);
    assert.ok(!text.includes(USER_A));
    assert.ok(text.includes('Total: 30 chamadas, US$ 0.0666 (média US$ 0.0022 por chamada)'));
    assert.ok(text.includes('pantry_generate'));
  });

  it('sem chamadas no intervalo: relatório vazio, sem erro', async () => {
    const empty = { aggregate: () => ({ exec: async () => [{ total: [], byDay: [], byFeature: [], byModel: [], topUsers: [] }] }) };
    const report = await buildAiUsageReport(
      empty as unknown as mongoose.Model<IAiUsage>,
      { from: '2026-12-01', to: '2026-12-07' },
      'sal',
    );
    assert.equal(report.total.calls, 0);
    assert.ok(formatAiUsageReport(report).includes('(sem chamadas)'));
  });
});
