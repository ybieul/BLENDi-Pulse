// CP-R3 (decisão 3) — Campo de texto ÚNICO do redesign: login, cadastro,
// código, senha, onboarding, nome, folhas do Perfil. Substitui o AuthInput.
//
// • Rótulo ACIMA do campo (não flutua): com a fonte grande do sistema o rótulo
//   só empurra o campo para baixo, nada se sobrepõe; o campo cresce em altura.
// • Estados: normal, foco (borda rosa), erro (borda e mensagem em
//   `fieldError`), desabilitado (esmaecido) e `invalid` (borda de erro sem
//   mensagem, para quando a mensagem fica em outro campo do mesmo valor).
// • Ícone opcional à esquerda e "mostrar/ocultar senha" com rótulo falado.
// • Leitor de tela: o campo fala o rótulo; a mensagem de erro vai na dica do
//   campo e é anunciada quando aparece (região viva / alerta).
// • Repassa todas as props do TextInput (ref, teclado, autocomplete,
//   textContentType, acessório do teclado numérico, returnKeyType...).
// Não busca dados nem traduz: rótulo, erro e os rótulos do olho chegam prontos.
import { forwardRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { fontSizes, fontWeights, fonts, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { IconButton } from './IconButton';
import { AppIcon, type AppIconName } from './icons';

export interface TextFieldProps extends TextInputProps {
  /** Rótulo acima do campo (e o nome falado do campo). */
  label: string;
  /** Mensagem embaixo do campo; também deixa a borda na cor de erro. */
  error?: string;
  /** Borda de erro sem mensagem (a mensagem está em outro campo do mesmo valor). */
  invalid?: boolean;
  /** Ícone à esquerda, dentro do campo. */
  icon?: AppIconName;
  /**
   * Campo de senha com o botão de mostrar/ocultar. Os rótulos falados do botão
   * chegam prontos; o campo cuida do estado (começa oculto).
   */
  passwordToggle?: { show: string; hide: string; testID?: string };
  /** testID do contêiner (o `testID` comum vai no TextInput; a caixa ganha `${testID}-box`). */
  containerTestID?: string;
  /** Unidade à direita, dentro do campo (kg, cm, lbs). Também vai no nome falado. */
  suffix?: string;
  /**
   * ✓ verde quando há texto e nenhum erro (o mesmo do AuthInput). Padrão: ligado;
   * `invalid` ou `error` apagam. Escondido do leitor de tela (o erro é que fala).
   */
  validMark?: boolean;
}

/** Teto de ampliação da fonte do sistema no rótulo, no valor e no erro. */
export const TEXT_FIELD_MAX_FONT_SCALE = surface.type.fieldMaxFontScale;

export const TextField = forwardRef<TextInput, TextFieldProps>(function TextField(
  {
    label,
    error,
    invalid = false,
    icon,
    passwordToggle,
    containerTestID,
    suffix,
    validMark = true,
    editable = true,
    secureTextEntry,
    onFocus,
    onBlur,
    accessibilityLabel,
    accessibilityHint,
    maxFontSizeMultiplier = TEXT_FIELD_MAX_FONT_SCALE,
    style,
    ...inputProps
  },
  ref
) {
  const colors = useColors();
  const palette = colors.surface;
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const hasError = Boolean(error) || invalid;
  const borderColor = hasError ? palette.fieldError : focused ? palette.optionOnBorder : palette.fieldBorder;
  const hidden = passwordToggle ? !revealed : secureTextEntry;
  const hint = [error, accessibilityHint].filter(Boolean).join('. ') || undefined;
  const hasText = typeof inputProps.value === 'string' && inputProps.value.length > 0;
  const showValid = validMark && hasText && !hasError;
  const spokenLabel = accessibilityLabel ?? (suffix ? `${label} (${suffix})` : label);

  return (
    <View style={styles.wrapper} testID={containerTestID}>
      {/* O rótulo visível não é um elemento à parte no leitor: o campo já o fala. */}
      <Text
        accessible={false}
        importantForAccessibility="no"
        style={[styles.label, { color: colors.text.secondary }]}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
      >
        {label}
      </Text>
      <View
        testID={inputProps.testID ? `${inputProps.testID}-box` : undefined}
        style={[
          styles.field,
          { backgroundColor: palette.field, borderColor },
          !editable && styles.disabled,
        ]}
      >
        {icon ? <AppIcon name={icon} size={sizes.iconMd} color={palette.textMuted} /> : null}
        <TextInput
          ref={ref}
          {...inputProps}
          editable={editable}
          secureTextEntry={hidden}
          accessibilityLabel={spokenLabel}
          accessibilityHint={hint}
          accessibilityState={{ disabled: !editable }}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          placeholderTextColor={palette.textMuted}
          selectionColor={palette.optionOnBorder}
          onFocus={event => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={event => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[styles.input, { color: colors.text.primary }, style]}
        />
        {suffix ? (
          <Text
            accessible={false}
            importantForAccessibility="no"
            style={[styles.suffix, { color: palette.textMuted }]}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            testID={inputProps.testID ? `${inputProps.testID}-suffix` : undefined}
          >
            {suffix}
          </Text>
        ) : null}
        {showValid ? (
          <View
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            testID={inputProps.testID ? `${inputProps.testID}-valid` : undefined}
          >
            <AppIcon name="checkCircle" size={sizes.iconSm} color={palette.tones.green.fg} />
          </View>
        ) : null}
        {passwordToggle ? (
          <View style={styles.toggle}>
            <IconButton
              variant="ghost"
              icon={revealed ? 'eyeOff' : 'eye'}
              iconColor={palette.textMuted}
              accessibilityLabel={revealed ? passwordToggle.hide : passwordToggle.show}
              selected={revealed}
              disabled={!editable}
              onPress={() => setRevealed(current => !current)}
              testID={passwordToggle.testID}
            />
          </View>
        ) : null}
      </View>
      {error ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[styles.error, { color: palette.fieldError }]}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: { width: '100%', gap: spacing.sm },
  label: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: surface.field.height,
    paddingHorizontal: surface.field.paddingX,
    borderRadius: surface.field.radius,
    // Mesma espessura em todos os estados: só a cor muda (o texto não pula no foco).
    borderWidth: surface.stroke.selected,
  },
  disabled: { opacity: opacities.disabled },
  suffix: { fontFamily: fonts.mono, fontSize: fontSizes.xs, fontWeight: fontWeights.medium },
  input: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
    paddingVertical: spacing.lg,
    fontFamily: fonts.body,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.regular,
  },
  // O olho é um botão de 44 pt; puxa para a borda para não engordar o campo.
  toggle: { marginRight: -spacing.lg, marginVertical: -spacing.sm },
  error: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.regular },
});
