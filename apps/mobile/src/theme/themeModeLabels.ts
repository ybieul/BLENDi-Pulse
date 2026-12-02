import type { TranslationKey } from '../locales/i18n';
import type { ThemeMode } from './themeMode';

/** Rótulo de cada opção de Me → Tema (en/pt-BR). */
export const THEME_MODE_LABEL_KEYS: Record<ThemeMode, TranslationKey> = {
  system: 'me.theme.system',
  light: 'me.theme.light',
  dark: 'me.theme.dark',
};
