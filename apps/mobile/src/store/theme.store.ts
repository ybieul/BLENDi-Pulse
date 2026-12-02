import { Appearance } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import { createAppStorage } from '../config/storage';
import {
  DEFAULT_THEME_MODE,
  isThemeMode,
  normalizeColorScheme,
  type ResolvedTheme,
  type ThemeMode,
} from '../theme/themeMode';

export type { ResolvedTheme, ThemeMode } from '../theme/themeMode';

// Namespace DEDICADO — mesmo raciocínio de blend.store.ts: o middleware
// `persist` do Zustand lê este storage de forma SÍNCRONA em import-time,
// antes de initMMKVEncryptionKey() (assíncrono, aguardado em App.tsx) ter
// qualquer chance de resolver. Isolar aqui confina esse gap a uma
// preferência de sensibilidade nula (tema claro/escuro), sem tocar o
// namespace compartilhado fora de hora.
const THEME_STORAGE_NAMESPACE = 'blendi-pulse-theme';
const THEME_PREFERENCE_KEY = 'theme_preference';

/**
 * Versão do formato salvo. v0 (até CP-D1): { mode: 'light' | 'dark' }.
 * v1 (CP-D1): { mode: 'system' | 'light' | 'dark' }. Subir a versão sem
 * `migrate` faz o Zustand DESCARTAR o valor salvo — por isso o migrate
 * abaixo existe mesmo sendo trivial.
 */
export const THEME_STORE_VERSION = 1;

const themeStorageBackend = createAppStorage(THEME_STORAGE_NAMESPACE);

const themeStorage: StateStorage = {
  getItem: (key) => themeStorageBackend.getString(key) ?? null,
  setItem: (key, value) => {
    themeStorageBackend.set(key, value);
  },
  removeItem: (key) => {
    themeStorageBackend.delete(key);
  },
};

interface ThemeState {
  /** Preferência do usuário (persistida). */
  mode: ThemeMode;
  /**
   * Tema atual do aparelho (NÃO persistido) — mantido por useThemeSync()
   * em App.tsx, que é a única assinatura do Appearance no app. Só pesa na
   * resolução quando `mode === 'system'`.
   */
  systemScheme: ResolvedTheme;
}

interface ThemeActions {
  setMode: (mode: ThemeMode) => void;
  setSystemScheme: (scheme: ResolvedTheme) => void;
}

interface PersistedThemeState {
  mode: ThemeMode;
}

/**
 * Lê qualquer formato salvo (v0, v1 ou lixo) e devolve um estado válido.
 * Quem escolheu claro/escuro mantém a escolha; valor ausente/inválido cai
 * no padrão (Automático).
 */
export function sanitizePersistedTheme(persisted: unknown): PersistedThemeState {
  const mode = (persisted as { mode?: unknown } | null | undefined)?.mode;
  return { mode: isThemeMode(mode) ? mode : DEFAULT_THEME_MODE };
}

function readSystemScheme(): ResolvedTheme {
  try {
    return normalizeColorScheme(Appearance.getColorScheme());
  } catch {
    return 'light';
  }
}

export const useThemeStore = create<ThemeState & ThemeActions>()(
  persist(
    (set) => ({
      mode: DEFAULT_THEME_MODE, // novas instalações: segue o aparelho (CP-D1)
      systemScheme: readSystemScheme(),

      setMode: (mode) => {
        set({ mode: isThemeMode(mode) ? mode : DEFAULT_THEME_MODE });
      },
      setSystemScheme: (systemScheme) => {
        set({ systemScheme });
      },
    }),
    {
      name: THEME_PREFERENCE_KEY,
      storage: createJSONStorage(() => themeStorage),
      version: THEME_STORE_VERSION,
      // Só a preferência vai para o disco — o tema do aparelho é lido ao vivo.
      partialize: (state): PersistedThemeState => ({ mode: state.mode }),
      migrate: (persisted) => sanitizePersistedTheme(persisted),
      // merge também valida: cobre valor corrompido salvo já na versão atual.
      // Nada salvo ou valor inválido → mantém o estado em memória.
      merge: (persisted, current) => {
        const mode = (persisted as { mode?: unknown } | null | undefined)?.mode;
        return isThemeMode(mode) ? { ...current, mode } : current;
      },
      // skipHydration: a hidratação automática do persist rodaria em
      // import-time, antes do MMKV real estar disponível. App.tsx dispara a
      // hidratação manualmente via useThemeStore.persist.rehydrate() dentro
      // de AppShell, já depois do gate isStorageReady — mesmo padrão de
      // blend.store.ts.
      skipHydration: true,
    }
  )
);
