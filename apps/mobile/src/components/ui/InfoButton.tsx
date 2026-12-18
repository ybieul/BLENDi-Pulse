// CP-N3.5 (Tarefa 6) — Botão ⓘ e a folha que ele abre: um só para o app.
//
// Regra do produto (decisão 5): no máximo um por seção, só onde há dúvida
// real de COMO preencher (o tour mostra ONDE as coisas estão). Texto curto do
// i18n (namespace info.*), nunca número de nutrição como verdade.
//
// Toque: o ícone tem o tamanho de ícone de linha, e a área de toque chega ao
// mínimo acessível (sizes.touchTarget) pelo hitSlop, sem mudar a altura da
// linha onde ele fica. A folha é a mesma das telas da dieta (Modal que sobe,
// fundo que fecha, cabeçalho com fechar) e pausa o tutorial enquanto aberta.
// Armadilha (iOS): não use dentro de outra folha/Modal (Modal sobre Modal).
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, layoutFractions, lineHeights, opacities, sizes, spacing } from '@blendi/shared';

import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

/** Folga de cada lado para o ícone chegar ao alvo de toque mínimo. */
const INFO_HIT_SLOP = (sizes.touchTarget - sizes.iconMd) / 2;

export interface InfoSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  /** Um parágrafo por item. */
  body: string | readonly string[];
  testID?: string;
}

export function InfoSheet({ visible, onClose, title, body, testID = 'info-sheet' }: InfoSheetProps) {
  useTutorialBlockingSurface(visible);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const paragraphs = typeof body === 'string' ? [body] : body;

  const styles = StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.overlay.black[45] },
    sheet: {
      maxHeight: layoutFractions.sheetMaxHeight,
      borderTopLeftRadius: borderRadius.lg,
      borderTopRightRadius: borderRadius.lg,
      backgroundColor: colors.background.primary,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[10],
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingTop: spacing.xl, paddingHorizontal: spacing.xl },
    title: { flex: 1, color: colors.text.primary, fontFamily: fonts.display, fontSize: fontSizes.xl, fontWeight: fontWeights.bold },
    close: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
    content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: insets.bottom + spacing['3xl'], gap: spacing.lg },
    paragraph: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      lineHeight: fontSizes.md * lineHeights.normal,
    },
  });

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('info.close')}
          testID={`${testID}-backdrop`}
        />
        <View style={styles.sheet} testID={testID} accessibilityViewIsModal>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
            <Pressable
              testID={`${testID}-close`}
              accessibilityRole="button"
              accessibilityLabel={t('info.close')}
              onPress={onClose}
              style={styles.close}
            >
              <Ionicons name="close" size={sizes.iconLg} color={colors.text.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.content}>
            {paragraphs.map((paragraph, index) => (
              <Text key={index} style={styles.paragraph}>
                {paragraph}
              </Text>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export interface InfoButtonProps {
  /** Do que se trata, para o leitor de tela: "Saiba mais sobre {topic}". */
  topic: string;
  title: string;
  body: string | readonly string[];
  testID: string;
}

/** Ícone ⓘ que abre a folha de explicação. */
export function InfoButton({ topic, title, body, testID }: InfoButtonProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={t('info.a11yLabel', { topic })}
        hitSlop={INFO_HIT_SLOP}
        onPress={() => setOpen(true)}
        style={({ pressed }) => (pressed ? { opacity: opacities.pressed } : null)}
      >
        <Ionicons name="information-circle-outline" size={sizes.iconMd} color={colors.brand.pulse} />
      </Pressable>
      <InfoSheet visible={open} onClose={() => setOpen(false)} title={title} body={body} testID={`${testID}-sheet`} />
    </>
  );
}

/** Rótulo de seção com o ⓘ ao lado (o rótulo continua sendo o cabeçalho). */
export function WithInfo({ children, info }: { children: ReactNode; info: ReactNode }) {
  return (
    <View style={withInfoStyles.row}>
      <View style={withInfoStyles.label}>{children}</View>
      {info}
    </View>
  );
}

const withInfoStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { flexShrink: 1 },
});
