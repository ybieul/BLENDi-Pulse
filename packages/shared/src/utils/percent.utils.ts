// packages/shared/src/utils/percent.utils.ts
// CP-N3.2 (decisão 7) — Diferença em % entre o total da dieta e a meta
// declarada ("+8% de kcal"). Fica FORA de diet/ de propósito: é conta
// genérica de porcentagem, e a escala vem de PERCENT_SCALE (nada de número
// solto nos arquivos de dieta — dietConstants.guard.test.ts).

/** 1 = 100%. */
export const PERCENT_SCALE = 100;

/**
 * Quanto `actual` passa (positivo) ou fica abaixo (negativo) de `target`, em
 * %: (actual − target) ÷ target × PERCENT_SCALE. Sem arredondar (quem mostra
 * formata). null quando não há base para comparar: meta ≤ 0 ou valor não
 * finito. Nunca lança.
 */
export function percentDifference(actual: number, target: number): number | null {
  if (!Number.isFinite(actual) || !Number.isFinite(target) || target <= 0) return null;
  return ((actual - target) / target) * PERCENT_SCALE;
}
