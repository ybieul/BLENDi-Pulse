// apps/api/src/utils/scheduledJob.utils.ts
// CP-N0.1 — Execução de um tick de job agendado (node-cron) com log rastreável.

import { randomUUID } from 'node:crypto';

import { describeErrorForLog } from './logSafety.utils';
import { logger, runWithLogContext } from './logger';

/**
 * Executa um tick de job com contexto de log próprio (um requestId por
 * execução + o nome do job em toda linha que o job gravar) e registra a falha
 * como `job/failed`. Nunca rejeita.
 *
 * Devolve a promise de propósito: o `noOverlap` do node-cron só bloqueia a
 * próxima execução enquanto a promise devolvida pelo callback estiver
 * pendente. Antes o callback fazia `void job().catch(...)` e devolvia
 * undefined na hora — a proteção contra sobreposição nunca valia.
 */
export function runScheduledJob(jobName: string, job: () => Promise<void>): Promise<void> {
  return runWithLogContext({ requestId: randomUUID(), job: jobName }, async () => {
    const startedAt = Date.now();
    try {
      await job();
    } catch (err) {
      logger.error('job/failed', `[notifications.jobs] ${jobName} job failed`, {
        durationMs: Date.now() - startedAt,
        ...describeErrorForLog(err),
      });
    }
  });
}
