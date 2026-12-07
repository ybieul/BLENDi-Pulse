// Testes do captureServerEvent (eventos de servidor enviados ao PostHog). Rodar com:
// pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { before, beforeEach, describe, it, mock } from 'node:test';
import { pathToFileURL } from 'node:url';

import { parseLogLine } from '../utils/logCaptureTestUtils';

// Mock de '../config/env' ANTES do import dinamico de analytics.service — garante o
// cenario de POSTHOG_API_KEY vazio independente do .env real da maquina (que o
// checkpoint exige manter vazio, mas nao pode ser a unica garantia do teste).
// CP-N0.4: o objeto é mutável para o caso "com chave" (PostHog simulado).
const fakeEnv: { POSTHOG_API_KEY?: string } = { POSTHOG_API_KEY: undefined };
mock.module('../config/env', {
  namedExports: { env: fakeEnv },
});

// CP-N0.4: PostHog simulado — a API roda como CommonJS; mocka o arquivo que
// o require resolve (o mock pelo nome do pacote pegaria a entrada ESM).
const captured: Array<{ distinctId: string; event: string; properties?: Record<string, unknown> }> = [];
class FakePostHog {
  capture(message: { distinctId: string; event: string; properties?: Record<string, unknown> }) {
    captured.push(message);
  }
}
mock.module(pathToFileURL(createRequire(__filename).resolve('posthog-node')).href, {
  namedExports: { PostHog: FakePostHog },
});

let captureServerEvent: (typeof import('./analytics.service.js'))['captureServerEvent'];

before(async () => {
  ({ captureServerEvent } = await import('./analytics.service.js'));
});

describe('captureServerEvent', () => {
  it('nao lanca erro e nao faz nada quando POSTHOG_API_KEY esta vazio', () => {
    assert.doesNotThrow(() => {
      captureServerEvent('user123', 'subscription_renewed', { product_id: 'prod_1' });
    });
    assert.equal(captured.length, 0);
  });

  it('nao lanca erro mesmo sem properties', () => {
    assert.doesNotThrow(() => {
      captureServerEvent('user123', 'subscription_expired');
    });
  });
});

describe('CP-N0.4 — captureServerEvent: só o catálogo', () => {
  const warnings: string[] = [];

  beforeEach(() => {
    fakeEnv.POSTHOG_API_KEY = 'phc_test_key';
    captured.length = 0;
    warnings.length = 0;
    mock.method(console, 'warn', (...args: unknown[]) => {
      warnings.push(parseLogLine(args)?.event ?? String(args[0]));
    });
  });

  it('evento do catálogo: sai com o mesmo nome e as propriedades permitidas', () => {
    captureServerEvent('user123', 'subscription_renewed', { product_id: 'pulse_pro_monthly:monthly', store: 'PLAY_STORE' });
    assert.deepEqual(captured, [{
      distinctId: 'user123',
      event: 'subscription_renewed',
      properties: { product_id: 'pulse_pro_monthly:monthly', store: 'PLAY_STORE' },
    }]);
  });

  it('propriedade fora da lista é descartada (e só o nome dela vai ao log)', () => {
    captureServerEvent('user123', 'subscription_expired', {
      product_id: 'pulse_pro_annual',
      ...({ email: 'pessoa@exemplo.com', weight: 80 } as Record<string, unknown>),
    });
    assert.deepEqual(captured[0]?.properties, { product_id: 'pulse_pro_annual' });
    assert.deepEqual(warnings, ['analytics/event-dropped']);
  });

  it('evento fora do catálogo não sai (tipo já recusa; aqui o caminho em tempo de execução)', () => {
    const untyped = captureServerEvent as unknown as (id: string, event: string, props?: object) => void;
    untyped('user123', 'meal_calories_logged', { calories: 500 });
    assert.equal(captured.length, 0);
    assert.deepEqual(warnings, ['analytics/event-dropped']);
  });
});
