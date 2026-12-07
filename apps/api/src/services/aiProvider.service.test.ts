// CP-B1 — sobrecarga do Gemini no aiProvider: até 3 tentativas em 500/503
// com espera crescente e aleatória, modelo reserva opcional (AI_FALLBACK_MODEL)
// e orçamento de tempo (janela da chamada e orçamento da requisição).
// SDK do Google e env mockados; relógio/espera/sorteio via aiProviderTiming.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseLogLine, toLegacyLogArgs } from '../utils/logCaptureTestUtils';

class FakeGoogleFetchError extends Error {
  constructor(public readonly status: number) {
    super(`[GoogleGenerativeAI Error]: [${status}] fake`);
  }
}

// texto = sucesso; número = erro HTTP do Google; objeto = sucesso com tokens
// (CP-N0.4) ou resposta cujo texto não pode ser lido (bloqueada).
type Outcome = string | number | { text?: string; usage?: Record<string, number>; blocked?: true };

// Respostas por modelo, em ordem.
let outcomesByModel: Record<string, Outcome[]> = {};
let callsByModel: Record<string, number> = {};
let modelConfigs: Array<Record<string, unknown>> = [];

class FakeGoogleGenerativeAI {
  getGenerativeModel(config: { model: string }) {
    modelConfigs.push(config);
    return {
      generateContent: async () => {
        fakeNow += callLatencyMs;
        callsByModel[config.model] = (callsByModel[config.model] ?? 0) + 1;
        const outcome = outcomesByModel[config.model]?.shift();
        if (outcome === undefined) throw new Error(`no outcome for ${config.model}`);
        if (typeof outcome === 'number') throw new FakeGoogleFetchError(outcome);
        if (typeof outcome === 'object') {
          return {
            response: {
              text: () => {
                if (outcome.blocked) throw new Error('[GoogleGenerativeAI Error]: Candidate was blocked due to SAFETY');
                return outcome.text ?? '';
              },
              usageMetadata: outcome.usage,
            },
          };
        }
        return { response: { text: () => outcome } };
      },
    };
  }
}

// A API roda como CommonJS (require → dist/index.js); o mock por nome do
// pacote resolveria a entrada ESM (dist/index.mjs) e não pegaria. Mocka o
// arquivo que o aiProvider de fato carrega.
const GOOGLE_SDK_CJS_URL = pathToFileURL(
  createRequire(__filename).resolve('@google/generative-ai')
).href;

mock.module(GOOGLE_SDK_CJS_URL, {
  namedExports: {
    GoogleGenerativeAI: FakeGoogleGenerativeAI,
    GoogleGenerativeAIFetchError: FakeGoogleFetchError,
  },
});

const fakeEnv: Record<string, string | undefined> = {};

mock.module('../config/env', {
  namedExports: { env: fakeEnv },
});

type ProviderModule = typeof import('./aiProvider.service.js');
type BudgetModule = typeof import('./aiRequestBudget.service.js');
type UsageModule = typeof import('./aiUsage.service.js');
let provider: ProviderModule;
let budget: BudgetModule;
let usage: UsageModule;

before(async () => {
  provider = await import('./aiProvider.service.js');
  budget = await import('./aiRequestBudget.service.js');
  usage = await import('./aiUsage.service.js');
});

const USER_ID = '64b7f0c2a1b2c3d4e5f60718';

/** Orçamento da requisição com a feature do Pulse AI (CP-N0.4: obrigatória). */
function withBudget<T>(budgetMs: number, operation: () => Promise<T>, feature: 'pulse_chat' | 'pantry_read' = 'pulse_chat') {
  return budget.runWithAiRequestBudget(budgetMs, operation, { feature, userId: USER_ID });
}

// CP-N0.4: linhas de custo gravadas (banco simulado) e o gasto do dia.
type UsageRow = Record<string, unknown>;
let usageRows: UsageRow[] = [];
let storedDailySpend = 0;
let dailySpendReads = 0;
let failUsageWrites = false;
let failSpendReads = false;

// Relógio falso: a espera só avança o relógio.
let fakeNow = 0;
let delays: number[] = [];
let randomValue = 0.5;
let callLatencyMs = 0;
let logLines: Array<{ text: unknown; payload: unknown; event?: string }> = [];

beforeEach(() => {
  Object.assign(fakeEnv, {
    AI_PROVIDER: 'google',
    AI_MODEL: 'primary-model',
    AI_API_KEY: 'test-key-123456',
    AI_FALLBACK_MODEL: undefined,
    VISION_PROVIDER: 'google',
    VISION_MODEL: 'vision-model',
    VISION_API_KEY: 'test-key-123456',
  });
  outcomesByModel = {};
  callsByModel = {};
  modelConfigs = [];
  fakeNow = 1_000_000;
  delays = [];
  randomValue = 0.5;
  callLatencyMs = 0;
  logLines = [];
  mock.method(provider.aiProviderTiming, 'now', () => fakeNow);
  // CP-L1: o orçamento da requisição usa o mesmo relógio falso (determinístico).
  mock.method(budget.aiRequestBudgetClock, 'now', () => fakeNow);
  mock.method(provider.aiProviderTiming, 'random', () => randomValue);
  mock.method(provider.aiProviderTiming, 'delay', async (ms: number) => {
    delays.push(ms);
    fakeNow += ms;
  });
  for (const level of ['info', 'warn', 'error'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      const [text, payload] = toLegacyLogArgs(args);
      logLines.push({ text, payload, event: parseLogLine(args)?.event });
    });
  }
  // CP-N0.4: custo da IA sem banco.
  usage.resetAiUsageState();
  usageRows = [];
  storedDailySpend = 0;
  dailySpendReads = 0;
  failUsageWrites = false;
  failSpendReads = false;
  mock.method(usage.aiUsageClock, 'now', () => fakeNow);
  mock.method(usage.aiUsageSink, 'writeUsage', async (row: UsageRow) => {
    if (failUsageWrites) throw new Error('db down');
    usageRows.push(row);
  });
  mock.method(usage.aiUsageSink, 'incrementDailySpend', async (_day: string, costUsd: number | null) => {
    storedDailySpend += costUsd ?? 0;
  });
  mock.method(usage.aiUsageSink, 'readDailySpend', async () => {
    dailySpendReads += 1;
    if (failSpendReads) throw new Error('db down');
    return storedDailySpend;
  });
});

afterEach(() => {
  mock.restoreAll();
});

const REQUEST = {
  systemPrompt: 'SECRET SYSTEM PROMPT',
  messages: [{ role: 'user' as const, content: 'SECRET USER MESSAGE' }],
};

describe('aiProvider — sobrecarga do Gemini (CP-B1)', () => {
  it('503 → sucesso na 2ª tentativa, depois de ~1 s', async () => {
    outcomesByModel = { 'primary-model': [503, '{"ok":true}'] };

    const response = await provider.callAi(REQUEST);

    assert.equal(response.content, '{"ok":true}');
    assert.equal(response.model, 'primary-model');
    assert.equal(response.fromFallback, false);
    assert.equal(callsByModel['primary-model'], 2);
    assert.deepEqual(delays, [1_000]);
  });

  it('503 três vezes → erro, com esperas crescentes (~1 s e ~3 s) e sem 4ª tentativa', async () => {
    outcomesByModel = { 'primary-model': [503, 503, 503, '{"never":true}'] };

    await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);

    assert.equal(callsByModel['primary-model'], 3);
    assert.deepEqual(delays, [1_000, 3_000]);
  });

  it('espera aleatória: ±25% em volta da base', async () => {
    randomValue = 0; // -25%
    outcomesByModel = { 'primary-model': [500, 503, '{"ok":true}'] };
    await provider.callAi(REQUEST);
    assert.deepEqual(delays, [750, 2_250]);

    delays = [];
    randomValue = 1; // +25%
    outcomesByModel = { 'primary-model': [503, 503, '{"ok":true}'] };
    await provider.callAi(REQUEST);
    assert.deepEqual(delays, [1_250, 3_750]);
  });

  it('429 e 400 não são repetidos no mesmo modelo', async () => {
    outcomesByModel = { 'primary-model': [429] };
    await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);
    assert.equal(callsByModel['primary-model'], 1);

    outcomesByModel = { 'primary-model': [400] };
    await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);
    assert.equal(callsByModel['primary-model'], 2);
    assert.deepEqual(delays, []);
  });

  it('reserva definida: usada depois de esgotar o principal, marcada fromFallback', async () => {
    fakeEnv.AI_FALLBACK_MODEL = 'backup-model';
    outcomesByModel = { 'primary-model': [503, 503, 503], 'backup-model': ['{"backup":true}'] };

    const response = await provider.callAi(REQUEST);

    assert.equal(response.content, '{"backup":true}');
    assert.equal(response.model, 'backup-model');
    assert.equal(response.fromFallback, true);
    assert.equal(callsByModel['primary-model'], 3);
    assert.equal(callsByModel['backup-model'], 1);
    // Mesmo system prompt e config no modelo reserva.
    const backupConfig = modelConfigs.find(config => config.model === 'backup-model');
    assert.equal(backupConfig?.systemInstruction, REQUEST.systemPrompt);
    // Reserva sem thinking (senão o raciocínio come o maxOutputTokens e o JSON
    // chega cortado); o principal fica sem thinkingConfig.
    assert.deepEqual(
      (backupConfig?.generationConfig as Record<string, unknown>)?.thinkingConfig,
      { thinkingBudget: 0 }
    );
    const primaryConfig = modelConfigs.find(config => config.model === 'primary-model');
    assert.equal((primaryConfig?.generationConfig as Record<string, unknown>)?.thinkingConfig, undefined);
  });

  it('reserva definida: 429 no principal vai direto para a reserva (cota é por modelo)', async () => {
    fakeEnv.AI_FALLBACK_MODEL = 'backup-model';
    outcomesByModel = { 'primary-model': [429], 'backup-model': ['{"backup":true}'] };

    const response = await provider.callAi(REQUEST);

    assert.equal(response.fromFallback, true);
    assert.equal(callsByModel['primary-model'], 1);
  });

  it('reserva definida: falha que não é sobrecarga (400) não usa a reserva', async () => {
    fakeEnv.AI_FALLBACK_MODEL = 'backup-model';
    outcomesByModel = { 'primary-model': [400], 'backup-model': ['{"backup":true}'] };

    await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);
    assert.equal(callsByModel['backup-model'], undefined);
  });

  it('reserva definida mas o principal responde: reserva não é usada', async () => {
    fakeEnv.AI_FALLBACK_MODEL = 'backup-model';
    outcomesByModel = { 'primary-model': ['{"ok":true}'] };

    const response = await provider.callAi(REQUEST);

    assert.equal(response.fromFallback, false);
    assert.equal(callsByModel['backup-model'], undefined);
  });

  it('reserva não definida: nada muda (3 tentativas e erro, nenhum outro modelo)', async () => {
    outcomesByModel = { 'primary-model': [503, 503, 503] };

    await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);

    assert.deepEqual(Object.keys(callsByModel), ['primary-model']);
    assert.ok(modelConfigs.every(config => config.model === 'primary-model'));
  });

  it('visão: mesmas tentativas, mas nunca usa a reserva do texto', async () => {
    fakeEnv.AI_FALLBACK_MODEL = 'backup-model';
    outcomesByModel = { 'vision-model': [503, 503, 503] };

    await assert.rejects(
      provider.callVisionAi({ imageBase64: 'AAAA', mimeType: 'image/jpeg', prompt: 'p' }),
      provider.AiProviderRequestError
    );
    assert.equal(callsByModel['vision-model'], 3);
    assert.equal(callsByModel['backup-model'], undefined);
  });

  it('logs das tentativas sem prompt nem mensagem do usuário', async () => {
    fakeEnv.AI_FALLBACK_MODEL = 'backup-model';
    outcomesByModel = { 'primary-model': [503, 503, 503], 'backup-model': [503] };

    await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);

    const retryLogs = logLines.filter(line => line.text === '[aiProvider] google transient error, retrying');
    assert.deepEqual(retryLogs.map(line => line.payload), [
      { model: 'primary-model', attempt: 1, status: 503, retryDelayMs: 1_000 },
      { model: 'primary-model', attempt: 2, status: 503, retryDelayMs: 3_000 },
    ]);
    const logged = JSON.stringify(logLines);
    assert.ok(!logged.includes('SECRET'));
  });
});

describe('aiProvider — orçamento de tempo (CP-B1)', () => {
  it('sem tempo na janela para esperar + tentar: não faz a nova tentativa', async () => {
    outcomesByModel = { 'primary-model': [503, 503, '{"ok":true}'] };

    // Orçamento da requisição de 8 s: cabe a 1ª espera (1 s + 5 s mínimos),
    // não cabe a 2ª (já gastos ~1 s; 3 s + 5 s > ~7 s restantes).
    await withBudget(8_000, async () => {
      await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);
    });

    assert.equal(callsByModel['primary-model'], 2);
    assert.deepEqual(delays, [1_000]);
    assert.ok(logLines.some(line => line.text === '[aiProvider] google retry skipped, not enough time left'));
  });

  it('orçamento da requisição esgotado: a chamada nem começa', async () => {
    outcomesByModel = { 'primary-model': ['{"ok":true}'] };

    await withBudget(4_000, async () => {
      await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);
    });

    assert.equal(callsByModel['primary-model'], undefined);
  });

  it('sem orçamento de requisição: a janela é o timeout padrão da chamada (30 s)', async () => {
    outcomesByModel = { 'primary-model': [503, 503, '{"ok":true}'] };

    const response = await provider.callAi(REQUEST);

    assert.equal(response.content, '{"ok":true}');
    assert.equal(callsByModel['primary-model'], 3);
  });

  it('reserva só se ainda couber na janela', async () => {
    fakeEnv.AI_FALLBACK_MODEL = 'backup-model';

    // 8 s, chamadas instantâneas: 1ª espera cabe (1 + 5 ≤ 8), a 2ª não
    // (1 + 3 + 5 > 8) — mas a reserva cabe (1 + 5 ≤ 8) e roda.
    outcomesByModel = { 'primary-model': [503, 503], 'backup-model': ['{"backup":true}'] };
    await withBudget(8_000, async () => {
      const response = await provider.callAi(REQUEST);
      assert.equal(response.fromFallback, true);
    });
    assert.equal(callsByModel['primary-model'], 2);

    // 12 s, cada chamada leva 1,5 s: as 3 tentativas cabem (a 3ª começa em
    // 7 s), mas depois dela (8,5 s) não sobram os 5 s mínimos para a reserva.
    callsByModel = {};
    delays = [];
    callLatencyMs = 1_500;
    outcomesByModel = { 'primary-model': [503, 503, 503], 'backup-model': ['{"backup":true}'] };
    await withBudget(12_000, async () => {
      await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);
    });
    assert.equal(callsByModel['primary-model'], 3);
    assert.equal(callsByModel['backup-model'], undefined);
  });
});

// CP-B5.2: o 429 de cota do Gemini continua virando "IA indisponível" para o
// app, mas o log ganha um código interno próprio (ai/quota-exceeded).
describe('aiProvider — código interno da falha (CP-B5.2)', () => {
  function failureLogs(text: string) {
    return logLines.filter(line => line.text === text).map(line => line.payload as Record<string, unknown>);
  }

  it('429 (cota): mesmo erro para quem chama, log com ai/quota-exceeded e sem conteúdo', async () => {
    outcomesByModel = { 'primary-model': [429] };

    const error = await provider.callAi(REQUEST).then(
      () => assert.fail('deveria falhar'),
      (caught: unknown) => caught
    );

    assert.ok(error instanceof provider.AiProviderRequestError);
    assert.equal((error as InstanceType<typeof provider.AiProviderRequestError>).code, 'ai/quota-exceeded');
    const [log] = failureLogs('[aiProvider] request failed');
    assert.equal(log.code, 'ai/quota-exceeded');
    const serialized = JSON.stringify(logLines);
    assert.ok(!serialized.includes('SECRET SYSTEM PROMPT'));
    assert.ok(!serialized.includes('SECRET USER MESSAGE'));
  });

  it('503 esgotado e 400: ai/unavailable', async () => {
    outcomesByModel = { 'primary-model': [503, 503, 503] };
    await assert.rejects(provider.callAi(REQUEST), (error: unknown) => (
      error instanceof provider.AiProviderRequestError && error.code === 'ai/unavailable'
    ));

    logLines = [];
    outcomesByModel = { 'primary-model': [400] };
    await assert.rejects(provider.callAi(REQUEST), provider.AiProviderRequestError);
    assert.equal(failureLogs('[aiProvider] request failed')[0].code, 'ai/unavailable');
  });

  it('visão (Pantry): 429 também sai com ai/quota-exceeded no log', async () => {
    outcomesByModel = { 'vision-model': [429] };

    await assert.rejects(
      provider.callVisionAi({ imageBase64: 'aGVsbG8=', mimeType: 'image/jpeg', prompt: 'SECRET SYSTEM PROMPT' }),
      (error: unknown) => error instanceof provider.AiProviderRequestError && error.code === 'ai/quota-exceeded'
    );
    assert.equal(failureLogs('[aiProvider] vision request failed')[0].code, 'ai/quota-exceeded');
    assert.ok(!JSON.stringify(logLines).includes('SECRET SYSTEM PROMPT'));
  });

  it('classifyAiFailure: só o status 429 é cota (OpenAI/Anthropic também expõem status)', () => {
    assert.equal(provider.classifyAiFailure({ status: 429 }), 'ai/quota-exceeded');
    assert.equal(provider.classifyAiFailure({ status: 503 }), 'ai/unavailable');
    assert.equal(provider.classifyAiFailure(new Error('timeout')), 'ai/unavailable');
    assert.equal(provider.classifyAiFailure(undefined), 'ai/unavailable');
  });
});

// ─── CP-N0.4 — custo de cada chamada ao provedor (AiUsage) ───────────────────

const DEC_7_NOON = Date.parse('2026-12-07T12:00:00Z');
const PRICED_MODEL = 'gemini-3.5-flash-lite';
const TOKENS = { promptTokenCount: 2_400, candidatesTokenCount: 600, thoughtsTokenCount: 0 };

function eventsLogged(event: string) {
  return logLines.filter(line => line.event === event);
}

describe('aiProvider — registro de custo (CP-N0.4)', () => {
  beforeEach(() => {
    fakeNow = DEC_7_NOON;
    fakeEnv.AI_MODEL = PRICED_MODEL;
  });

  it('sucesso: uma linha com feature, usuário, tokens, custo e latência — sem conteúdo', async () => {
    callLatencyMs = 1_200;
    outcomesByModel = { [PRICED_MODEL]: [{ text: '{"ok":true}', usage: TOKENS }] };

    await withBudget(55_000, () => provider.callAi(REQUEST));
    await usage.flushAiUsageWrites();

    assert.equal(usageRows.length, 1);
    const [row] = usageRows;
    assert.equal(row.feature, 'pulse_chat');
    assert.equal(String(row.userId), USER_ID);
    assert.equal(row.kind, 'text');
    assert.equal(row.provider, 'google');
    assert.equal(row.model, PRICED_MODEL);
    assert.equal(row.fromFallback, false);
    assert.equal(row.attempt, 1);
    assert.equal(row.inputTokens, 2_400);
    assert.equal(row.outputTokens, 600);
    assert.equal(row.reasoningTokens, 0);
    assert.ok(Math.abs((row.costUsd as number) - 0.00222) < 1e-9);
    assert.equal(row.latencyMs, 1_200);
    assert.equal(row.outcome, 'ok');
    assert.ok(Math.abs(storedDailySpend - 0.00222) < 1e-9);
    const serialized = JSON.stringify(usageRows);
    assert.ok(!serialized.includes('SECRET'));
    assert.ok(!serialized.includes('"ok":true'));
  });

  it('novas tentativas e modelo reserva: uma linha por chamada real', async () => {
    fakeEnv.AI_FALLBACK_MODEL = 'gemini-3.8-flash';
    outcomesByModel = {
      [PRICED_MODEL]: [503, 503, 503],
      'gemini-3.8-flash': [{ text: '{"backup":true}', usage: { promptTokenCount: 100, candidatesTokenCount: 50 } }],
    };

    const response = await withBudget(55_000, () => provider.callAi(REQUEST));
    await usage.flushAiUsageWrites();

    assert.equal(response.fromFallback, true);
    assert.deepEqual(
      usageRows.map(row => [row.model, row.attempt, row.fromFallback, row.outcome]),
      [
        [PRICED_MODEL, 1, false, 'error'],
        [PRICED_MODEL, 2, false, 'error'],
        [PRICED_MODEL, 3, false, 'error'],
        ['gemini-3.8-flash', 1, true, 'ok'],
      ],
    );
    assert.equal(usageRows[0].costUsd, 0);
    assert.equal(usageRows[0].inputTokens, null);
  });

  it('429 do provedor: outcome provider_quota', async () => {
    outcomesByModel = { [PRICED_MODEL]: [429] };
    await assert.rejects(withBudget(55_000, () => provider.callAi(REQUEST)), provider.AiProviderRequestError);
    await usage.flushAiUsageWrites();
    assert.equal(usageRows[0].outcome, 'provider_quota');
  });

  it('resposta cobrada mas ilegível (bloqueada): outcome error com os tokens', async () => {
    outcomesByModel = { [PRICED_MODEL]: [{ blocked: true, usage: TOKENS }] };
    await assert.rejects(withBudget(55_000, () => provider.callAi(REQUEST)), provider.AiProviderRequestError);
    await usage.flushAiUsageWrites();
    assert.equal(usageRows.length, 1);
    assert.equal(usageRows[0].outcome, 'error');
    assert.equal(usageRows[0].inputTokens, 2_400);
    assert.ok((usageRows[0].costUsd as number) > 0);
  });

  it('visão do Pantry: kind vision e feature pantry_read', async () => {
    fakeEnv.VISION_MODEL = PRICED_MODEL;
    outcomesByModel = { [PRICED_MODEL]: [{ text: '{"ingredients":[]}', usage: TOKENS }] };

    await withBudget(
      30_000,
      () => provider.callVisionAi({ imageBase64: 'aGVsbG8=', mimeType: 'image/jpeg', prompt: 'SECRET SYSTEM PROMPT' }),
      'pantry_read',
    );
    await usage.flushAiUsageWrites();

    assert.equal(usageRows[0].kind, 'vision');
    assert.equal(usageRows[0].feature, 'pantry_read');
    assert.ok(!JSON.stringify(usageRows).includes('aGVsbG8='));
  });

  it('chamada fora de um orçamento (sem feature): grava unknown e loga aviso', async () => {
    outcomesByModel = { [PRICED_MODEL]: ['{"ok":true}'] };
    await provider.callAi(REQUEST);
    await usage.flushAiUsageWrites();
    assert.equal(usageRows[0].feature, 'unknown');
    assert.equal(usageRows[0].userId, undefined);
    assert.equal(eventsLogged('ai/usage-unattributed').length, 1);
  });

  it('modelo sem preço: custo null e aviso uma vez por modelo', async () => {
    fakeEnv.AI_MODEL = 'modelo-sem-preco';
    outcomesByModel = { 'modelo-sem-preco': ['{"a":1}', '{"b":2}'] };
    await withBudget(55_000, () => provider.callAi(REQUEST));
    await withBudget(55_000, () => provider.callAi(REQUEST));
    await usage.flushAiUsageWrites();
    assert.deepEqual(usageRows.map(row => row.costUsd), [null, null]);
    assert.equal(eventsLogged('ai/price-missing').length, 1);
  });

  it('falha ao gravar o uso não derruba a chamada (só log)', async () => {
    failUsageWrites = true;
    outcomesByModel = { [PRICED_MODEL]: ['{"ok":true}'] };
    const response = await withBudget(55_000, () => provider.callAi(REQUEST));
    await usage.flushAiUsageWrites();
    assert.equal(response.content, '{"ok":true}');
    assert.equal(eventsLogged('ai/usage-write-failed').length, 1);
  });
});

// ─── CP-N0.4 — teto diário global (AI_DAILY_BUDGET_USD) ──────────────────────

describe('aiProvider — teto diário global (CP-N0.4)', () => {
  beforeEach(() => {
    fakeNow = DEC_7_NOON;
    fakeEnv.AI_MODEL = PRICED_MODEL;
    fakeEnv.VISION_MODEL = PRICED_MODEL;
  });

  afterEach(() => {
    delete fakeEnv.AI_DAILY_BUDGET_USD;
  });

  function setBudget(value: number) {
    (fakeEnv as Record<string, unknown>).AI_DAILY_BUDGET_USD = value;
  }

  it('sem a variável: não bloqueia e nem lê o gasto do banco', async () => {
    storedDailySpend = 1_000_000;
    outcomesByModel = { [PRICED_MODEL]: ['{"ok":true}'] };
    await withBudget(55_000, () => provider.callAi(REQUEST));
    assert.equal(dailySpendReads, 0);
    assert.equal(callsByModel[PRICED_MODEL], 1);
  });

  it('abaixo do teto: chama normalmente', async () => {
    setBudget(10);
    storedDailySpend = 5;
    outcomesByModel = { [PRICED_MODEL]: ['{"ok":true}'] };
    const response = await withBudget(55_000, () => provider.callAi(REQUEST));
    assert.equal(response.content, '{"ok":true}');
    assert.equal(eventsLogged('ai/budget-warning').length, 0);
  });

  it('no teto: não chama o provedor, falha como IA indisponível e grava budget_blocked (custo 0)', async () => {
    setBudget(10);
    storedDailySpend = 10;
    outcomesByModel = { [PRICED_MODEL]: ['{"never":true}', '{"never":true}'] };

    for (let i = 0; i < 2; i += 1) {
      await assert.rejects(withBudget(55_000, () => provider.callAi(REQUEST)), (error: unknown) => (
        error instanceof provider.AiProviderRequestError && error.code === 'ai/unavailable'
      ));
    }
    await assert.rejects(
      withBudget(30_000, () => provider.callVisionAi({ imageBase64: 'aGVsbG8=', mimeType: 'image/jpeg', prompt: 'p' }), 'pantry_read'),
      provider.AiProviderRequestError,
    );
    await usage.flushAiUsageWrites();

    assert.equal(callsByModel[PRICED_MODEL], undefined);
    assert.deepEqual(usageRows.map(row => [row.outcome, row.costUsd, row.feature]), [
      ['budget_blocked', 0, 'pulse_chat'],
      ['budget_blocked', 0, 'pulse_chat'],
      ['budget_blocked', 0, 'pantry_read'],
    ]);
    assert.equal(storedDailySpend, 10, 'bloqueio não soma no gasto');
    assert.equal(eventsLogged('ai/budget-exceeded').length, 1, 'uma vez por dia por processo');
    assert.equal(eventsLogged('ai/provider-failure').length, 0);
  });

  it('aviso de 80% sai uma vez só', async () => {
    setBudget(10);
    storedDailySpend = 8.5;
    outcomesByModel = { [PRICED_MODEL]: ['{"a":1}', '{"b":2}', '{"c":3}'] };
    for (let i = 0; i < 3; i += 1) await withBudget(55_000, () => provider.callAi(REQUEST));
    assert.equal(eventsLogged('ai/budget-warning').length, 1);
    assert.equal(callsByModel[PRICED_MODEL], 3);
  });

  it('o gasto deste processo conta na hora, sem esperar a releitura do banco', async () => {
    setBudget(0.002);
    outcomesByModel = { [PRICED_MODEL]: [{ text: '{"a":1}', usage: TOKENS }, '{"never":true}'] };
    await withBudget(55_000, () => provider.callAi(REQUEST)); // custa ~0,00222
    await assert.rejects(withBudget(55_000, () => provider.callAi(REQUEST)), provider.AiProviderRequestError);
    assert.equal(callsByModel[PRICED_MODEL], 1);
    assert.equal(dailySpendReads, 1);
  });

  it('cache de 30 s: relê o banco só depois do prazo (outro processo gastou)', async () => {
    setBudget(10);
    outcomesByModel = { [PRICED_MODEL]: ['{"a":1}', '{"b":2}', '{"never":true}'] };
    await withBudget(55_000, () => provider.callAi(REQUEST));
    storedDailySpend = 50; // outro processo passou do teto
    fakeNow += 10_000;
    await withBudget(55_000, () => provider.callAi(REQUEST)); // ainda no cache: passa
    assert.equal(dailySpendReads, 1);

    fakeNow += 25_000; // passou de 30 s: relê em segundo plano
    await withBudget(55_000, () => provider.callAi(REQUEST)).catch(() => undefined);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(dailySpendReads, 2);
    await assert.rejects(withBudget(55_000, () => provider.callAi(REQUEST)), provider.AiProviderRequestError);
  });

  it('virada do dia UTC: o gasto zera', async () => {
    setBudget(10);
    storedDailySpend = 10;
    outcomesByModel = { [PRICED_MODEL]: ['{"ok":true}'] };
    await assert.rejects(withBudget(55_000, () => provider.callAi(REQUEST)), provider.AiProviderRequestError);

    storedDailySpend = 0; // documento do dia novo
    fakeNow = Date.parse('2026-12-08T00:00:01Z');
    const response = await withBudget(55_000, () => provider.callAi(REQUEST));
    assert.equal(response.content, '{"ok":true}');
  });

  it('falha ao ler o gasto: libera (não bloqueia a IA por falha do banco)', async () => {
    setBudget(10);
    failSpendReads = true;
    outcomesByModel = { [PRICED_MODEL]: ['{"ok":true}'] };
    const response = await withBudget(55_000, () => provider.callAi(REQUEST));
    assert.equal(response.content, '{"ok":true}');
    assert.equal(eventsLogged('ai/budget-read-failed').length, 1);
  });
});
