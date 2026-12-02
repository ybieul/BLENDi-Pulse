import { darkColors, lightColors, type Colors } from '@blendi/shared';

import { useResolvedTheme } from './useResolvedTheme';

/**
 * Paleta de cores reativa ao tema efetivo (Claro, Escuro ou Automático, que
 * segue o aparelho). Uso: troque
 *   import { colors } from '@blendi/shared';
 * por
 *   import { useColors } from '<relativo até>/hooks/useColors';
 * e declare `const colors = useColors();` no topo do corpo do componente —
 * o identificador `colors` sombreia o import estático só ali dentro, então
 * nenhum uso `colors.x.y[z]` precisa mudar, só a declaração.
 */
export function useColors(): Colors {
  return useResolvedTheme() === 'dark' ? darkColors : lightColors;
}
