// CP-N0.4 — Tabela de preço da IA e custo estimado por chamada.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AI_MODEL_PRICES, estimateAiCostUsd, findAiModelPrice, normalizeAiModelName } from './aiPricing.config';

const DEC_2026 = new Date('2026-12-07T12:00:00Z');

describe('CP-N0.4 — preço da IA', () => {
  it('gemini-3.5-flash-lite: entrada 0,30 e saída 2,50 por milhão (conferido)', () => {
    const tier = findAiModelPrice('gemini-3.5-flash-lite', DEC_2026);
    assert.deepEqual(tier && { input: tier.inputUsdPerMillion, output: tier.outputUsdPerMillion }, {
      input: 0.3,
      output: 2.5,
    });
    assert.equal(AI_MODEL_PRICES['gemini-3.5-flash-lite']?.verified, true);
  });

  it('raciocínio é cobrado como saída', () => {
    const cost = estimateAiCostUsd(
      'gemini-3.5-flash-lite',
      { inputTokens: 1_000_000, outputTokens: 500_000, reasoningTokens: 500_000 },
      DEC_2026,
    );
    assert.equal(cost, 0.3 + 2.5);
  });

  it('chamada típica do Pulse AI (~2.400 de entrada, ~600 de saída) custa ~US$ 0,0022', () => {
    const cost = estimateAiCostUsd(
      'gemini-3.5-flash-lite',
      { inputTokens: 2_400, outputTokens: 600, reasoningTokens: 0 },
      DEC_2026,
    );
    assert.ok(cost !== null && Math.abs(cost - 0.00222) < 1e-9, String(cost));
  });

  it('modelo sem preço: null', () => {
    assert.equal(estimateAiCostUsd('modelo-novo', { inputTokens: 10, outputTokens: 10, reasoningTokens: 0 }, DEC_2026), null);
  });

  it('tokens ausentes contam como 0', () => {
    assert.equal(
      estimateAiCostUsd('gemini-3.5-flash-lite', { inputTokens: null, outputTokens: null, reasoningTokens: null }, DEC_2026),
      0,
    );
  });

  it('nome normalizado: maiúsculas e prefixo models/', () => {
    assert.equal(normalizeAiModelName(' models/Gemini-3.5-Flash-Lite '), 'gemini-3.5-flash-lite');
    assert.ok(findAiModelPrice('models/gemini-3.5-flash-lite', DEC_2026));
  });

  it('faixa por data: vale a mais recente já iniciada (aumento de 01/01/2027)', () => {
    assert.equal(findAiModelPrice('gemini-3.8-flash', new Date('2026-12-31T23:59:59Z'))?.inputUsdPerMillion, 0.75);
    assert.equal(findAiModelPrice('gemini-3.8-flash', new Date('2027-01-01T00:00:00Z'))?.inputUsdPerMillion, 1.5);
    assert.equal(findAiModelPrice('gemini-3.8-flash', new Date('2025-06-01T00:00:00Z')), null);
  });

  it('tabela coerente: faixas com data válida, sem repetição e preços positivos', () => {
    for (const [model, price] of Object.entries(AI_MODEL_PRICES)) {
      assert.equal(model, normalizeAiModelName(model), `${model} fora do formato normalizado`);
      const days = price.tiers.map(tier => tier.effectiveFrom);
      assert.equal(new Set(days).size, days.length, model);
      for (const tier of price.tiers) {
        assert.match(tier.effectiveFrom, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(tier.inputUsdPerMillion > 0 && tier.outputUsdPerMillion > 0, model);
      }
      assert.ok(price.source.length > 0);
    }
  });
});
