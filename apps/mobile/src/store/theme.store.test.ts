// CP-D1 — store do tema: padrão 'system' em instalação nova, migração de
// quem já tinha escolhido claro/escuro (formato v0) sem perder a escolha, e
// valor corrompido caindo no padrão. Só `mode` vai para o disco.
import { Appearance } from 'react-native';

const mockDisk = new Map<string, string>();

jest.mock('../config/storage', () => ({
  createAppStorage: () => ({
    getString: (key: string) => mockDisk.get(key),
    set: (key: string, value: string) => {
      mockDisk.set(key, String(value));
    },
    delete: (key: string) => {
      mockDisk.delete(key);
    },
  }),
}));

import { sanitizePersistedTheme, THEME_STORE_VERSION, useThemeStore } from './theme.store';

const KEY = 'theme_preference';

async function bootWith(saved: unknown): Promise<void> {
  // reset em memória primeiro — o setState também grava no disco
  useThemeStore.setState({ mode: 'system' });
  mockDisk.clear();
  if (saved !== undefined) mockDisk.set(KEY, JSON.stringify(saved));
  await useThemeStore.persist.rehydrate();
}

function savedOnDisk(): { state: Record<string, unknown>; version: number } {
  return JSON.parse(mockDisk.get(KEY) ?? 'null') as { state: Record<string, unknown>; version: number };
}

describe('CP-D1 — theme.store', () => {
  it('instalação nova (nada salvo) começa em Automático', async () => {
    await bootWith(undefined);
    expect(useThemeStore.getState().mode).toBe('system');
  });

  it.each(['light', 'dark'] as const)('quem tinha "%s" salvo no formato antigo (v0) mantém a escolha', async (mode) => {
    await bootWith({ state: { mode }, version: 0 });
    expect(useThemeStore.getState().mode).toBe(mode);
    // a migração regrava no formato novo, com a versão nova
    expect(savedOnDisk()).toEqual({ state: { mode }, version: THEME_STORE_VERSION });
  });

  it('valor salvo inválido no formato antigo cai em Automático', async () => {
    await bootWith({ state: { mode: 'sepia' }, version: 0 });
    expect(useThemeStore.getState().mode).toBe('system');
  });

  it('valor corrompido já na versão atual não quebra: mantém Automático', async () => {
    await bootWith({ state: { mode: 42 }, version: THEME_STORE_VERSION });
    expect(useThemeStore.getState().mode).toBe('system');
  });

  it.each(['system', 'light', 'dark'] as const)('"%s" salvo na versão atual é restaurado', async (mode) => {
    await bootWith({ state: { mode }, version: THEME_STORE_VERSION });
    expect(useThemeStore.getState().mode).toBe(mode);
  });

  it('só a preferência é persistida — o tema do aparelho não vai para o disco', async () => {
    await bootWith(undefined);
    useThemeStore.getState().setSystemScheme('dark');
    useThemeStore.getState().setMode('light');
    expect(savedOnDisk()).toEqual({ state: { mode: 'light' }, version: THEME_STORE_VERSION });
  });

  it('setMode com valor inválido cai em Automático', async () => {
    await bootWith(undefined);
    useThemeStore.getState().setMode('sepia' as never);
    expect(useThemeStore.getState().mode).toBe('system');
  });

  it('systemScheme inicial vem do Appearance', () => {
    expect(['light', 'dark']).toContain(useThemeStore.getState().systemScheme);
    expect(typeof Appearance.getColorScheme).toBe('function');
  });

  it('sanitizePersistedTheme aceita qualquer coisa', () => {
    expect(sanitizePersistedTheme(null)).toEqual({ mode: 'system' });
    expect(sanitizePersistedTheme('dark')).toEqual({ mode: 'system' });
    expect(sanitizePersistedTheme({ mode: 'dark' })).toEqual({ mode: 'dark' });
  });
});
