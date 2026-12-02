import { useEffect } from 'react';
import { Appearance, AppState } from 'react-native';

import { useThemeStore } from '../store/theme.store';
import { normalizeColorScheme } from '../theme/themeMode';

/**
 * CP-D1 — Liga o tema do app ao sistema. Chamar UMA vez, em AppShell.
 *
 * 1. Override nativo: com Claro/Escuro escolhidos, `Appearance.setColorScheme`
 *    força o estilo da janela (iOS: overrideUserInterfaceStyle; Android:
 *    AppCompatDelegate night mode). É o que faz o TECLADO, alertas, action
 *    sheets e pickers nativos seguirem o tema do app — nenhum TextInput do
 *    app define keyboardAppearance. Em Automático, `null` remove o override
 *    e a janela volta a seguir o aparelho (exige UIUserInterfaceStyle
 *    "Automatic" no Info.plist — app.json `userInterfaceStyle: "automatic"`).
 *
 * 2. Tema do aparelho: assina o Appearance e guarda o valor no store
 *    (`systemScheme`). Uma assinatura só, em vez de uma por componente que
 *    usa useColors.
 *
 *    Mudanças com o app em BACKGROUND são ignoradas: ao ir para o fundo o
 *    iOS tira snapshots da tela nos dois estilos e emite claro→escuro→claro;
 *    aplicar isso re-renderizaria o app inteiro e poderia deixar o snapshot
 *    do app switcher no tema errado. Ao voltar para 'active', relê o valor.
 *    'inactive' (Central de Controle aberta) NÃO é ignorado — a troca pela
 *    Central de Controle aparece na hora.
 *
 *    Com override ativo, o Appearance reporta o tema forçado, não o do
 *    aparelho; não tem problema porque `systemScheme` só pesa em Automático,
 *    e ao voltar para Automático o override sai e o sistema emite o valor
 *    real.
 */
export function useThemeSync(): void {
  const mode = useThemeStore((state) => state.mode);
  const setSystemScheme = useThemeStore((state) => state.setSystemScheme);

  useEffect(() => {
    const sync = () => {
      if (AppState.currentState === 'background') return;
      setSystemScheme(normalizeColorScheme(Appearance.getColorScheme()));
    };

    sync();
    const appearanceSubscription = Appearance.addChangeListener(sync);
    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') sync();
    });

    return () => {
      appearanceSubscription.remove();
      appStateSubscription.remove();
    };
  }, [setSystemScheme]);

  useEffect(() => {
    try {
      Appearance.setColorScheme(mode === 'system' ? null : mode);
    } catch {
      // Sem módulo nativo (ex.: ambiente de teste) — o tema do app em JS
      // continua correto; só os componentes nativos deixam de acompanhar.
    }
    if (mode === 'system' && AppState.currentState !== 'background') {
      setSystemScheme(normalizeColorScheme(Appearance.getColorScheme()));
    }
  }, [mode, setSystemScheme]);
}
