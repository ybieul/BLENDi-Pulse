// packages/shared/src/aiFeatures.ts
// CP-N0.4 — Lista FECHADA das funções que chamam a IA. Cada chamada ao
// provedor grava uma linha de custo (AiUsage, na API) com a feature que a
// originou; a feature vem do contexto da requisição, aberto pelo controller
// junto com o orçamento de tempo (runWithAiRequestBudget).
//
// As três primeiras já existem; as demais são do contador de calorias (plano
// mestre, seções 6.1 e 6.2) e entram aqui já, para o relatório de custo e o
// índice do banco não mudarem de formato quando forem implementadas.
// Nome novo de feature: acrescente aqui (o tipo obriga o resto).

export const AI_FEATURES = [
  'pulse_chat',
  'pantry_read',
  'pantry_generate',
  // Contador de calorias (ainda sem uso)
  'food_estimate',
  'label_read',
  'diet_import',
  'photo_meal',
  'text_meal',
  'close_day_shake',
] as const;

export type AiFeature = (typeof AI_FEATURES)[number];

export function isAiFeature(value: unknown): value is AiFeature {
  return typeof value === 'string' && (AI_FEATURES as readonly string[]).includes(value);
}
