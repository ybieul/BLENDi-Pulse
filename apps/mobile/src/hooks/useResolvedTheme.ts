import { useThemeStore } from '../store/theme.store';
import { resolveTheme, type ResolvedTheme } from '../theme/themeMode';

/**
 * Tema efetivo ('light' | 'dark') — já resolvendo o Automático pelo tema do
 * aparelho. Use SEMPRE isto (ou useColors) em vez de ler `mode` do store e
 * comparar com 'dark': com 'system' essa comparação erra.
 *
 * O seletor devolve uma string, então o componente só re-renderiza quando o
 * tema efetivo muda (não a cada mudança de preferência que resolve igual).
 */
export function useResolvedTheme(): ResolvedTheme {
  return useThemeStore((state) => resolveTheme(state.mode, state.systemScheme));
}
