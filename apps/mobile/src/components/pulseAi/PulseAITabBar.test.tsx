// CP-D2a — Regressão do seletor "Pulse AI" | "Pantry Scanner" achatado.
//
// O bug do CP-D2 era de LAYOUT: a aba tinha `flex: 1` dentro de um slot sem
// altura, virava flexBasis 0 no eixo vertical e a linha encolhia para ~8 pt.
// O Jest não calcula layout (não há Yoga aqui), então estes testes não medem
// a altura desenhada. Eles conferem as REGRAS de estilo que evitam o bug:
//   - a aba não tem `flex` nem `flexBasis: 0` (a altura dela entra na linha);
//   - a aba e a linha têm altura mínima (44 pt + padding + borda);
//   - nada no seletor tem altura fixa que corte a fonte grande;
//   - o nome encolhe com "…" e a escala da fonte tem teto;
//   - o seletor não pinta fundo próprio (sem emenda com o fundo do navegador).
// Limite: um estilo novo que achate a linha por outro caminho (ex.: height
// fixa num invólucro, overflow hidden, position absolute) só aparece no
// aparelho — ver o checklist em docs/fixes/cp-d2a-abas-pulse-ai-layout.md.
import { StyleSheet, type ViewStyle } from 'react-native';
import { fireEvent, render, screen, within } from '@testing-library/react-native';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- factory do jest.mock não pode usar import do topo
  const { darkColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- idem
  return { useColors: () => darkColors };
});

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 59, right: 0, bottom: 34, left: 0 }),
}));

import {
  PULSE_AI_TAB_LIST_MIN_HEIGHT,
  PULSE_AI_TAB_MAX_FONT_SCALE,
  PULSE_AI_TAB_MIN_HEIGHT,
  PulseAITabBar,
} from './PulseAITabBar';

function styleOf(testID: string): ViewStyle {
  const node = screen.getByTestId(testID, { includeHiddenElements: true });
  return StyleSheet.flatten(node.props.style as ViewStyle | ViewStyle[] | undefined) ?? {};
}

function renderBar(props: Partial<Parameters<typeof PulseAITabBar>[0]> = {}) {
  const onSelect = jest.fn();
  render(<PulseAITabBar activeTab="chat" onSelect={onSelect} pantryScansRemaining={2} {...props} />);
  return { onSelect };
}

describe('CP-D2a — layout do seletor de abas', () => {
  it.each(['pulse-ai-tab-chat', 'pulse-ai-tab-pantry'])(
    '%s: sem flex/flexBasis 0 (a altura entra na linha) e com 44 pt de altura mínima',
    (testID) => {
      renderBar();
      const style = styleOf(testID);
      expect(style.flex).toBeUndefined();
      expect(style.flexBasis).not.toBe(0);
      expect(style.height).toBeUndefined();
      expect(style.minHeight).toBeGreaterThanOrEqual(44);
      expect(PULSE_AI_TAB_MIN_HEIGHT).toBe(44);
    },
  );

  it('a linha tem altura mínima = aba + padding + borda, sem altura fixa nem fundo sólido no seletor', () => {
    renderBar();
    const list = styleOf('pulse-ai-tab-list');
    const padding = Number(list.padding ?? 0);
    const border = Number(list.borderWidth ?? 0);
    expect(list.minHeight).toBe(PULSE_AI_TAB_LIST_MIN_HEIGHT);
    expect(PULSE_AI_TAB_LIST_MIN_HEIGHT).toBe(PULSE_AI_TAB_MIN_HEIGHT + 2 * (padding + border));
    expect(list.height).toBeUndefined();
    expect(list.overflow).not.toBe('hidden');

    // O invólucro externo do seletor (pai da linha) não pinta fundo: o fundo
    // do navegador aparece atrás, sem faixa de cor.
    const containerStyle = styleOf('pulse-ai-tab-bar');
    expect(containerStyle.backgroundColor).toBeUndefined();
    expect(containerStyle.paddingTop).toBeGreaterThanOrEqual(59);
  });

  it('nome encolhe com "…" e nunca some; a fonte grande tem teto; o selo não tem altura fixa', () => {
    renderBar({ activeTab: 'pantry', pantryScansRemaining: 12 });
    for (const id of ['pulse-ai-tab-chat-label', 'pulse-ai-tab-pantry-label']) {
      const label = screen.getByTestId(id);
      expect(label.props.numberOfLines).toBe(1);
      expect(label.props.maxFontSizeMultiplier).toBe(PULSE_AI_TAB_MAX_FONT_SCALE);
      const style = StyleSheet.flatten(label.props.style as ViewStyle) ?? {};
      expect(style.flexShrink).toBe(1);
    }
    expect(screen.getByTestId('pulse-ai-tab-pantry-label')).toHaveTextContent('pulseAi.tabs.pantry');

    const badge = styleOf('pulse-ai-tab-pantry-badge');
    expect(badge.height).toBeUndefined();
    expect(badge.flexShrink).toBe(0);
    expect(badge.minHeight).toBeGreaterThan(0);
    expect(screen.getByTestId('pulse-ai-tab-pantry-badge', { includeHiddenElements: true })).toHaveTextContent('12', {
      exact: true,
    });
  });

  it('a âncora do tutorial embrulha a aba inteira do Pantry (o slot, não só o texto)', () => {
    renderBar();
    const anchor = screen.getByTestId('pulse-ai-tab-pantry-anchor');
    const anchorStyle = styleOf('pulse-ai-tab-pantry-anchor');
    expect(anchor.props.collapsable).toBe(false);
    expect(within(anchor).getByTestId('pulse-ai-tab-pantry')).toBeTruthy();
    expect(anchorStyle.flex).toBe(1);
    expect(anchorStyle.height).toBeUndefined();
  });

  it('comportamento do CP-D2 intacto: papéis, seleção e toque', () => {
    const { onSelect } = renderBar({ activeTab: 'chat', pantryScansRemaining: null });
    expect(screen.getByRole('tab', { name: 'pulseAi.tabs.chat' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'pulseAi.tabs.pantry' })).not.toBeSelected();
    expect(screen.queryByTestId('pulse-ai-tab-pantry-badge')).toBeNull();
    fireEvent.press(screen.getByRole('tab', { name: 'pulseAi.tabs.pantry' }));
    expect(onSelect).toHaveBeenCalledWith('pantry');
  });
});
