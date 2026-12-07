// apps/api/src/config/aiPricing.config.ts
// CP-N0.4 — Preço da IA por modelo, para o custo estimado de cada chamada
// (AiUsage.costUsd) e o teto diário global (AI_DAILY_BUDGET_USD).
//
// Valores em US$ por 1 milhão de tokens, tarifa padrão paga (sem batch, sem
// cache de contexto). Tokens de raciocínio ("thinking") são cobrados como
// saída — é assim que Google, OpenAI e Anthropic cobram.
//
// Preço muda com data (o Google já anunciou aumento de alguns modelos em
// 01/01/2027): cada modelo tem uma lista de faixas com a data UTC de início,
// e vale a faixa mais recente que já começou no instante da chamada. Ao
// mudar um preço, ACRESCENTE uma faixa nova (não edite a antiga) — o
// relatório de dias passados continua certo.
//
// Fonte: https://ai.google.dev/gemini-api/docs/pricing (hoje redireciona para
// https://aistudio.google.com/docs/pricing), conferida em 07/12/2026.
//
// Modelo sem preço aqui: custo null (a linha de uso grava os tokens mesmo
// assim) e um aviso no log, uma vez por modelo por processo. Custo null não
// soma no teto diário — acrescente o preço antes de trocar AI_MODEL,
// AI_FALLBACK_MODEL ou VISION_MODEL para um modelo novo.

export interface AiModelPriceTier {
  /** Início da faixa, data UTC 'YYYY-MM-DD' (inclusive). */
  effectiveFrom: string;
  inputUsdPerMillion: number;
  /** Saída e raciocínio. */
  outputUsdPerMillion: number;
}

export interface AiModelPrice {
  tiers: readonly AiModelPriceTier[];
  source: string;
  /** false = valor a conferir na documentação oficial. */
  verified: boolean;
}

const GOOGLE_PRICING_SOURCE = 'https://aistudio.google.com/docs/pricing (conferido em 2026-12-07)';

export const AI_MODEL_PRICES: Readonly<Record<string, AiModelPrice>> = {
  // Modelo de AI_MODEL e VISION_MODEL em produção (texto e imagem, mesmo preço
  // de entrada: "$0.30 (text / image / video / audio)").
  'gemini-3.5-flash-lite': {
    tiers: [{ effectiveFrom: '2026-01-01', inputUsdPerMillion: 0.3, outputUsdPerMillion: 2.5 }],
    source: GOOGLE_PRICING_SOURCE,
    verified: true,
  },
  // Candidatos a modelo reserva (AI_FALLBACK_MODEL): preço promocional até
  // 31/12/2026 e o dobro a partir de 01/01/2027.
  'gemini-3.6-flash': {
    tiers: [
      { effectiveFrom: '2026-01-01', inputUsdPerMillion: 0.75, outputUsdPerMillion: 3.75 },
      { effectiveFrom: '2027-01-01', inputUsdPerMillion: 1.5, outputUsdPerMillion: 7.5 },
    ],
    source: GOOGLE_PRICING_SOURCE,
    verified: true,
  },
  'gemini-3.8-flash': {
    tiers: [
      { effectiveFrom: '2026-01-01', inputUsdPerMillion: 0.75, outputUsdPerMillion: 3.75 },
      { effectiveFrom: '2027-01-01', inputUsdPerMillion: 1.5, outputUsdPerMillion: 7.5 },
    ],
    source: GOOGLE_PRICING_SOURCE,
    verified: true,
  },
};

export interface AiTokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
}

/** Nome do modelo comparável com a tabela: minúsculas, sem o prefixo "models/". */
export function normalizeAiModelName(model: string): string {
  return model.trim().toLowerCase().replace(/^models\//, '');
}

export function findAiModelPrice(model: string, at: Date): AiModelPriceTier | null {
  const price = AI_MODEL_PRICES[normalizeAiModelName(model)];
  if (!price) return null;
  const day = at.toISOString().slice(0, 10);
  let current: AiModelPriceTier | null = null;
  for (const tier of price.tiers) {
    if (tier.effectiveFrom <= day && (!current || tier.effectiveFrom > current.effectiveFrom)) {
      current = tier;
    }
  }
  return current;
}

/**
 * Custo estimado em US$ de uma chamada. null quando o modelo não tem preço;
 * tokens ausentes contam como 0 (ex.: chamada que falhou antes da resposta).
 */
export function estimateAiCostUsd(model: string, usage: AiTokenUsage, at: Date): number | null {
  const tier = findAiModelPrice(model, at);
  if (!tier) return null;
  const input = usage.inputTokens ?? 0;
  const output = (usage.outputTokens ?? 0) + (usage.reasoningTokens ?? 0);
  return (input * tier.inputUsdPerMillion + output * tier.outputUsdPerMillion) / 1_000_000;
}
