import { useEffect } from 'react';
import { Appearance, AppState } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import { darkColors, lightColors } from '@blendi/shared';

import { useThemeStore } from '../store/theme.store';
import { normalizeColorScheme, resolveTheme, type ResolvedTheme, type ThemeMode } from '../theme/themeMode';

/**
 * Override nativo do estilo da janela. Com Claro/Escuro, força o estilo
 * (iOS: overrideUserInterfaceStyle; Android: AppCompatDelegate night mode);
 * com Automático, `null` remove o override e a janela segue o aparelho.
 */
function applyColorSchemeOverride(mode: ThemeMode): void {
  try {
    Appearance.setColorScheme(mode === 'system' ? null : mode);
  } catch {
    // Sem módulo nativo (ex.: ambiente de teste) — o tema do app em JS
    // continua correto; só os componentes nativos deixam de acompanhar.
  }
}

/**
 * CP-D1 — Cor do fundo da janela nativa (iOS: window + root view;
 * Android: decorView) = fundo do tema efetivo. É o que aparece atrás do
 * conteúdo ao abrir o teclado, nas transições de tela e atrás de modais
 * nativos. Sem isto ficava o `backgroundColor` fixo do app.json (plum) —
 * flash plum no tema claro.
 */
function applyWindowBackground(theme: ResolvedTheme): void {
  const color = (theme === 'dark' ? darkColors : lightColors).background.primary;
  try {
    void SystemUI.setBackgroundColorAsync(color).catch(() => undefined);
  } catch {
    // Sem módulo nativo (ex.: ambiente de teste).
  }
}

/**
 * CP-D1 — Liga o tema do app ao sistema. Chamar UMA vez, em AppShell.
 *
 * 1. Override nativo (applyColorSchemeOverride): faz o TECLADO, alertas,
 *    action sheets e pickers nativos seguirem o tema do app — nenhum
 *    TextInput do app define keyboardAppearance. Em Automático exige
 *    UIUserInterfaceStyle "Automatic" no Info.plist (app.json
 *    `userInterfaceStyle: "automatic"`).
 *
 * 2. Fundo da janela (applyWindowBackground) via expo-system-ui, sempre no
 *    tema efetivo.
 *
 * 3. Tema do aparelho: assina o Appearance e guarda o valor no store
 *    (`systemScheme`). Uma assinatura só, em vez de uma por componente que
 *    usa useColors.
 *
 *    Mudanças com o app em BACKGROUND são ignoradas: ao ir para o fundo o
 *    iOS tira snapshots da tela nos dois estilos e emite claro→escuro→claro;
 *    aplicar isso re-renderizaria o app inteiro e poderia deixar o snapshot
 *    do app switcher no tema errado. 'inactive' (Central de Controle aberta)
 *    NÃO é ignorado — a troca pela Central de Controle aparece na hora.
 *
 * 4. Ao voltar para 'active', reaplica override e fundo da janela: no
 *    Android o expo-system-ui reaplica `userInterfaceStyle` (automatic) a
 *    cada criação da Activity, e uma Activity recriada também perde o fundo
 *    — sem a reaplicação, Claro/Escuro escolhidos poderiam voltar a seguir
 *    o aparelho nos componentes nativos.
 *
 *    Com override ativo, o Appearance reporta o tema forçado, não o do
 *    aparelho; não tem problema porque `systemScheme` só pesa em Automático,
 *    e ao voltar para Automático o override sai e o sistema emite o valor
 *    real.
 */
export function useThemeSync(): void {
  const mode = useThemeStore((state) => state.mode);
  const resolvedTheme = useThemeStore((state) => resolveTheme(state.mode, state.systemScheme));
  const setSystemScheme = useThemeStore((state) => state.setSystemScheme);

  useEffect(() => {
    const sync = () => {
      if (AppState.currentState === 'background') return;
      setSystemScheme(normalizeColorScheme(Appearance.getColorScheme()));
    };

    sync();
    const appearanceSubscription = Appearance.addChangeListener(sync);
    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      applyColorSchemeOverride(useThemeStore.getState().mode);
      sync();
      const latest = useThemeStore.getState();
      applyWindowBackground(resolveTheme(latest.mode, latest.systemScheme));
    });

    return () => {
      appearanceSubscription.remove();
      appStateSubscription.remove();
    };
  }, [setSystemScheme]);

  useEffect(() => {
    applyColorSchemeOverride(mode);
    if (mode === 'system' && AppState.currentState !== 'background') {
      setSystemScheme(normalizeColorScheme(Appearance.getColorScheme()));
    }
  }, [mode, setSystemScheme]);

  useEffect(() => {
    applyWindowBackground(resolvedTheme);
  }, [resolvedTheme]);
}
