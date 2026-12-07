// CP-N0.4 — Apoio aos testes dos controllers de IA (não é um arquivo de
// teste): embrulha o callAi/callVisionAi simulado e anota a feature e a conta
// do contexto da requisição em cada chamada. No fim do arquivo de teste,
// assertAttributed confere que TODA chamada de IA feita pelos cenários (chat,
// leitura, geração e todas as novas tentativas) saiu com a feature certa e
// com userId — é o que garante que nenhuma linha de custo vira 'unknown'.
import assert from 'node:assert/strict';

import type { AiFeature } from '@blendi/shared';

import { getAiCallAttribution, type AiCallAttribution } from '../services/aiRequestBudget.service';

type ProbedFunction = 'callAi' | 'callVisionAi';

export function createAiAttributionProbe() {
  const seen: Array<{ fn: ProbedFunction; attribution: AiCallAttribution | null }> = [];

  return {
    seen,
    wrap<A extends unknown[], R>(fn: ProbedFunction, implementation: (...args: A) => R): (...args: A) => R {
      return (...args: A) => {
        seen.push({ fn, attribution: getAiCallAttribution() });
        return implementation(...args);
      };
    },
    assertAttributed(expected: Partial<Record<ProbedFunction, AiFeature>>): void {
      for (const { fn, attribution } of seen) {
        assert.ok(attribution, `${fn} chamado fora de runWithAiRequestBudget (custo sairia como 'unknown')`);
        assert.equal(attribution.feature, expected[fn], `${fn} com a feature errada`);
        assert.ok(attribution.userId, `${fn} sem userId no contexto`);
      }
    },
  };
}
