// CP-R2 — Folha de baixo para cima do redesign (mesma cara da folha do "+"):
// • SheetFrame: Modal com véu (toque fecha), folha na cor do tema, alça,
//   título, fechar e conteúdo rolável. Para folhas simples ("Como usar").
// • SheetHandle / SheetTitle / sheetStyles: as mesmas partes soltas, para as
//   folhas que têm animação ou gesto próprios e só trocam a aparência.
// Não traduz nem conversa com o tutorial: quem usa chama o
// useTutorialBlockingSurface quando precisa.
import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderRadius, fontWeights, fonts, layoutFractions, sizes, spacing, surface, surfaceShadows } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { IconButton } from './IconButton';

export interface SheetFrameProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  /** Prefixo dos testIDs: `${testIDPrefix}-sheet` e `${testIDPrefix}-backdrop`. */
  testIDPrefix: string;
  children: ReactNode;
  /** Fixo embaixo, fora da rolagem (botão de confirmar). */
  footer?: ReactNode;
}

export function SheetFrame({ visible, onClose, title, closeLabel, testIDPrefix, children, footer }: SheetFrameProps) {
  const palette = useColors().surface;
  const insets = useSafeAreaInsets();
  return (
    <Modal animationType="slide" statusBarTranslucent transparent visible={visible} onRequestClose={onClose}>
      <View style={sheetStyles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim }]}
          testID={`${testIDPrefix}-backdrop`}
        />
        <View
          accessibilityViewIsModal
          testID={`${testIDPrefix}-sheet`}
          style={[sheetStyles.sheet, { backgroundColor: palette.sheet, borderColor: palette.sheetBorder, paddingBottom: insets.bottom + spacing['2xl'] }]}
        >
          <SheetHandle />
          <View style={styles.header}>
            <SheetTitle>{title}</SheetTitle>
            <IconButton icon="close" variant="ghost" accessibilityLabel={closeLabel} onPress={onClose} />
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

export function SheetHandle() {
  const palette = useColors().surface;
  return <View style={[sheetStyles.handle, { backgroundColor: palette.dashed }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}

export function SheetTitle({ children, testID }: { children: string; testID?: string }) {
  const colors = useColors();
  return (
    <Text testID={testID} accessibilityRole="header" style={[sheetStyles.title, { color: colors.text.primary }]}>
      {children}
    </Text>
  );
}

/** Partes da folha (as cores vêm de colors.surface: sheet, sheetBorder, dim). */
export const sheetStyles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: layoutFractions.sheetMaxHeight,
    borderTopLeftRadius: surface.register.sheetRadius,
    borderTopRightRadius: surface.register.sheetRadius,
    borderWidth: sizes.hairline,
    paddingHorizontal: surface.screen.paddingX,
    paddingTop: spacing.lg,
    ...surfaceShadows.sheet,
  },
  handle: {
    alignSelf: 'center',
    width: surface.register.handleWidth,
    height: surface.register.handleHeight,
    borderRadius: borderRadius.full,
    marginBottom: spacing.lg,
  },
  title: {
    flex: 1,
    fontFamily: fonts.display,
    fontSize: surface.type.sheetTitle,
    lineHeight: surface.type.sheetTitleLineHeight,
    letterSpacing: surface.type.sheetTitleLetterSpacing,
    fontWeight: fontWeights.bold,
  },
});

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  content: { gap: spacing.lg, paddingBottom: spacing.lg },
  footer: { paddingTop: spacing.lg },
});
