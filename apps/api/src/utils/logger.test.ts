// CP-N0.1 — Logger estruturado: uma linha JSON por evento, requestId do
// contexto, userId só em hash com sal, e nada de dado pessoal/de saúde.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import { describeErrorForLog } from './logSafety.utils';
import { configureLogger, hashUserIdForLog, logger, resetLoggerConfig, runWithLogContext } from './logger';
import { runScheduledJob } from './scheduledJob.utils';

const EMAIL = 'pessoa.real@exemplo.com';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJh';
const BASE64 = 'iVBORw0KGgoAAAANSUhEUgAA'.repeat(10);
const USER_ID = '665f1b2c3d4e5f6a7b8c9d0e';
const FORBIDDEN = [EMAIL, 'eyJhbGci', 'c2lnbmF0dXJh', BASE64.slice(0, 40), 'amendoim', 'vegano', 'from=2026', USER_ID];

function captureConsole(): { lines: () => string[]; restore: () => void } {
  const lines: string[] = [];
  const mocks = (['debug', 'info', 'warn', 'error'] as const).map(level =>
    mock.method(console, level, (line: unknown) => {
      lines.push(String(line));
    })
  );
  return {
    lines: () => [...lines],
    restore: () => mocks.forEach(m => m.mock.restore()),
  };
}

function assertNoSensitiveData(text: string): void {
  for (const secret of FORBIDDEN) {
    assert.equal(text.includes(secret), false, `vazou "${secret}" em: ${text}`);
  }
}

afterEach(() => resetLoggerConfig());

describe('CP-N0.1 — logger', () => {
  it('produção: UMA linha JSON com level, event, msg, timestamp e o requestId do contexto', () => {
    const capture = captureConsole();
    try {
      runWithLogContext({ requestId: 'req-123' }, () => {
        logger.info('http/request', 'GET /ping 200', { status: 200 });
      });
      const lines = capture.lines();
      assert.equal(lines.length, 1);
      assert.equal(lines[0]?.includes('\n'), false);
      const entry = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
      assert.equal(entry.level, 'info');
      assert.equal(entry.event, 'http/request');
      assert.equal(entry.msg, 'GET /ping 200');
      assert.equal(entry.requestId, 'req-123');
      assert.equal(entry.status, 200);
      assert.match(String(entry.timestamp), /^\d{4}-\d{2}-\d{2}T/);
    } finally {
      capture.restore();
    }
  });

  it('erro falso com e-mail, token, corpo com alergia/dieta, base64 e query: nada disso sai', () => {
    const capture = captureConsole();
    try {
      const err = Object.assign(
        new Error(`Falha para ${EMAIL} com Bearer ${JWT} em GET /blend-logs?from=2026-01-01 data:image/png;base64,${BASE64}`),
        { code: 'E_FAKE', payload: { email: EMAIL } }
      );
      logger.error('http/error', `boom ${EMAIL}`, {
        ...describeErrorForLog(err, { includeMessage: true }),
        stack: err.stack,
        body: { allergies: ['amendoim'], dietaryPreferences: ['vegano'], imageBase64: BASE64 },
        query: { from: '2026-01-01' },
        headers: { authorization: `Bearer ${JWT}` },
        // Texto livre em campo neutro: só os PADRÕES (e-mail etc.) são mascarados —
        // palavra de dieta em texto livre não é detectável; por isso quem chama
        // nunca loga mensagem do usuário (guarda em logSafety.utils.test.ts).
        note: `falha ao salvar para ${EMAIL}`,
        userId: USER_ID,
      });
      const text = capture.lines().join('\n');
      assertNoSensitiveData(text);
      const entry = JSON.parse(capture.lines()[0] ?? '') as Record<string, unknown>;
      assert.equal(entry.errorCode, 'E_FAKE');
      assert.equal(entry.body, '[redacted]');
      // Sem sal configurado, o usuário não entra de forma nenhuma.
      assert.equal('userHash' in entry, false);
      assert.equal('userId' in entry, false);
    } finally {
      capture.restore();
    }
  });

  it('userId vira userHash estável (SHA-256 com sal) e nunca o id cru', () => {
    configureLogger({ userHashSalt: 'sal-de-teste-com-16+' });
    const capture = captureConsole();
    try {
      logger.info('payments/webhook', 'x', { userId: USER_ID });
      const entry = JSON.parse(capture.lines()[0] ?? '') as Record<string, unknown>;
      assert.equal(entry.userHash, hashUserIdForLog(USER_ID));
      assert.match(String(entry.userHash), /^[a-f0-9]{16}$/);
      assert.equal(JSON.stringify(entry).includes(USER_ID), false);
    } finally {
      capture.restore();
    }
    assert.notEqual(hashUserIdForLog('outro'), hashUserIdForLog(USER_ID));
  });

  it('campo com nome reservado não sobrescreve o do logger', () => {
    const capture = captureConsole();
    try {
      runWithLogContext({ requestId: 'req-ok' }, () => logger.warn('ai/request-check', 'x', { event: 'x', requestId: 'falso' }));
      const entry = JSON.parse(capture.lines()[0] ?? '') as Record<string, unknown>;
      assert.equal(entry.event, 'ai/request-check');
      assert.equal(entry.requestId, 'req-ok');
      assert.equal(entry.field_event, 'x');
    } finally {
      capture.restore();
    }
  });

  it('nível mínimo: debug some em produção; development imprime texto legível', () => {
    const capture = captureConsole();
    try {
      logger.debug('http/request', 'GET /ping 200');
      assert.equal(capture.lines().length, 0);

      configureLogger({ format: 'pretty', minLevel: 'debug' });
      logger.debug('http/request', 'GET /ping 200', { status: 200 });
      assert.match(capture.lines()[0] ?? '', /DEBUG.*\[http\/request\] GET \/ping 200/);
    } finally {
      capture.restore();
    }
  });

  it('nunca lança (ciclo, BigInt, campos estranhos)', () => {
    const capture = captureConsole();
    try {
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      assert.doesNotThrow(() => logger.error('http/error', 'x', { cyclic, big: BigInt(10), fn: () => 1 }));
      assert.doesNotThrow(() => logger.info('http/request', 'x', 'não é objeto' as unknown as object));
    } finally {
      capture.restore();
    }
  });
});

describe('CP-N0.1 — runScheduledJob', () => {
  it('falha do job vira job/failed com o nome do job e um id da execução; nunca rejeita', async () => {
    const capture = captureConsole();
    try {
      await runScheduledJob('daily-pulse', async () => {
        logger.info('job/item-failed', 'dentro do job');
        throw Object.assign(new Error(`falha para ${EMAIL}`), { code: 'ECONNRESET' });
      });
      const entries = capture.lines().map(line => JSON.parse(line) as Record<string, unknown>);
      const failed = entries.find(entry => entry.event === 'job/failed');
      const inside = entries.find(entry => entry.msg === 'dentro do job');
      assert.equal(failed?.job, 'daily-pulse');
      assert.equal(failed?.errorCode, 'ECONNRESET');
      assert.ok(typeof failed?.requestId === 'string' && failed.requestId.length > 0);
      assert.equal(inside?.requestId, failed?.requestId);
      assertNoSensitiveData(capture.lines().join('\n'));
    } finally {
      capture.restore();
    }
  });

  it('devolve a promise do job (o noOverlap do node-cron depende disso)', async () => {
    let finish: () => void = () => undefined;
    let settled = false;
    const running = runScheduledJob('weekly-report', () => new Promise<void>(resolve => { finish = resolve; }));
    void running.then(() => { settled = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false);
    finish();
    await running;
    assert.equal(settled, true);
  });
});
