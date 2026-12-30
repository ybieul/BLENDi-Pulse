// CP-R9 — Avisos, estados e o balão do tutorial no visual do kit, nos DOIS
// temas, com a acessibilidade que a rodada exigiu:
//   • o toast (com o tom de erro/sucesso), a faixa de conexão e o toast da missão usam a paleta do tema
//     em uso (nada fixo do claro no escuro) e são anunciados ao leitor de tela;
//   • a faixa de conexão é um alerta, com texto claro sobre vermelho/verde;
//   • a tela de erro (ErrorBoundary) usa o botão do kit e "Tentar de novo"
//     remonta a árvore, como antes;
//   • o balão do tutorial fica na cor da folha do tema, com os mesmos botões
//     (testIDs e ações iguais) e "Voltar" desligado na primeira etapa.
//   • (ajustes) o "Atualizado há…" passa a dias a partir de 48 h; abaixo, igual.
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { darkColors, lightColors, type Colors } from '@blendi/shared';

let mockTheme: Colors = lightColors;
jest.mock('../../hooks/useColors', () => ({ useColors: () => mockTheme }));

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
    locale: 'pt-BR',
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('../../features/tutorial/useReduceMotion', () => ({ useReduceMotion: () => true }));
jest.mock('../../services/errorReporting', () => ({ reportAppError: jest.fn() }));

import { ToastViewport, showToast } from '../../utils/toast.utils';
import { MissionCompletionToast } from '../missions/MissionCompletionToast';
import { OfflineBanner } from './OfflineBanner';
import { ErrorBoundary } from './ErrorBoundary';
import { TutorialOverlay } from '../../features/tutorial/TutorialOverlay';
import type { TutorialViewState } from '../../features/tutorial/tutorial.types';
import { useNetworkStore } from '../../store/network.store';
import { StaleDataIndicator } from './StaleDataIndicator';
import ptBR from '../../locales/pt-BR.json';
import en from '../../locales/en.json';

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

const THEMES: [string, Colors][] = [
  ['claro', lightColors],
  ['escuro', darkColors],
];

const TOUR: TutorialViewState = {
  isRunning: true,
  mode: 'full',
  phase: 'showing',
  step: { id: 'home.welcome', screen: 'Home', placement: 'auto', title: 'Bem-vindo', body: 'Seu dia aqui.' },
  index: 0,
  total: 3,
  targetRect: null,
};

const RECOVERED = 'ok';
let shouldThrow = true;
function Bomb() {
  if (shouldThrow) throw new Error('quebrou');
  return <Text testID="recovered">{RECOVERED}</Text>;
}

describe.each(THEMES)('CP-R9 · avisos no tema %s', (_name, theme) => {
  let announce: jest.SpyInstance;

  beforeEach(() => {
    mockTheme = theme;
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  });

  afterEach(() => {
    announce.mockRestore();
    jest.useRealTimers();
  });

  it('toast: cartão na cor da folha do tema, texto do tema e anunciado', () => {
    render(<ToastViewport />);
    act(() => showToast('Registro apagado'));
    const card = flat(screen.getByTestId('toast').props.style);
    expect(card.backgroundColor).toBe(theme.surface.sheet);
    expect(card.borderColor).toBe(theme.surface.sheetBorder);
    expect(flat(screen.getByText('Registro apagado').props.style).color).toBe(theme.text.primary);
    expect(announce).toHaveBeenCalledWith('Registro apagado');
  });

  it('toast com tom: erro e sucesso com ícone e borda da paleta; padrão sem ícone', () => {
    render(<ToastViewport />);
    act(() => showToast({ message: 'Falhou', tone: 'error' }));
    expect(flat(screen.getByTestId('toast').props.style).borderColor).toBe(theme.surface.tones.red.fg);
    expect(screen.getByTestId('toast-icon-error', { includeHiddenElements: true })).toBeTruthy();
    act(() => showToast({ message: 'Salvo', tone: 'success' }));
    expect(flat(screen.getByTestId('toast').props.style).borderColor).toBe(theme.surface.tones.green.fg);
    expect(screen.getByTestId('toast-icon-success', { includeHiddenElements: true })).toBeTruthy();
    act(() => showToast('Aviso'));
    expect(flat(screen.getByTestId('toast').props.style).borderColor).toBe(theme.surface.sheetBorder);
    expect(screen.queryByTestId('toast-icon-error', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('toast-icon-success', { includeHiddenElements: true })).toBeNull();
    expect(announce).toHaveBeenCalledWith('Falhou');
  });

  it('faixa de conexão: alerta, vermelho da paleta com texto claro e anunciada', () => {
    act(() => {
      useNetworkStore.setState({ connectionType: 'wifi' as never, isConnected: false, isInternetReachable: false });
    });
    render(<OfflineBanner />);
    const banner = screen.getByTestId('offline-banner');
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(flat(banner.props.style).backgroundColor).toBe(theme.surface.bannerOffline);
    expect(flat(screen.getByText('common.noConnection').props.style).color).toBe(theme.surface.bannerText);
    expect(announce).toHaveBeenCalledWith('common.noConnection');
    act(() => {
      useNetworkStore.setState({ isConnected: true, isInternetReachable: true });
    });
  });

  it('toast da missão: verde da paleta e anunciado com o XP', () => {
    jest.useFakeTimers();
    render(<MissionCompletionToast xpAmount={20} visible onDismiss={jest.fn<void, []>()} />);
    expect(flat(screen.getByTestId('mission-completion-toast').props.style).backgroundColor).toBe(
      theme.surface.bannerOnline,
    );
    expect(announce).toHaveBeenCalledWith('home.missionComplete:{"xp":20}');
  });

  it('tela de erro: alerta, botão do kit e "Tentar de novo" remonta a árvore', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    shouldThrow = true;
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText('errors.unexpected_error').props.accessibilityRole).toBe('alert');
    shouldThrow = false;
    fireEvent.press(screen.getByTestId('error-boundary-retry'));
    expect(screen.getByTestId('recovered')).toBeTruthy();
    consoleError.mockRestore();
  });

  it('balão do tutorial: cor da folha do tema, mesmos botões e "Voltar" desligado na 1ª etapa', () => {
    const onNext = jest.fn<void, []>();
    const onBack = jest.fn<void, []>();
    const onSkip = jest.fn<void, []>();
    render(<TutorialOverlay state={TOUR} onNext={onNext} onBack={onBack} onSkip={onSkip} />);
    const balloon = flat(screen.getByTestId('tutorial-balloon').props.style);
    expect(balloon.backgroundColor).toBe(theme.surface.sheet);
    expect(balloon.borderColor).toBe(theme.surface.sheetBorder);
    expect(flat(screen.getByText('Bem-vindo').props.style).color).toBe(theme.text.primary);

    expect(screen.getByTestId('tutorial-back').props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(screen.getByTestId('tutorial-back'));
    expect(onBack).not.toHaveBeenCalled();

    expect(screen.getByTestId('tutorial-skip').props.accessibilityHint).toBe('tutorial.skipA11yHint');
    fireEvent.press(screen.getByTestId('tutorial-skip'));
    fireEvent.press(screen.getByTestId('tutorial-next'));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('tutorial-next').props.accessibilityLabel).toBe('tutorial.next');
  });
});

describe('CP-R9 (ajustes) · StaleDataIndicator em dias a partir de 48 h', () => {
  const HOUR_MS = 60 * 60 * 1000;
  const NOW = Date.UTC(2026, 11, 30, 12, 0, 0);
  let nowSpy: jest.SpyInstance;

  beforeEach(() => {
    mockTheme = lightColors;
    nowSpy = jest.spyOn(Date, 'now').mockReturnValue(NOW);
  });

  afterEach(() => nowSpy.mockRestore());

  const labelAt = (hours: number) => {
    const view = render(<StaleDataIndicator dataUpdatedAt={NOW - hours * HOUR_MS} />);
    const json = view.toJSON() as { children?: string[] } | null;
    view.unmount();
    return json?.children?.join('') ?? null;
  };

  it('abaixo de 48 h, igual a antes (nada < 1 h, horas, "ontem")', () => {
    expect(labelAt(0.5)).toBeNull();
    expect(labelAt(1)).toBe('common.lastUpdated:{"hours":1}');
    expect(labelAt(23)).toBe('common.lastUpdated:{"hours":23}');
    expect(labelAt(24)).toBe('common.lastUpdatedYesterday');
    expect(labelAt(47.9)).toBe('common.lastUpdatedYesterday');
  });

  it('de 48 h em diante, em dias inteiros (arredonda para baixo)', () => {
    expect(labelAt(48)).toBe('common.lastUpdatedDays:{"count":2}');
    expect(labelAt(71)).toBe('common.lastUpdatedDays:{"count":2}');
    expect(labelAt(72)).toBe('common.lastUpdatedDays:{"count":3}');
    expect(labelAt(24 * 10)).toBe('common.lastUpdatedDays:{"count":10}');
  });

  it('chaves no plural (_one/_other) em pt-BR e en, com {{count}}', () => {
    for (const locale of [ptBR, en]) {
      const common: { lastUpdatedDays_one: string; lastUpdatedDays_other: string } = locale.common;
      expect(common.lastUpdatedDays_one).toContain('{{count}}');
      expect(common.lastUpdatedDays_other).toContain('{{count}}');
    }
    expect(ptBR.common.lastUpdatedDays_other).toBe('Atualizado há {{count}} dias');
    expect(en.common.lastUpdatedDays_other).toBe('Updated {{count}} days ago');
  });
});
