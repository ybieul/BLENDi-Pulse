// CP-D1 — Regras puras do tema (sem React, sem store, sem módulo nativo).
// Ficam fora do theme.store.ts de propósito: vários testes fazem
// jest.mock('../store/theme.store') só com `useThemeStore`, e estas funções
// precisam continuar disponíveis para quem as importa nesses testes.

/** Preferência salva pelo usuário em Me → Tema. */
export type ThemeMode = 'system' | 'light' | 'dark';

/** Tema que de fato pinta a tela — 'system' sempre resolve para um destes. */
export type ResolvedTheme = 'light' | 'dark';

/** Ordem das opções em Me → Tema. */
export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark'];

/** Padrão de quem nunca escolheu um tema: segue o aparelho. */
export const DEFAULT_THEME_MODE: ThemeMode = 'system';

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark';
}

/**
 * Normaliza o valor do `Appearance` do React Native. `null`/`undefined`
 * (sem suporte no aparelho, ou ainda não informado) cai no claro — o mesmo
 * padrão do iOS/Android quando não há preferência.
 */
export function normalizeColorScheme(scheme: string | null | undefined): ResolvedTheme {
  return scheme === 'dark' ? 'dark' : 'light';
}

/**
 * Tema efetivo. Único lugar que decide claro/escuro: nenhum componente deve
 * comparar `mode === 'dark'` direto (com 'system' essa comparação erra).
 * `mode` desconhecido (valor corrompido no armazenamento) é tratado como
 * 'system'.
 */
export function resolveTheme(mode: unknown, systemScheme: string | null | undefined): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode;
  return normalizeColorScheme(systemScheme);
}
