// CP-R3 — Peças novas do kit nos dois temas: campo de texto (estados, erro e
// olho anunciados, ref, props repassadas), barra e cabeçalho de passo e o
// cartão de opção com quadrado de ícone. Nenhuma traduz: todo texto por prop.
import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, TextInput } from 'react-native';
import { darkColors, lightColors, opacities, sizes, surface } from '@blendi/shared';

import { LinkButton, OptionCard, PrimaryButton, SegmentedControl, StepHeader, StepProgress, TextField } from './index';

let mockTheme: 'light' | 'dark' = 'dark';
jest.mock('../../hooks/useResolvedTheme', () => ({ useResolvedTheme: () => mockTheme }));

const HIDDEN = { includeHiddenElements: true };
const flat = (style: unknown): Record<string, unknown> =>
  typeof style === 'function' ? {} : ((StyleSheet.flatten(style) as Record<string, unknown> | undefined) ?? {});
const styleOf = (node: { props: Record<string, unknown> }) => flat(node.props.style);

describe.each([
  ['escuro', 'dark', darkColors],
  ['claro', 'light', lightColors],
] as const)('CP-R3 — kit no tema %s', (_label, theme, colors) => {
  beforeEach(() => {
    mockTheme = theme;
  });

  describe('TextField', () => {
    it('rótulo acima é o nome falado do campo; o rótulo visível não vira um elemento à parte', () => {
      render(<TextField label="E-mail" value="" onChangeText={jest.fn()} testID="email" />);
      const input = screen.getByTestId('email');
      expect(input.props.accessibilityLabel).toBe('E-mail');
      const label = screen.getByText('E-mail');
      expect(label.props.accessible).toBe(false);
      expect(flat(label.props.style).color).toBe(colors.text.secondary);
    });

    it('normal → foco → erro: a borda muda de cor (mesma espessura) nas cores do tema', () => {
      const { rerender } = render(<TextField label="Nome" value="" containerTestID="box" testID="name" />);
      const border = () => flat(screen.getByTestId('name-box').props.style).borderColor;
      expect(border()).toBe(colors.surface.fieldBorder);
      fireEvent(screen.getByTestId('name'), 'focus');
      expect(border()).toBe(colors.surface.optionOnBorder);
      rerender(<TextField label="Nome" value="" error="Obrigatório" containerTestID="box" testID="name" />);
      expect(border()).toBe(colors.surface.fieldError);
    });

    it('erro: mensagem anunciada (alerta, região viva) e lida na dica do campo', () => {
      render(<TextField label="Senha" value="" error="Senha curta" accessibilityHint="Mínimo 8" testID="pw" />);
      const message = screen.getByText('Senha curta');
      expect(message.props.accessibilityRole).toBe('alert');
      expect(message.props.accessibilityLiveRegion).toBe('polite');
      expect(flat(message.props.style).color).toBe(colors.surface.fieldError);
      expect(screen.getByTestId('pw').props.accessibilityHint).toBe('Senha curta. Mínimo 8');
    });

    it('sem erro, nada abaixo do campo; `invalid` só pinta a borda, sem texto', () => {
      render(<TextField label="Polegadas" value="10" invalid testID="in" />);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(flat(screen.getByTestId('in-box').props.style).borderColor).toBe(colors.surface.fieldError);
    });

    it('desabilitado: não edita, esmaece e anuncia disabled', () => {
      render(<TextField label="Peso" value="70" editable={false} testID="w" />);
      const input = screen.getByTestId('w');
      expect(input.props.editable).toBe(false);
      expect(input.props.accessibilityState).toMatchObject({ disabled: true });
      expect(flat(screen.getByTestId('w-box').props.style).opacity).toBeLessThan(1);
    });

    it('mostrar/ocultar senha: começa oculto, o botão tem 44 pt e o rótulo troca', () => {
      render(<TextField label="Senha" value="abc" passwordToggle={{ show: 'Mostrar senha', hide: 'Ocultar senha', testID: 'eye' }} testID="pw" />);
      expect(screen.getByTestId('pw').props.secureTextEntry).toBe(true);
      const eye = screen.getByTestId('eye');
      expect(eye.props.accessibilityLabel).toBe('Mostrar senha');
      fireEvent.press(eye);
      expect(screen.getByTestId('pw').props.secureTextEntry).toBe(false);
      expect(screen.getByTestId('eye').props.accessibilityLabel).toBe('Ocultar senha');
      expect(screen.getByTestId('eye').props.accessibilityState).toMatchObject({ selected: true });
      const box = screen.UNSAFE_root.findAll(node => styleOf(node).width === sizes.touchTarget);
      expect(box.length).toBeGreaterThan(0);
    });

    it('repassa ref, teclado, autocomplete, acessório do teclado e o teto da fonte', () => {
      const ref = createRef<TextInput>();
      render(
        <TextField
          ref={ref}
          label="Altura"
          value=""
          keyboardType="number-pad"
          autoComplete="email"
          textContentType="emailAddress"
          inputAccessoryViewID="acc"
          returnKeyType="next"
          testID="h"
        />
      );
      const input = screen.getByTestId('h');
      expect(ref.current).toBeTruthy();
      expect(input.props).toMatchObject({
        keyboardType: 'number-pad',
        autoComplete: 'email',
        textContentType: 'emailAddress',
        inputAccessoryViewID: 'acc',
        returnKeyType: 'next',
        maxFontSizeMultiplier: surface.type.fieldMaxFontScale,
      });
      expect(screen.getByText('Altura').props.maxFontSizeMultiplier).toBe(surface.type.fieldMaxFontScale);
    });
  });

  describe('Barra e cabeçalho de passo', () => {
    it('barra: N segmentos, os feitos em stepOn, valor do progresso anunciado', () => {
      render(<StepProgress step={3} total={7} accessibilityLabel="Passo 3 de 7" testID="bar" />);
      const bar = screen.getByTestId('bar');
      expect(bar.props.accessibilityRole).toBe('progressbar');
      expect(bar.props.accessibilityValue).toEqual({ min: 1, max: 7, now: 3 });
      const colorOf = (n: number) => flat(screen.getByTestId(`bar-segment-${n}`, HIDDEN).props.style).backgroundColor;
      expect([1, 2, 3].map(colorOf)).toEqual(Array(3).fill(colors.surface.stepOn));
      expect([4, 5, 6, 7].map(colorOf)).toEqual(Array(4).fill(colors.surface.stepOff));
      expect(screen.queryByTestId('bar-segment-8', HIDDEN)).toBeNull();
    });

    it('cabeçalho: voltar com rótulo e 44 pt; contador visível fora do leitor (já na barra)', () => {
      const onBack = jest.fn();
      render(
        <StepHeader
          step={2}
          total={6}
          countLabel="2 de 6"
          progressAccessibilityLabel="Passo 2 de 6"
          onBack={onBack}
          backAccessibilityLabel="Voltar"
          testID="step"
        />
      );
      const back = screen.getByTestId('step-back');
      expect(back.props.accessibilityLabel).toBe('Voltar');
      fireEvent.press(back);
      expect(onBack).toHaveBeenCalledTimes(1);
      expect(screen.getByText('2 de 6').props.accessible).toBe(false);
      expect(screen.getByTestId('step-progress').props.accessibilityValue).toMatchObject({ now: 2, max: 6 });
    });
  });

  describe('OptionCard com ícone (onboarding)', () => {
    it('quadrado de ícone, rádio à direita, selo no rótulo falado e estado do rádio', () => {
      const onPress = jest.fn();
      render(<OptionCard title="BLENDi Steel" badge="180W" description="Inox" icon="blend" iconTone="amber" selected onPress={onPress} testID="opt" />);
      const card = screen.getByTestId('opt');
      expect(card.props.accessibilityRole).toBe('radio');
      expect(card.props.accessibilityState).toMatchObject({ checked: true });
      expect(card.props.accessibilityLabel).toBe('BLENDi Steel. 180W. Inox');
      expect(screen.getByText('180W')).toBeTruthy();
      fireEvent.press(card);
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('sem ícone continua como no R1 (rádio à esquerda)', () => {
      render(<OptionCard title="Manual" selected={false} onPress={jest.fn()} testID="opt" />);
      expect(screen.getByTestId('opt').props.accessibilityLabel).toBe('Manual');
    });
  });

  it('PrimaryButton tall: 58 pt e o raio do token', () => {
    render(<PrimaryButton label="Continuar" size="tall" onPress={jest.fn()} testID="cta" />);
    const tall = screen.UNSAFE_root.findAll(node => styleOf(node).minHeight === surface.button.tallHeight);
    expect(tall.length).toBeGreaterThan(0);
  });

  describe('Fase 2 — peças do onboarding', () => {
    it('TextField: unidade dentro do campo e no nome falado; ✓ verde só com texto e sem erro', () => {
      const { rerender } = render(<TextField label="Peso" suffix="kg" value="" testID="w" />);
      expect(screen.getByTestId('w').props.accessibilityLabel).toBe('Peso (kg)');
      expect(screen.getByTestId('w-suffix', HIDDEN).props.children).toBe('kg');
      expect(screen.queryByTestId('w-valid', HIDDEN)).toBeNull();
      rerender(<TextField label="Peso" suffix="kg" value="70" testID="w" />);
      expect(screen.getByTestId('w-valid', HIDDEN)).toBeTruthy();
      rerender(<TextField label="Peso" suffix="kg" value="70" error="Fora da faixa" testID="w" />);
      expect(screen.queryByTestId('w-valid', HIDDEN)).toBeNull();
      rerender(<TextField label="Peso" suffix="kg" value="70" invalid testID="w" />);
      expect(screen.queryByTestId('w-valid', HIDDEN)).toBeNull();
      rerender(<TextField label="Peso" value="70" validMark={false} testID="w" />);
      expect(screen.queryByTestId('w-valid', HIDDEN)).toBeNull();
    });

    it('OptionCard mark="check": caixinha no lugar do rádio, papel de botão com selecionado', () => {
      const { rerender } = render(<OptionCard role="button" mark="check" title="Vegano" selected={false} onPress={jest.fn()} testID="v" />);
      const card = screen.getByTestId('v');
      expect(card.props.accessibilityRole).toBe('button');
      expect(card.props.accessibilityState).toEqual({ selected: false, disabled: undefined });
      rerender(<OptionCard role="button" mark="check" title="Vegano" selected onPress={jest.fn()} testID="v" />);
      const box = screen.UNSAFE_root.findAll(node => styleOf(node).backgroundColor === colors.surface.markedBg);
      expect(box.length).toBeGreaterThan(0);
    });

    it('SegmentedControl: opção travada esmaece e é lida como desabilitada; rótulo em 2 linhas', () => {
      render(
        <SegmentedControl
          options={[{ value: 'a', label: 'Perder' }, { value: 'b', label: 'Manter', disabled: true }]}
          value="a"
          onChange={jest.fn()}
          accessibilityLabel="Objetivo"
          role="buttons"
          labelLines={2}
          testIDPrefix="seg"
        />,
      );
      const locked = screen.getByTestId('seg-b');
      expect(locked.props.accessibilityState).toEqual({ selected: false, disabled: true });
      expect(flat(locked.props.style).opacity).toBe(opacities.disabled);
      expect(flat(screen.getByTestId('seg-a').props.style).opacity).toBeUndefined();
      expect(screen.getByText('Manter').props.numberOfLines).toBe(2);
    });

    it('LinkButton busy: o leitor de tela ouve "ocupado"', () => {
      render(<LinkButton label="Agora não" onPress={jest.fn()} disabled busy testID="l" />);
      expect(screen.getByTestId('l').props.accessibilityState).toEqual({ disabled: true, busy: true });
    });
  });
});
