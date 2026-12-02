// CP-D1 — Automático seguindo o aparelho de ponta a ponta (store real):
// useThemeSync escuta o Appearance, useColors/useResolvedTheme reagem;
// Claro/Escuro forçam o estilo nativo (teclado/alertas) via
// Appearance.setColorScheme; trocas com o app em background são ignoradas.
import { act, renderHook } from '@testing-library/react-native';
import { Appearance, AppState, type AppStateStatus } from 'react-native';
import { darkColors, lightColors } from '@blendi/shared';

const mockSetBackgroundColorAsync = jest.fn<Promise<void>, [string | null]>(() => Promise.resolve());
jest.mock('expo-system-ui', () => ({
  setBackgroundColorAsync: (color: string | null) => mockSetBackgroundColorAsync(color),
}));

jest.mock('../config/storage', () => ({
  createAppStorage: () => ({ getString: () => undefined, set: () => undefined, delete: () => undefined }),
}));

import { useThemeStore } from '../store/theme.store';
import { useColors } from './useColors';
import { useResolvedTheme } from './useResolvedTheme';
import { useThemeSync } from './useThemeSync';

type Listener = (preferences: { colorScheme: 'light' | 'dark' | null | undefined }) => void;

let systemScheme: 'light' | 'dark' = 'light';
let appearanceListener: Listener | null = null;
let appStateListener: ((state: AppStateStatus) => void) | null = null;
let currentAppState: AppStateStatus = 'active';

const setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
jest.spyOn(Appearance, 'getColorScheme').mockImplementation(() => systemScheme);
jest.spyOn(Appearance, 'addChangeListener').mockImplementation((listener: Listener) => {
  appearanceListener = listener;
  return { remove: () => { appearanceListener = null; } };
});
jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
  appStateListener = listener;
  return { remove: () => { appStateListener = null; } };
});
Object.defineProperty(AppState, 'currentState', { get: () => currentAppState, configurable: true });

function changeSystem(next: 'light' | 'dark') {
  systemScheme = next;
  act(() => { appearanceListener?.({ colorScheme: next }); });
}

function useEverything() {
  useThemeSync();
  return { resolved: useResolvedTheme(), colors: useColors() };
}

beforeEach(() => {
  systemScheme = 'light';
  currentAppState = 'active';
  setColorScheme.mockClear();
  mockSetBackgroundColorAsync.mockClear();
  act(() => { useThemeStore.setState({ mode: 'system', systemScheme: 'light' }); });
});

describe('CP-D1 — Automático segue o aparelho', () => {
  it('aparelho escuro → app escuro; volta para claro → app claro', () => {
    const { result } = renderHook(useEverything);
    expect(result.current.resolved).toBe('light');
    expect(result.current.colors).toBe(lightColors);

    changeSystem('dark');
    expect(result.current.resolved).toBe('dark');
    expect(result.current.colors).toBe(darkColors);

    changeSystem('light');
    expect(result.current.colors).toBe(lightColors);
  });

  it('em Automático remove o override nativo (null)', () => {
    renderHook(useEverything);
    expect(setColorScheme).toHaveBeenLastCalledWith(null);
  });

  it('troca com o app em background (snapshot do iOS) é ignorada e relida ao voltar', () => {
    const { result } = renderHook(useEverything);
    currentAppState = 'background';
    changeSystem('dark');
    expect(result.current.resolved).toBe('light');

    // o snapshot terminou e o aparelho continua escuro de verdade
    currentAppState = 'active';
    act(() => { appStateListener?.('active'); });
    expect(result.current.resolved).toBe('dark');
  });

  it('Central de Controle (inactive) aplica na hora', () => {
    const { result } = renderHook(useEverything);
    currentAppState = 'inactive';
    changeSystem('dark');
    expect(result.current.resolved).toBe('dark');
  });
});

describe('CP-D1 — Claro/Escuro ignoram o aparelho e forçam o estilo nativo', () => {
  it.each(['light', 'dark'] as const)('"%s" fixo', (mode) => {
    const { result } = renderHook(useEverything);
    act(() => { useThemeStore.getState().setMode(mode); });

    expect(setColorScheme).toHaveBeenLastCalledWith(mode);
    changeSystem(mode === 'light' ? 'dark' : 'light');
    expect(result.current.resolved).toBe(mode);
    expect(result.current.colors).toBe(mode === 'dark' ? darkColors : lightColors);
  });

  it('voltar de Escuro para Automático libera o override e segue o aparelho', () => {
    const { result } = renderHook(useEverything);
    act(() => { useThemeStore.getState().setMode('dark'); });
    act(() => { useThemeStore.getState().setMode('system'); });

    expect(setColorScheme).toHaveBeenLastCalledWith(null);
    expect(result.current.resolved).toBe('light');
  });
});

describe('CP-D1 — fundo da janela nativa (expo-system-ui) segue o tema efetivo', () => {
  const WHITE = lightColors.background.primary;
  const PLUM = darkColors.background.primary;

  it('Automático: acompanha o aparelho (branco ↔ plum), nunca o plum fixo no claro', () => {
    renderHook(useEverything);
    expect(mockSetBackgroundColorAsync).toHaveBeenLastCalledWith(WHITE);

    changeSystem('dark');
    expect(mockSetBackgroundColorAsync).toHaveBeenLastCalledWith(PLUM);

    changeSystem('light');
    expect(mockSetBackgroundColorAsync).toHaveBeenLastCalledWith(WHITE);
  });

  it.each([
    ['light', 'dark', WHITE],
    ['dark', 'light', PLUM],
  ] as const)('"%s" com aparelho %s → fundo da janela no tema escolhido', (mode, device, expected) => {
    systemScheme = device;
    renderHook(useEverything);
    act(() => { useThemeStore.getState().setMode(mode); });
    expect(mockSetBackgroundColorAsync).toHaveBeenLastCalledWith(expected);
  });

  it('não chama de novo se o tema efetivo não mudou', () => {
    renderHook(useEverything);
    mockSetBackgroundColorAsync.mockClear();
    act(() => { useThemeStore.getState().setMode('light'); }); // system(claro) → claro: mesmo tema
    expect(mockSetBackgroundColorAsync).not.toHaveBeenCalled();
  });

  it('ao voltar para active reaplica override e fundo (Activity recriada no Android)', () => {
    renderHook(useEverything);
    act(() => { useThemeStore.getState().setMode('dark'); });
    setColorScheme.mockClear();
    mockSetBackgroundColorAsync.mockClear();

    act(() => { appStateListener?.('active'); });
    expect(setColorScheme).toHaveBeenLastCalledWith('dark');
    expect(mockSetBackgroundColorAsync).toHaveBeenLastCalledWith(PLUM);
  });

  it('falha do módulo nativo não derruba o app', () => {
    mockSetBackgroundColorAsync.mockImplementationOnce(() => Promise.reject(new Error('sem módulo')));
    expect(() => renderHook(useEverything)).not.toThrow();
  });
});
