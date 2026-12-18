// CP-N0.1 — Redator único de log/monitoramento (API e app).
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { REDACTED, isSensitiveFieldName, redactSensitiveFields, redactSensitiveText } from './logRedaction';

const EMAIL = 'pessoa.real@exemplo.com';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJh';
const BASE64 = 'iVBORw0KGgoAAAANSUhEUgAA'.repeat(10);
const SECRETS = [EMAIL, 'eyJhbGci', 'c2lnbmF0dXJh', BASE64.slice(0, 40), 'abc123', 's3cr3t', 'sk_live_9f8e7d', 'amendoim', 'vegano'];

function assertClean(output: unknown): void {
  const text = JSON.stringify(output);
  for (const secret of SECRETS) {
    assert.equal(text.includes(secret), false, `vazou: ${secret} em ${text}`);
  }
}

describe('CP-N0.1 — redactSensitiveText', () => {
  it('mascara e-mail, JWT, Bearer, push token, credencial de URI, base64 e query', () => {
    const text = [
      `user ${EMAIL}`,
      `Authorization: Bearer ${JWT}`,
      'ExponentPushToken[abc123]',
      'mongodb+srv://admin:s3cr3t@cluster0.mongodb.net/db',
      `data:image/jpeg;base64,${BASE64}`,
      `raw ${BASE64}`,
      'GET /blend-logs?email=x%40y.com&from=2026-01-01',
      'api_key=sk_live_9f8e7d',
    ].join('\n');

    const redacted = redactSensitiveText(text);
    assertClean(redacted);
    assert.match(redacted, /\[email\]/);
    assert.match(redacted, /\?\[query\]/);
    assert.match(redacted, /\[base64\]/);
  });

  it('mantém o que é útil para diagnóstico (nome do erro, rota, linha do stack)', () => {
    const stack = 'TypeError: Cannot read property \'x\' of undefined\n    at HomeScreen (index.android.bundle:1:23456)';
    assert.equal(redactSensitiveText(stack), stack);
    assert.equal(redactSensitiveText('GET /blend-logs/:id 500'), 'GET /blend-logs/:id 500');
    // Caminho absoluto longo no stack (base64 também usa "/"): fica.
    const frame = '    at handler (/Users/dev/Documents/BLENDi-Pulse/apps/api/src/middlewares/errorHandler.test.ts:31:11)';
    assert.equal(redactSensitiveText(frame), frame);
  });

  it('corta no tamanho pedido', () => {
    const out = redactSensitiveText('a'.repeat(10) + ' ' + 'b'.repeat(50), { maxLength: 20 });
    assert.equal(out, `${'a'.repeat(10)} ${'b'.repeat(9)}…[truncated]`);
  });
});

describe('CP-N0.1 — redactSensitiveFields', () => {
  it('troca o valor de campos pessoais e de saúde, em qualquer profundidade', () => {
    const input = {
      area: 'api',
      status: 500,
      email: EMAIL,
      user: { allergies: ['amendoim'], dietaryPreferences: ['vegano'], weight: 80, height: 180, birthDate: '1990-01-01' },
      request: { headers: { Authorization: `Bearer ${JWT}` }, body: { message: 'tenho alergia a amendoim' } },
      messages: [{ role: 'user', content: 'sou vegano' }],
      imageBase64: BASE64,
      refresh_token: 'abc123',
      foods: ['amendoim'],
      note: `falha para ${EMAIL}`,
    };

    const out = redactSensitiveFields(input);
    assertClean(out);
    assert.equal(out.area, 'api');
    assert.equal(out.status, 500);
    assert.equal(out.email, REDACTED);
    assert.equal(out.user.allergies as unknown, REDACTED);
    assert.equal(out.request as unknown, REDACTED);
    assert.equal(out.note, 'falha para [email]');
    // O original não muda.
    assert.equal(input.email, EMAIL);
  });

  it('allowKeys libera um campo (ex.: token do projeto no PostHog)', () => {
    const out = redactSensitiveFields({ token: 'phc_projeto', accessToken: 'abc123' }, { allowKeys: ['token'] });
    assert.deepEqual(out, { token: 'phc_projeto', accessToken: REDACTED });
  });

  it('não quebra com ciclo, Error, Date, função e profundidade', () => {
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    const deep = { l1: { l2: { l3: { l4: { l5: { l6: 'fundo' } } } } } };
    const out = redactSensitiveFields({
      cyclic,
      err: new Error(`falhou para ${EMAIL}`),
      when: new Date('2026-12-07T00:00:00Z'),
      fn: () => 1,
      deep,
      list: Array.from({ length: 30 }, (_v, i) => i),
    });

    assert.equal((out.cyclic as Record<string, unknown>).self, '[circular]');
    assert.deepEqual(out.err, { name: 'Error', message: 'falhou para [email]' });
    assert.equal(out.when, '2026-12-07T00:00:00.000Z');
    assert.equal('fn' in out, false);
    assert.match(JSON.stringify(out.deep), /\[depth\]/);
    assert.equal((out.list as unknown[]).length, 21);
  });

  it('isSensitiveFieldName ignora caixa, "_" e "-" e pega sufixos', () => {
    for (const key of ['Email', 'dietary_preferences', 'birth-date', 'pushToken', 'X_API_KEY', 'userEmail', 'clientSecret']) {
      assert.equal(isSensitiveFieldName(key), true, key);
    }
    for (const key of ['status', 'area', 'requestId', 'errorName', 'errorCode', 'route', 'durationMs', 'code']) {
      assert.equal(isSensitiveFieldName(key), false, key);
    }
  });
});

describe('CP-N1.1 — campos do registro de refeição e da meta do dia', () => {
  it('registro, itens, totais, quantidade e metas saem como [redacted]', () => {
    for (const key of [
      'foodLog', 'foodItems', 'totals', 'quantity', 'resolvedGrams', 'resolvedMl', 'dailyTarget',
      'dailyCalorieTarget', 'dailyProteinTarget', 'dailyCarbTarget', 'dailyFatTarget', 'dailyHydrationTarget',
    ]) {
      assert.equal(isSensitiveFieldName(key), true, key);
    }
    const output = redactSensitiveFields({
      foodLog: { items: [{ name: 'Pão secreto', calories: 250 }] },
      totals: { calories: 250 },
      itemCount: 1,
      mealSlot: 'lunch',
    });
    const text = JSON.stringify(output);
    assert.equal(text.includes('Pão secreto'), false);
    assert.equal(text.includes('250'), false);
    // Contagens e códigos continuam visíveis.
    assert.equal((output as { itemCount: number }).itemCount, 1);
    assert.equal((output as { mealSlot: string }).mealSlot, 'lunch');
  });
});

describe('CP-N3.4 — corpo, consentimento, onboarding e metas (C12)', () => {
  const KEYS = [
    'biologicalSex', 'activityLevel', 'weightGoal', 'weightHistory', 'imc', 'hasRealBodyProfile',
    'alcoholAgeConfirmed', 'healthDataConsent', 'planFollowing', 'onboardingCompletedAt', 'manualTargets',
    'floorConfirmedFor', 'floorConfirmedAt', 'isMinor', 'minor', 'birthDateSetAt', 'calorieFloor', 'maintenanceKcal',
  ];

  it('os nomes novos são sensíveis (em qualquer caixa, com "_" ou "-")', () => {
    for (const key of KEYS) {
      assert.equal(isSensitiveFieldName(key), true, key);
      assert.equal(isSensitiveFieldName(key.toUpperCase()), true, key.toUpperCase());
      const snake = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      assert.equal(isSensitiveFieldName(snake), true, snake);
    }
    assert.equal(isSensitiveFieldName('biological-sex'), true);
  });

  it('valores saem como [redacted]; códigos e contagens continuam visíveis', () => {
    const output = redactSensitiveFields({
      user: {
        biologicalSex: 'female',
        weightHistory: [{ weight: 71.3 }],
        manualTargets: { calories: 1137 },
        healthDataConsent: { status: 'declined' },
        isMinor: true,
        calorieFloor: 1200,
        maintenanceKcal: 2311,
      },
      warningCodes: ['belowFloor'],
      cleared: 3,
    });
    const text = JSON.stringify(output);
    for (const secret of ['female', '71.3', '1137', 'declined', '1200', '2311']) {
      assert.equal(text.includes(secret), false, `vazou: ${secret}`);
    }
    assert.deepEqual((output as { warningCodes: string[] }).warningCodes, ['belowFloor']);
    assert.equal((output as { cleared: number }).cleared, 3);
  });

  it('não pega campos de diagnóstico parecidos', () => {
    for (const key of ['status', 'errorCode', 'requestId', 'route', 'onboardingStatus', 'warningCodes', 'minorVersion']) {
      assert.equal(isSensitiveFieldName(key), false, key);
    }
  });
});
