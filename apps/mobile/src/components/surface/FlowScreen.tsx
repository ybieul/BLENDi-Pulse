// CP-R3 — Casca das telas de fluxo (login, cadastro, código, senha, passos do
// onboarding, consentimento): fundo do tema com o brilho do topo, cabeçalho
// opcional (voltar / barra de passos / marca), título grande (Syne 800),
// subtítulo, conteúdo rolável e o rodapé FIXO embaixo (o "Continuar"), que
// sobe junto com o teclado.
// Só desenha: navegação, textos e o que fica no cabeçalho chegam prontos.
import type { ReactNode, Ref } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fontSizes, fontWeights, fonts, lineHeights, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { ScreenGlow } from '../dataviz/RadialGlow';

export interface FlowScreenProps {
  /** Acima do título: StepHeader, voltar ou a marca. */
  header?: ReactNode;
  title?: string;
  subtitle?: string;
  /** 'center' para as telas de entrada (login, código). Padrão: esquerda, como o mockup. */
  align?: 'left' | 'center';
  children?: ReactNode;
  /** Rodapé fixo (botão principal e links). */
  footer?: ReactNode;
  scrollRef?: Ref<ScrollView>;
  testID?: string;
}

export function FlowScreen({ header, title, subtitle, align = 'left', children, footer, scrollRef, testID }: FlowScreenProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={[styles.flex, { backgroundColor: colors.background.primary }]} testID={testID}>
        <ScreenGlow />
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={[styles.content, { paddingTop: insets.top + surface.screen.topGap }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {header}
          {title || subtitle ? <FlowHeading title={title} subtitle={subtitle} align={align} /> : null}
          {children}
        </ScrollView>
        {footer ? (
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.md }]}>{footer}</View>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

/** Título grande + subtítulo do fluxo. Exportado para a tela que precisa
 *  animar o título junto com o conteúdo (ex.: sucesso da nova senha). */
export function FlowHeading({ title, subtitle, align = 'left' }: { title?: string; subtitle?: string; align?: 'left' | 'center' }) {
  const colors = useColors();
  const centered = align === 'center';
  return (
    <View style={[styles.heading, centered && styles.centered]}>
      {title ? (
        <Text accessibilityRole="header" style={[styles.title, centered && styles.textCentered, { color: colors.text.primary }]}>
          {title}
        </Text>
      ) : null}
      {subtitle ? (
        <Text style={[styles.subtitle, centered && styles.textCentered, { color: colors.text.secondary }]}>{subtitle}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    gap: surface.screen.gap,
    paddingHorizontal: surface.screen.paddingX,
    paddingBottom: surface.screen.bottomGap,
  },
  heading: { gap: spacing.md, marginTop: spacing.md },
  centered: { alignItems: 'center' },
  textCentered: { textAlign: 'center' },
  title: {
    fontFamily: fonts.display,
    fontWeight: fontWeights.extrabold,
    fontSize: surface.type.stepTitle,
    lineHeight: surface.type.stepTitleLineHeight,
    letterSpacing: surface.type.stepTitleLetterSpacing,
  },
  subtitle: { fontFamily: fonts.body, fontSize: fontSizes.md, lineHeight: fontSizes.md * lineHeights.normal },
  footer: { gap: spacing.lg, paddingHorizontal: surface.screen.paddingX, paddingTop: spacing.lg },
});
