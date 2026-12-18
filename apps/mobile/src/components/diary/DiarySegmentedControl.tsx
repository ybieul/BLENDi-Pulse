// CP-N2.1 — Dia | Progresso | Listas. Cada botão é uma "tab" acessível com o
// estado selecionado anunciado. As âncoras do tutorial dos botões Progresso
// (track.history) e Listas (track.shoppingLists) ficam aqui.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { DiarySegment } from '../../navigation/types';

const SEGMENTS: ReadonlyArray<DiarySegment> = ['day', 'progress', 'lists'];

export interface DiarySegmentedControlProps {
  value: DiarySegment;
  onChange: (segment: DiarySegment) => void;
}

export function DiarySegmentedControl({ value, onChange }: DiarySegmentedControlProps) {
  const colors = useColors();
  const { t } = useAppTranslation();

  const styles = StyleSheet.create({
    container: {
      flexDirection: 'row',
      padding: spacing.xs,
      borderRadius: borderRadius.full,
      backgroundColor: colors.overlay.plum[6],
      borderWidth: 1,
      borderColor: colors.overlay.plum[8],
    },
    slot: { flex: 1 },
    button: {
      minHeight: 40,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
    },
    buttonSelected: { backgroundColor: colors.brand.pulse },
    label: {
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
      color: colors.text.secondary,
    },
    labelSelected: { color: colors.text.inverse, fontWeight: fontWeights.bold },
  });

  return (
    <TutorialAnchor id="diary.segments">
      <View style={styles.container} accessibilityRole="tablist" accessibilityLabel={t('diary.segments.label')}>
        {SEGMENTS.map(segment => {
          const selected = segment === value;
          const button = (
            <Pressable
              testID={`diary-segment-${segment}`}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => onChange(segment)}
              style={[styles.button, selected && styles.buttonSelected]}
            >
              <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>
                {t(`diary.segments.${segment}`)}
              </Text>
            </Pressable>
          );
          // Âncoras escritas por extenso (o teste do catálogo as procura assim).
          if (segment === 'progress') {
            return (
              <TutorialAnchor id="track.history" key={segment} style={styles.slot}>
                {button}
              </TutorialAnchor>
            );
          }
          if (segment === 'lists') {
            return (
              <TutorialAnchor id="track.shoppingLists" key={segment} style={styles.slot}>
                {button}
              </TutorialAnchor>
            );
          }
          return (
            <View key={segment} style={styles.slot}>
              {button}
            </View>
          );
        })}
      </View>
    </TutorialAnchor>
  );
}
