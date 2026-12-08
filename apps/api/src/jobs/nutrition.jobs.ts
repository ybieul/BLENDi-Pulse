// apps/api/src/jobs/nutrition.jobs.ts
// CP-N1.2 — Jobs do contador de calorias.
//
// 'blend-foodlog-reconcile' (1×/dia, 07:17 UTC = 04:17 em São Paulo, a hora
// de menos movimento da base): BlendLogs das últimas 48 h sem o registro do
// diário → ensureFoodLogForBlend. A criação já é atômica (transação); o job
// só cobre o que escapar (falha entre deploys, restauração de backup, blend
// gravado por código antigo durante o deploy). Log só com contagens.

import cron from 'node-cron';

import { reconcileRecentBlendFoodLogs } from '../services/blendFoodLog.service';
import { logger } from '../utils/logger';
import { runScheduledJob } from '../utils/scheduledJob.utils';

/** Minuto quebrado de propósito: fora dos jobs de hora cheia/meia hora. */
export const BLEND_FOODLOG_RECONCILE_CRON_EXPRESSION = '17 7 * * *';
export const BLEND_FOODLOG_RECONCILE_JOB_NAME = 'blend-foodlog-reconcile';

export async function runBlendFoodLogReconcileJob(now: Date = new Date()): Promise<void> {
  const startedAt = Date.now();
  const summary = await reconcileRecentBlendFoodLogs(now);
  logger.info('nutrition/blend-reconcile', '[nutrition.jobs] blend food log reconcile finished', {
    checked: summary.checked,
    missing: summary.missing,
    created: summary.created,
    failed: summary.failed,
    durationMs: Date.now() - startedAt,
  });
}

export function initializeNutritionJobs(): void {
  // noOverlap: um tick lento não roda em paralelo com o seguinte (o callback
  // devolve a promise — ver runScheduledJob). timezone UTC explícito: a hora
  // não muda com o fuso do servidor.
  cron.schedule(
    BLEND_FOODLOG_RECONCILE_CRON_EXPRESSION,
    () => runScheduledJob(BLEND_FOODLOG_RECONCILE_JOB_NAME, () => runBlendFoodLogReconcileJob()),
    { noOverlap: true, timezone: 'UTC' }
  );

  logger.info('job/registered', 'Nutrition cron jobs registered', {
    jobs: [BLEND_FOODLOG_RECONCILE_JOB_NAME],
  });
}
