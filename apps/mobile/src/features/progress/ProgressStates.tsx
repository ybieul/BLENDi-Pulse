// CP-N4.1 — Estados do Progresso: esqueleto no formato das seções, erro com
// tentar de novo, vazio com convite e o aviso de dado guardado.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  borderRadius,
  dataviz,
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
} from '@blendi/shared';

import { SkeletonLoader } from '../../components/ui';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { PROGRESS_MACROS } from './progressModel';

const { bars, card, radial, strips, type } = dataviz;

function useCardStyle() {
  const { dataviz: palette } = useColors();
  return [styles.card, { backgroundColor: palette.card, borderColor: palette.cardBorder }];
}

export function ProgressError({ message, onRetry, testID }: { message: string; onRetry: () => void; testID?: string }) {
  const colors = useColors();
  const { t } = useAppTranslation();
  return (
    <View style={[useCardStyle(), styles.centered]} testID={testID}>
      <Ionicons name="alert-circle-outline" size={sizes.iconLg} color={colors.dataviz.textAbove} />
      <Text style={[styles.message, { color: colors.text.secondary }]}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={[styles.button, { borderColor: colors.dataviz.emptyStroke }]}>
        <Text style={[styles.buttonText, { color: colors.text.primary }]}>{t('common.actions.retry')}</Text>
      </Pressable>
    </View>
  );
}

export function ProgressEmpty({ onRegister }: { onRegister: () => void }) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t } = useAppTranslation();
  return (
    <View style={[useCardStyle(), styles.centered]} testID="progress-empty">
      <Ionicons name="sparkles-outline" size={sizes.iconXl} color={colors.brand.pulse} />
      <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
        {t('progress.empty.title')}
      </Text>
      <Text style={[styles.message, { color: colors.text.secondary }]}>{t('progress.empty.message')}</Text>
      <Pressable
        testID="progress-empty-register"
        accessibilityRole="button"
        onPress={onRegister}
        style={[styles.button, { backgroundColor: palette.pillSelected, borderColor: palette.pillSelected }]}
      >
        <Text style={[styles.buttonText, { color: palette.pillSelectedText }]}>{t('progress.empty.action')}</Text>
      </Pressable>
    </View>
  );
}

/** O que aparece é de outro dia (sem internet). */
export function SavedNotice({ text }: { text: string }) {
  const colors = useColors();
  return (
    <View style={styles.notice} testID="progress-saved-notice">
      <Ionicons name="cloud-offline-outline" size={sizes.iconSm} color={colors.text.secondary} />
      <Text style={[styles.noticeText, { color: colors.text.secondary }]}>{text}</Text>
    </View>
  );
}

export function ConstancySkeleton() {
  return (
    <View style={useCardStyle()}>
      <SkeletonLoader variant="line" height={bars.height} />
    </View>
  );
}

/** Resumo, barras, três faixas e relógio: as alturas de verdade, para nada pular. */
export function PeriodSkeleton() {
  const { t } = useAppTranslation();
  const cardStyle = useCardStyle();
  return (
    <View style={styles.stack} testID="progress-loading" accessible accessibilityLabel={t('common.states.loading')}>
      <View style={cardStyle}>
        <SkeletonLoader variant="line" height={type.heroLineHeight} />
        <SkeletonLoader variant="line" height={card.tileMinHeight} />
      </View>
      <View style={cardStyle}>
        <SkeletonLoader variant="line" height={bars.height} />
      </View>
      <View style={cardStyle}>
        {PROGRESS_MACROS.map(macro => (
          <SkeletonLoader key={macro} variant="line" height={strips.height} />
        ))}
      </View>
      <View style={[cardStyle, styles.centered]}>
        <SkeletonLoader variant="circle" size={radial.maxSize - radial.labelMargin * 2} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: card.gap },
  card: { borderRadius: card.radius, borderWidth: sizes.hairline, padding: card.padding, gap: card.gap },
  centered: { alignItems: 'center' },
  title: { fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.bold, textAlign: 'center' },
  message: { fontFamily: fonts.body, fontSize: fontSizes.md, textAlign: 'center' },
  button: {
    minHeight: sizes.touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing['2xl'],
    borderRadius: borderRadius.full,
    borderWidth: sizes.hairline,
  },
  buttonText: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  notice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  noticeText: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.sm },
});
