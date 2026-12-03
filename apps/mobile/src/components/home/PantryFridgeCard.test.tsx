// CP-D2 — Card "O que tem na sua geladeira?" (Home) e a aba do Pantry no
// seletor do topo do Pulse AI: contador do plano grátis (com e sem scans),
// Pro sem contador, saldo desconhecido sem número chutado.
import { fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('../../hooks/useColors', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access -- tema real no mock
  useColors: () => require('@blendi/shared').lightColors,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
  }),
}));

import { PantryFridgeCard } from './PantryFridgeCard';
import { PulseAITabBar } from '../pulseAi/PulseAITabBar';

function renderCard(props: { isPro: boolean; scansRemaining: number | null }) {
  const onOpenPantry = jest.fn();
  const onUpgrade = jest.fn();
  render(<PantryFridgeCard {...props} onOpenPantry={onOpenPantry} onUpgrade={onUpgrade} />);
  return { onOpenPantry, onUpgrade };
}

describe('CP-D2 — card da geladeira na Home', () => {
  it('grátis com scans: título, frase, contador e o botão abre o Pantry', () => {
    const { onOpenPantry, onUpgrade } = renderCard({ isPro: false, scansRemaining: 2 });

    expect(screen.getByText('home.pantryCard.title')).toBeTruthy();
    expect(screen.getByText('home.pantryCard.body')).toBeTruthy();
    expect(screen.getByTestId('home-pantry-card-counter')).toHaveTextContent('home.pantryCard.scansLeft {"count":2}');
    expect(screen.queryByTestId('home-pantry-card-pro-invite')).toBeNull();

    fireEvent.press(screen.getByLabelText('home.pantryCard.cta'));
    expect(onOpenPantry).toHaveBeenCalledTimes(1);
    expect(onUpgrade).not.toHaveBeenCalled();
  });

  it('grátis sem scans: convida ao Pro (sem contador); o botão ainda abre o Pantry (prévia do ciclo)', () => {
    const { onOpenPantry, onUpgrade } = renderCard({ isPro: false, scansRemaining: 0 });

    expect(screen.queryByTestId('home-pantry-card-counter')).toBeNull();
    expect(screen.getByTestId('home-pantry-card-pro-invite')).toHaveTextContent('home.pantryCard.noScansLeft');

    fireEvent.press(screen.getByText('home.pantryCard.upgrade'));
    expect(onUpgrade).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByLabelText('home.pantryCard.cta'));
    expect(onOpenPantry).toHaveBeenCalledTimes(1);
  });

  it('Pro: sem contador e sem convite', () => {
    renderCard({ isPro: true, scansRemaining: null });
    expect(screen.queryByTestId('home-pantry-card-counter')).toBeNull();
    expect(screen.queryByTestId('home-pantry-card-pro-invite')).toBeNull();
    expect(screen.queryByText('home.pantryCard.upgrade')).toBeNull();
  });

  it('saldo ainda desconhecido: sem número', () => {
    renderCard({ isPro: false, scansRemaining: null });
    expect(screen.queryByTestId('home-pantry-card-counter')).toBeNull();
    expect(screen.queryByTestId('home-pantry-card-pro-invite')).toBeNull();
  });
});

describe('CP-D2 — seletor de abas do Pulse AI', () => {
  it('duas abas com papel "tab", 44 pt, a selecionada marcada; trocar chama onSelect', () => {
    const onSelect = jest.fn();
    render(<PulseAITabBar activeTab="chat" onSelect={onSelect} pantryScansRemaining={null} />);

    const chat = screen.getByRole('tab', { name: 'pulseAi.tabs.chat' });
    const pantry = screen.getByRole('tab', { name: 'pulseAi.tabs.pantry' });
    expect(chat).toBeSelected();
    expect(pantry).not.toBeSelected();
    expect(pantry).toHaveStyle({ minHeight: 44 });

    fireEvent.press(pantry);
    expect(onSelect).toHaveBeenCalledWith('pantry');
  });

  it('plano grátis com saldo conhecido: número na aba e no rótulo do leitor de tela', () => {
    render(<PulseAITabBar activeTab="pantry" onSelect={jest.fn()} pantryScansRemaining={1} />);

    const pantry = screen.getByRole('tab', { name: 'pulseAi.tabs.pantryWithScansA11y {"count":1}' });
    expect(pantry).toBeSelected();
    expect(screen.getByTestId('pulse-ai-tab-pantry-badge', { includeHiddenElements: true })).toHaveTextContent('1');
  });

  it('sem contador (Pro ou desconhecido): sem número na aba', () => {
    render(<PulseAITabBar activeTab="chat" onSelect={jest.fn()} pantryScansRemaining={null} />);
    expect(screen.queryByTestId('pulse-ai-tab-pantry-badge', { includeHiddenElements: true })).toBeNull();
  });
});
