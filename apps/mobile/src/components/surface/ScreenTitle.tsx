// CP-R1 — Título grande de tela (Syne 800) com o "voltar" opcional em cima
// (seta + nome da tela anterior) e um acessório à direita (navegação de data,
// "mais opções"). Recebe textos prontos.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fontSizes, fontWeights, fonts, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon } from './icons';

export interface ScreenTitleProps {
  title: string;
  /** Linha de apoio sob o título. */
  subtitle?: string;
  /** Voltar: o nome da tela anterior aparece ao lado da seta. */
  back?: { label: string; accessibilityLabel: string; onPress: () => void };
  /** À direita do título (alinhado embaixo). */
  accessory?: ReactNode;
  /** 'editor' = 28 pt (título que repete o nome editado). */
  variant?: 'screen' | 'editor';
  testID?: string;
}

export function ScreenTitle({ title, subtitle, back, accessory, variant = 'screen', testID }: ScreenTitleProps) {
  const colors = useColors();
  return (
    <View style={styles.container} testID={testID}>
      {back ? (
        <Pressable
          testID={testID ? `${testID}-back` : undefined}
          accessibilityRole="button"
          accessibilityLabel={back.accessibilityLabel}
          onPress={back.onPress}
          style={({ pressed }) => [styles.backRow, pressed && styles.pressed]}
        >
          <View style={styles.backIcon}>
            <AppIcon name="back" size={sizes.iconLg} color={colors.text.primary} />
          </View>
          <Text style={[styles.backLabel, { color: colors.text.secondary }]} numberOfLines={1}>
            {back.label}
          </Text>
        </Pressable>
      ) : null}
      <View style={styles.titleRow}>
        <Text
          accessibilityRole="header"
          style={[styles.title, variant === 'editor' && styles.editorTitle, { color: colors.text.primary }]}
          numberOfLines={2}
        >
          {title}
        </Text>
        {accessory}
      </View>
      {subtitle ? <Text style={[styles.subtitle, { color: colors.text.secondary }]}>{subtitle}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.md },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    minHeight: sizes.touchTarget,
    marginLeft: -spacing.lg,
    gap: spacing.xs,
  },
  backIcon: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  backLabel: { fontFamily: fonts.body, fontSize: surface.type.body },
  pressed: { opacity: opacities.pressed },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.md },
  title: {
    flexShrink: 1,
    fontFamily: fonts.display,
    fontSize: surface.type.screenTitle,
    lineHeight: surface.type.screenTitleLineHeight,
    fontWeight: fontWeights.extrabold,
    letterSpacing: surface.type.screenTitleLetterSpacing,
  },
  editorTitle: { fontSize: surface.type.editorTitle, lineHeight: surface.type.editorTitleLineHeight },
  subtitle: { fontFamily: fonts.body, fontSize: fontSizes.sm, marginTop: -spacing.sm },
});

/** Título de seção (Syne 700) com um texto à direita ("1 de 3", "Ver dieta"). */
export function SectionHeader({
  title,
  right,
  testID,
}: {
  title: string;
  right?: ReactNode;
  testID?: string;
}) {
  const colors = useColors();
  return (
    <View style={sectionStyles.row} testID={testID}>
      <Text accessibilityRole="header" style={[sectionStyles.title, { color: colors.text.primary }]} numberOfLines={2}>
        {title}
      </Text>
      {typeof right === 'string' ? (
        <Text style={[sectionStyles.right, { color: colors.text.secondary }]} numberOfLines={1}>
          {right}
        </Text>
      ) : (
        right
      )}
    </View>
  );
}

const sectionStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
  title: {
    flexShrink: 1,
    fontFamily: fonts.display,
    fontSize: surface.type.sectionTitle,
    lineHeight: surface.type.sectionTitleLineHeight,
    fontWeight: fontWeights.bold,
  },
  right: { fontFamily: fonts.body, fontSize: fontSizes.sm },
});
