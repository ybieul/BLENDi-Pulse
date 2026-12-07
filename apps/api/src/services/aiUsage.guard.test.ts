// CP-N0.4 — Guardas do registro de custo da IA:
//   • a linha AiUsage não tem (nem ganha) campo de conteúdo;
//   • as chamadas de IA de hoje são as 9 conhecidas, todas dentro de um
//     orçamento com feature (a conferência em tempo de execução está no fim
//     de cada teste de controller — aiAttributionProbe.ts).
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

import { isSensitiveFieldName } from '@blendi/shared';

import { AiDailySpendModel } from '../models/AiDailySpend';
import { AiUsageModel } from '../models/AiUsage';
import { UsageCounterModel } from '../models/UsageCounter';

const SRC = join(__dirname, '..');

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return listSourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('CP-N0.4 — AiUsage sem conteúdo', () => {
  it('campos da linha: lista fechada, nenhum com nome de conteúdo/dado pessoal', () => {
    const paths = Object.keys(AiUsageModel.schema.paths).filter(path => path !== '_id').sort();
    assert.deepEqual(paths, [
      'attempt', 'costUsd', 'createdAt', 'feature', 'fromFallback', 'inputTokens', 'kind', 'latencyMs', 'model',
      'outcome', 'outputTokens', 'provider', 'reasoningTokens', 'requestId', 'userId',
    ]);
    for (const model of [AiUsageModel, AiDailySpendModel, UsageCounterModel]) {
      for (const path of Object.keys(model.schema.paths)) {
        assert.equal(isSensitiveFieldName(path), false, `${model.modelName}.${path}`);
      }
    }
  });

  it('TTL de 13 meses no AiUsage', () => {
    const ttl = AiUsageModel.schema.indexes().find(([fields]) => 'createdAt' in fields && Object.keys(fields).length === 1);
    assert.equal(ttl?.[1].expireAfterSeconds, 396 * 24 * 60 * 60);
  });
});

describe('CP-N0.4 — pontos de chamada da IA', () => {
  it('callAi/callVisionAi só nos controllers do Pulse AI e do Pantry (9 chamadas)', () => {
    const sites: string[] = [];
    for (const path of listSourceFiles(SRC)) {
      const file = relative(SRC, path);
      if (file === 'services/aiProvider.service.ts' || file === 'controllers/aiAttributionProbe.ts') continue;
      readFileSync(path, 'utf8').split('\n').forEach(line => {
        if (/\b(callAi|callVisionAi)\(/.test(line) && !/^\s*(\/\/|\*)/.test(line)) sites.push(file);
      });
    }
    const counts = sites.reduce<Record<string, number>>((acc, file) => ({ ...acc, [file]: (acc[file] ?? 0) + 1 }), {});
    // Chamada nova de IA: abra o orçamento com a feature (runWithAiRequestBudget)
    // no controller, cubra o caminho num teste com aiAttributionProbe e
    // atualize esta contagem.
    assert.deepEqual(counts, {
      'controllers/pantryScanner.controller.ts': 8,
      'controllers/pulseAi.controller.ts': 1,
    });
  });

  it('todo orçamento de IA é aberto com uma feature', () => {
    for (const path of listSourceFiles(SRC)) {
      const code = readFileSync(path, 'utf8');
      const opens = code.split('runWithAiRequestBudget(').length - 1;
      if (opens === 0 || path.endsWith('aiRequestBudget.service.ts')) continue;
      const features = (code.match(/\{ feature: '[a-z_]+'/g) ?? []).length;
      assert.equal(features, opens, relative(SRC, path));
    }
  });
});
