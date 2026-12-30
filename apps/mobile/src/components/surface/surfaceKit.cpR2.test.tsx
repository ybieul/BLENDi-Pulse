// CP-R2 — Peças novas do kit nos dois temas: cores da paleta do tema ativo,
// papéis e estados para o leitor de tela, alvo de toque e o que cada peça faz
// ao toque. Nenhuma traduz: todo texto chega por prop.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Switch } from 'react-native';
import { darkColors, lightColors, sizes, surface } from '@blendi/shared';

import {
  AiMessage,
  BadgeMedal,
  CheckRow,
  Chip,
  HeroStats,
  IconButton,
  InlineNotice,
  ListGroup,
  ListRow,
  NoticeCard,
  PhotoFrame,
  PlanBadge,
  RecipeArt,
  SheetFrame,
  StepDots,
  SwitchRow,
  TimerRing,
  UserBubble,
} from './index';

let mockTheme: 'light' | 'dark' = 'dark';
jest.mock('../../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => mockTheme }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

// Pontos de passo e véu atrás da folha modal ficam fora do leitor de tela de propósito.
const HIDDEN = { includeHiddenElements: true };
const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

describe.each([
  ['escuro', 'dark', darkColors],
  ['claro', 'light', lightColors],
] as const)('CP-R2 — kit no tema %s', (_label, theme, colors) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  it('linha com check: papel de checkbox, estado anunciado, etiqueta vermelha e toque', () => {
    const onToggle = jest.fn();
    render(<CheckRow title="Iogurte" checked={false} onToggle={onToggle} tag="Alergia" tagTestID="tag" testID="row" />);
    const row = screen.getByTestId('row');
    expect(row.props.accessibilityRole).toBe('checkbox');
    expect(row.props.accessibilityState).toMatchObject({ checked: false });
    // O testID da etiqueta fica no texto (o Pantry lê o texto por ele).
    expect(screen.getByTestId('tag').props.children).toBe('Alergia');
    expect(flat(screen.getByTestId('tag').props.style).color).toBe(colors.surface.tones.red.fg);
    fireEvent.press(row);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('linha com check desabilitada não dispara e anuncia disabled', () => {
    const onToggle = jest.fn();
    render(<CheckRow title="Vinho" checked={false} onToggle={onToggle} disabled detail="Bebida alcoólica" testID="row" />);
    expect(screen.getByTestId('row').props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(screen.getByTestId('row'));
    expect(onToggle).not.toHaveBeenCalled();
    expect(screen.getByText('Bebida alcoólica')).toBeTruthy();
  });

  it('linha com interruptor: Switch com o rótulo da linha e as cores do tema', () => {
    const onValueChange = jest.fn();
    render(<SwitchRow label="Daily Pulse" description="Resumo" value onValueChange={onValueChange} testID="sw" />);
    const control = screen.UNSAFE_getByType(Switch);
    expect(control.props.accessibilityLabel).toBe('Daily Pulse. Resumo');
    expect(control.props.trackColor).toEqual({ false: colors.surface.switchOff, true: colors.surface.switchOn });
    fireEvent(screen.getByTestId('sw'), 'valueChange', false);
    expect(onValueChange).toHaveBeenCalledWith(false);
  });

  it('números do hero: um elemento falado por quadro, com a legenda', () => {
    render(
      <HeroStats
        items={[
          { value: '12', label: 'dias seguidos', caption: 'recorde 21', testID: 'streak' },
          { value: '27', label: 'blends', testID: 'blends' },
          { value: '1.240', label: 'XP total', testID: 'xp' },
        ]}
      />
    );
    expect(screen.getByTestId('streak').props.accessibilityLabel).toBe('12 dias seguidos recorde 21');
    expect(flat(screen.getByTestId('xp').props.style).backgroundColor).toBe(colors.surface.heroStatBg);
  });

  it('selo do plano: PRO no degradê, grátis no chip do hero', () => {
    render(<PlanBadge isPro={false} label="Grátis" testID="badge" />);
    expect(flat(screen.getByTestId('badge').props.style).backgroundColor).toBe(colors.surface.heroChip);
  });

  it('medalha: bloqueada tracejada, conquistada com brilho; toque abre', () => {
    const onPress = jest.fn();
    render(
      <>
        <BadgeMedal label="30 dias" tier="locked" icon="badgeStreak" onPress={onPress} testID="locked" />
        <BadgeMedal label="25 blends" tier="gold" icon="badgeBlend" onPress={onPress} testID="gold" />
      </>
    );
    expect(flat(screen.getByTestId('locked-locked').props.style).borderStyle).toBe('dashed');
    expect(screen.getByTestId('gold').props.accessibilityRole).toBe('button');
    fireEvent.press(screen.getByTestId('gold'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('botão só com ícone: rótulo, 44 pt e estado selecionado', () => {
    const onPress = jest.fn();
    render(<IconButton icon="heartOutline" accessibilityLabel="Favoritar" onPress={onPress} selected testID="fav" />);
    const button = screen.getByTestId('fav');
    expect(button.props.accessibilityLabel).toBe('Favoritar');
    expect(button.props.accessibilityState).toMatchObject({ selected: true });
    fireEvent.press(button);
    expect(onPress).toHaveBeenCalled();
    expect(sizes.touchTarget).toBeGreaterThanOrEqual(44);
  });

  it('chip de sugestão é botão de 44 pt com contorno do cartão', () => {
    const onPress = jest.fn();
    render(<Chip label="Shake de chocolate" onPress={onPress} testID="chip" />);
    const chip = screen.getByTestId('chip');
    expect(flat(chip.props.style).minHeight).toBe(sizes.touchTarget);
    expect(flat(chip.props.style).borderColor).toBe(colors.dataviz.cardBorder);
    fireEvent.press(chip);
    expect(onPress).toHaveBeenCalled();
  });

  it('balão da pessoa e mensagem da IA mostram o texto pronto', () => {
    render(
      <>
        <UserBubble text="Um shake" meta="10:30" testID="user" />
        <AiMessage testID="ai">
          <InlineNotice tone="info" text="Ajustada para o copo" testID="info" />
        </AiMessage>
      </>
    );
    expect(screen.getByText('Um shake')).toBeTruthy();
    expect(screen.getByText('10:30')).toBeTruthy();
    expect(flat(screen.getByTestId('info').props.style).backgroundColor).toBe(colors.surface.tones.blue.bg);
  });

  it('aviso em cartão: tocável com seta ou com fechar rotulado', () => {
    const onPress = jest.fn();
    const onDismiss = jest.fn();
    render(
      <>
        <NoticeCard tone="warning" title="Complete" onPress={onPress} testID="card" />
        <NoticeCard tone="warning" title="Convite" dismiss={{ onPress: onDismiss, accessibilityLabel: 'Fechar', testID: 'x' }} />
      </>
    );
    fireEvent.press(screen.getByTestId('card'));
    expect(onPress).toHaveBeenCalled();
    expect(flat(screen.getByTestId('card').props.style).backgroundColor).toBe(colors.surface.warningBg);
    fireEvent.press(screen.getByTestId('x'));
    expect(onDismiss).toHaveBeenCalled();
    expect(screen.getByTestId('x').props.accessibilityLabel).toBe('Fechar');
  });

  it('grupo de linhas: título fora do cartão e a linha de ajuste com valor', () => {
    render(
      <ListGroup title="App">
        <ListRow title="Tema" value="Automático" chevron tall onPress={jest.fn()} testID="row" />
      </ListGroup>
    );
    expect(screen.getByText('App')).toBeTruthy();
    expect(screen.getByText('Automático')).toBeTruthy();
    expect(flat(screen.getByTestId('row').props.style).minHeight).toBe(surface.setting.minHeight);
  });

  it('moldura da foto: etiqueta escura e ação clara tocável', () => {
    const onPress = jest.fn();
    render(<PhotoFrame uri="file://x.jpg" label="Foto" action={{ label: 'Tirar outra', onPress, testID: 'retake' }} />);
    const action = screen.getByTestId('retake');
    expect(flat(action.props.style).backgroundColor).toBe(colors.surface.photoAction);
    fireEvent.press(action);
    expect(onPress).toHaveBeenCalled();
  });

  it('anel do timer e pontos de passo: feitos e atual cheios', () => {
    render(
      <>
        <TimerRing fraction={0.5} tone="running" testID="ring" />
        <StepDots total={3} current={1} testID="dots" />
      </>
    );
    expect(screen.getByTestId('ring')).toBeTruthy();
    expect(flat(screen.getByTestId('dots-1', HIDDEN).props.style).backgroundColor).toBe(colors.surface.carouselDotOn);
    expect(flat(screen.getByTestId('dots-2', HIDDEN).props.style).backgroundColor).toBe(colors.surface.track);
  });

  it('ilustração do copo usa a faixa do tema e a altura do tamanho', () => {
    render(<RecipeArt size="sm" testID="art" />);
    expect(flat(screen.getByTestId('art').props.style).height).toBe(surface.recipeArt.sm.band);
  });

  it('folha: título como cabeçalho, véu e fechar rotulados', () => {
    const onClose = jest.fn();
    render(
      <SheetFrame visible onClose={onClose} title="Como usar" closeLabel="Fechar" testIDPrefix="s">
        <></>
      </SheetFrame>
    );
    expect(screen.getByText('Como usar').props.accessibilityRole).toBe('header');
    expect(flat(screen.getByTestId('s-sheet').props.style).backgroundColor).toBe(colors.surface.sheet);
    fireEvent.press(screen.getByTestId('s-backdrop', HIDDEN));
    expect(onClose).toHaveBeenCalled();
  });
});
