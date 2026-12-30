// CP-R2 — Avisos do redesign:
// • InlineNotice: bloco interno pequeno com ícone e texto ("Ajustada para
//   caber no copo de 400 ml", "Não deu para atender…", alergia em vermelho),
//   com uma ação opcional embaixo ("Quero com leite de aveia");
// • NoticeCard: cartão de aviso maior (completar perfil, convite de alergia)
//   com título, texto, ação e fechar opcionais; inteiro tocável quando tem
//   onPress (aí ganha a seta).
// Tons: info (azul), warning (âmbar), danger (vermelho), accent (rosa).
// Recebem textos prontos.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fontSizes, fontWeights, fonts, lineHeights, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon, type AppIconName } from './icons';

export type NoticeTone = 'info' | 'warning' | 'danger' | 'accent';

function useTone(tone: NoticeTone) {
  const colors = useColors();
  const palette = colors.surface;
  switch (tone) {
    case 'info':
      return { bg: palette.tones.blue.bg, border: palette.tones.blue.bg, icon: palette.tones.blue.fg };
    case 'warning':
      return { bg: palette.warningBg, border: palette.warningBorder, icon: palette.warningIcon };
    case 'danger':
      return { bg: palette.tones.red.bg, border: palette.tones.red.bg, icon: palette.tones.red.fg };
    default:
      return { bg: palette.accentBg, border: palette.accentBg, icon: palette.accentText };
  }
}

const DEFAULT_ICON: Record<NoticeTone, AppIconName> = {
  info: 'info',
  warning: 'alert',
  danger: 'warning',
  accent: 'info',
};

export interface InlineNoticeProps {
  tone: NoticeTone;
  text: string;
  icon?: AppIconName;
  /** Texto em vermelho também (alergia), não só o ícone. */
  strong?: boolean;
  /** Abaixo do texto (ex.: botão "Quero com X"). */
  children?: ReactNode;
  /** 'alert' para avisos que o leitor de tela deve ler logo. */
  accessibilityRole?: 'alert' | 'text';
  /** CP-R2 — linha em negrito acima do texto ("Pedido ajustado ao copo"). */
  title?: string;
  /** CP-R2 — lido de uma vez pelo leitor de tela (o bloco vira um elemento só). */
  accessibilityLabel?: string;
  testID?: string;
  /** CP-R2 — testID do próprio texto (testes que leem o texto). */
  textTestID?: string;
}

export function InlineNotice({ tone, text, icon, strong, children, accessibilityRole = 'text', title, accessibilityLabel, testID, textTestID }: InlineNoticeProps) {
  const colors = useColors();
  const scheme = useTone(tone);
  const textColor = strong ? scheme.icon : colors.text.primary;
  return (
    <View
      testID={testID}
      style={[styles.inline, { backgroundColor: scheme.bg }]}
      accessibilityRole={accessibilityRole}
      accessible={accessibilityLabel ? true : undefined}
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.inlineRow}>
        <AppIcon name={icon ?? DEFAULT_ICON[tone]} size={sizes.iconSm} color={scheme.icon} />
        <View style={styles.inlineTexts}>
          {title ? <Text style={[styles.inlineText, styles.strong, { color: textColor }]}>{title}</Text> : null}
          <Text testID={textTestID} style={[styles.inlineText, { color: textColor }, strong && styles.strong]}>{text}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}

export interface NoticeCardProps {
  tone: NoticeTone;
  title: string;
  description?: string;
  icon?: AppIconName;
  /** Cartão inteiro tocável (com seta). */
  onPress?: () => void;
  accessibilityHint?: string;
  /** Ação embaixo do texto (botão compacto). */
  action?: ReactNode;
  /** Fechar no canto (rótulo falado obrigatório). */
  dismiss?: { onPress: () => void; accessibilityLabel: string; testID?: string };
  testID?: string;
}

export function NoticeCard({ tone, title, description, icon, onPress, accessibilityHint, action, dismiss, testID }: NoticeCardProps) {
  const colors = useColors();
  const scheme = useTone(tone);
  const body = (
    <>
      <View style={styles.cardRow}>
        <AppIcon name={icon ?? DEFAULT_ICON[tone]} size={sizes.iconMd} color={scheme.icon} />
        <View style={styles.cardTexts}>
          <Text style={[styles.cardTitle, { color: colors.text.primary }]} accessibilityRole="header">
            {title}
          </Text>
          {description ? <Text style={[styles.cardText, { color: colors.text.secondary }]}>{description}</Text> : null}
        </View>
        {onPress ? <AppIcon name="forward" size={sizes.iconMd} color={colors.text.secondary} /> : null}
        {dismiss ? (
          <Pressable
            testID={dismiss.testID}
            accessibilityRole="button"
            accessibilityLabel={dismiss.accessibilityLabel}
            onPress={dismiss.onPress}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <AppIcon name="close" size={sizes.iconMd} color={colors.text.secondary} />
          </Pressable>
        ) : null}
      </View>
      {action ? <View style={styles.action}>{action}</View> : null}
    </>
  );
  const frame = [styles.card, { backgroundColor: scheme.bg, borderColor: scheme.border }];
  if (onPress) {
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityHint={accessibilityHint}
        onPress={onPress}
        style={({ pressed }) => [...frame, pressed && styles.pressed]}
      >
        {body}
      </Pressable>
    );
  }
  return (
    <View testID={testID} style={frame}>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { gap: spacing.md, padding: surface.inner.padding, borderRadius: surface.inner.radiusSm },
  inlineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  inlineTexts: { flex: 1, minWidth: 0, gap: spacing.xs },
  inlineText: { fontFamily: fonts.body, fontSize: surface.type.caption, lineHeight: surface.type.caption * lineHeights.snug },
  strong: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
  card: { gap: spacing.md, padding: surface.card.paddingSm, borderRadius: surface.card.radiusSm, borderWidth: sizes.hairline },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  cardTexts: { flex: 1, minWidth: 0, gap: spacing.xs },
  cardTitle: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  cardText: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.snug },
  close: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center', marginRight: -spacing.md },
  pressed: { opacity: opacities.pressed },
  action: { alignItems: 'flex-start' },
});
