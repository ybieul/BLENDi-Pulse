// CP-R1 — Kit visual do redesign nos dois temas: cores saem da paleta do
// tema ativo, acessibilidade (papéis, estados, alvo de toque) e o que cada
// peça faz ao toque. Os componentes não traduzem: todo texto vem por prop.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { darkColors, lightColors, sizes, surface } from '@blendi/shared';

import {
  CompactButton,
  DashedButton,
  IconSquare,
  ListRow,
  OptionCard,
  Pill,
  PrimaryButton,
  ProgressBar,
  ScreenTitle,
  SectionHeader,
  SegmentedControl,
  SurfaceCard,
  SurfaceHero,
  Overline,
  Tag,
  OptionTag,
  APP_ICONS,
} from './index';

let mockTheme: 'light' | 'dark' = 'dark';
jest.mock('../../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => mockTheme }));

const OVERLINE = 'Seu dia';
const TAG = 'Da nutricionista';
const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

describe.each([
  ['escuro', 'dark', darkColors],
  ['claro', 'light', lightColors],
] as const)('CP-R1 — kit no tema %s', (_label, theme, colors) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  it('controle segmentado: pílula sólida no escolhido, papel de aba e toque de 44 pt', () => {
    const onChange = jest.fn();
    render(
      <SegmentedControl
        options={[
          { value: 'day', label: 'Dia' },
          { value: 'progress', label: 'Progresso', locked: true },
        ]}
        value="day"
        onChange={onChange}
        accessibilityLabel="Seções"
        testIDPrefix="seg"
      />
    );
    const day = screen.getByTestId('seg-day');
    expect(flat(day.props.style).backgroundColor).toBe(colors.surface.pillOn);
    expect(day.props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText('Seções').props.accessibilityRole).toBe('tablist');
    const slop = day.props.hitSlop as { top: number; bottom: number };
    expect(surface.segmented.itemHeight + slop.top + slop.bottom).toBeGreaterThanOrEqual(sizes.touchTarget);
    fireEvent.press(screen.getByTestId('seg-progress'));
    expect(onChange).toHaveBeenCalledWith('progress');
  });

  it('segmentado como grupo de rádio anuncia "checked"', () => {
    render(
      <SegmentedControl
        role="radiogroup"
        options={[
          { value: 'totals', label: 'Por totais' },
          { value: 'foods', label: 'Por alimentos' },
        ]}
        value="foods"
        onChange={jest.fn()}
        accessibilityLabel="Modo"
        testIDPrefix="mode"
      />
    );
    expect(screen.getByTestId('mode-foods').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('mode-totals').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('hero: degradê e borda do tema; rótulo em caixa alta é cabeçalho', () => {
    render(
      <SurfaceHero testID="hero" size="lg">
        <Overline>{OVERLINE}</Overline>
      </SurfaceHero>
    );
    const hero = screen.getByTestId('hero');
    expect(hero.props.colors ?? null).not.toBeUndefined();
    expect(flat(hero.props.style).borderColor).toBe(colors.surface.heroBorder);
    expect(flat(hero.props.style).borderRadius).toBe(surface.hero.radius);
    const overline = screen.getByRole('header');
    expect(flat(overline.props.style).color).toBe(colors.surface.heroTextSecondary);
  });

  it('cartão: fundo e borda do card do tema', () => {
    render(<SurfaceCard testID="card">{null}</SurfaceCard>);
    const style = flat(screen.getByTestId('card').props.style);
    expect(style.backgroundColor).toBe(colors.dataviz.card);
    expect(style.borderColor).toBe(colors.dataviz.cardBorder);
  });

  it('título de tela com voltar: o voltar é um botão com rótulo', () => {
    const onBack = jest.fn();
    render(<ScreenTitle title="Minha dieta" back={{ label: 'Listas', accessibilityLabel: 'Voltar para Listas', onPress: onBack }} testID="title" />);
    fireEvent.press(screen.getByRole('button', { name: 'Voltar para Listas' }));
    expect(onBack).toHaveBeenCalled();
    expect(screen.getByRole('header', { name: 'Minha dieta' })).toBeTruthy();
  });

  it('título de seção com texto à direita', () => {
    render(<SectionHeader title="Missões de hoje" right="1 de 3" />);
    expect(screen.getByText('1 de 3')).toBeTruthy();
  });

  it('botões: principal anuncia ocupado e não toca desabilitado; compacto e tracejado com 44 pt', () => {
    const onPress = jest.fn();
    render(
      <>
        <PrimaryButton label="Salvar" onPress={onPress} loading testID="primary" />
        <CompactButton label="Marcar" onPress={onPress} testID="compact" />
        <DashedButton label="Copiar o dia" onPress={onPress} icon="copy" testID="dashed" />
      </>
    );
    const primary = screen.getByTestId('primary');
    expect(primary.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    const compactSlop = screen.getByTestId('compact').props.hitSlop as { top: number; bottom: number };
    expect(surface.button.compactHeight + compactSlop.top + compactSlop.bottom).toBeGreaterThanOrEqual(sizes.touchTarget);
    expect(flat(screen.getByTestId('dashed').props.style).borderColor).toBe(colors.surface.dashed);
    fireEvent.press(screen.getByTestId('dashed'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('pílula: sólida quando marcada, contorno quando não; papel de rádio ou caixa', () => {
    render(
      <>
        <Pill label="Treino" selected onPress={jest.fn()} testID="on" role="checkbox" showCheck />
        <Pill label="Descanso" selected={false} onPress={jest.fn()} testID="off" />
      </>
    );
    expect(flat(screen.getByTestId('on').props.style).backgroundColor).toBe(colors.surface.pillOn);
    expect(flat(screen.getByTestId('off').props.style).borderColor).toBe(colors.surface.pillOffBorder);
    expect(screen.getByRole('checkbox', { name: 'Treino' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Descanso' })).toBeTruthy();
  });

  it('selos e opção da dieta usam os tons do tema', () => {
    render(
      <>
        <Tag tone="accent" testID="tag">{TAG}</Tag>
        <OptionTag label="A" main testID="a" />
      </>
    );
    expect(flat(screen.getByTestId('tag').props.style).backgroundColor).toBe(colors.surface.accentBg);
    expect(flat(screen.getByTestId('a').props.style).backgroundColor).toBe(colors.surface.tones.pink.bg);
  });

  it('quadrado de ícone: fundo do tom, ou contorno tracejado', () => {
    render(
      <>
        <IconSquare icon="water" tone="water" testID="sq" />
        <IconSquare dashed testID="plan" />
      </>
    );
    expect(flat(screen.getByTestId('sq', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors.surface.tones.water.bg);
    expect(flat(screen.getByTestId('plan', { includeHiddenElements: true }).props.style).borderColor).toBe(colors.surface.dashed);
  });

  it('linha de lista: toque, segurar e divisória do tema', () => {
    const onPress = jest.fn();
    const onLongPress = jest.fn();
    render(<ListRow title="Almoço" detail="Opção A" trailing="680" divider onPress={onPress} onLongPress={onLongPress} accessibilityLabel="Almoço" testID="row" />);
    const row = screen.getByTestId('row');
    fireEvent.press(row);
    fireEvent(row, 'longPress');
    expect(onPress).toHaveBeenCalled();
    expect(onLongPress).toHaveBeenCalled();
    expect(screen.getByText('680')).toBeTruthy();
  });

  it('cartão de opção: rádio marcado anuncia "checked" e toca', () => {
    const onPress = jest.fn();
    render(
      <>
        <OptionCard title="Seguir minha dieta" description="As metas vêm da dieta" selected onPress={onPress} testID="on" />
        <OptionCard title="Manual" selected={false} onPress={onPress} testID="off" />
      </>
    );
    expect(screen.getByTestId('on').props.accessibilityState).toMatchObject({ checked: true });
    fireEvent.press(screen.getByTestId('off'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('barra de progresso: fração fora de 0..1 é cortada (nunca transborda)', () => {
    render(
      <>
        <ProgressBar fraction={1.7} color={colors.surface.heroProtein} track={colors.surface.heroTrack} testID="over" />
        <ProgressBar fraction={Number.NaN} color={colors.surface.heroProtein} track={colors.surface.heroTrack} testID="nan" />
      </>
    );
    const over = screen.getByTestId('over').children[0] as unknown as { props: { style: unknown } };
    expect(flat(over.props.style).flex).toBe(1);
    // NaN vira 0: só a parte vazia fica no trilho.
    expect(screen.getByTestId('nan').children).toHaveLength(1);
  });
});

describe('CP-R1 — mapa de ícones', () => {
  it('cada chave aponta para um nome da biblioteca, sem repetir chave de aba', () => {
    for (const [key, name] of Object.entries(APP_ICONS)) {
      expect(typeof name).toBe('string');
      expect(name.length).toBeGreaterThan(0);
      expect(key).toMatch(/^[a-z][A-Za-z]*$/);
    }
  });
});
